import {createHash,createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Pool,PoolClient} from 'pg';
import bcrypt from 'bcryptjs';
import {type Permissoes,type Excecoes} from '../permissoes/catalogo';
import {resolverPermissoesAtendimento as permitidas} from '../permissoes/atendimento-resolucao';
import type {IdentidadeOperacao} from './operacao-tipos';
import {tokenDelegado} from './operacao-acesso-delegado';

export type IdentidadeOperacaoHub={id:string;nome:string;perfilId:string;sessaoVersao:number;permissoes:string[];tipo:'usuario'};
type Usuario={id:string;nome:string;email:string;senhaHash:string;senhaDefinida:boolean;ativo:boolean;excluido:boolean;sessaoVersao:number;perfilId:string;perfilSistema:string|null;permissoes:Permissoes;excecoes:Excecoes;permissoesGranulares?:boolean;permissoesHierarquia?:boolean};
const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
const nomeCookie='donatella_operacao_v2';
const cookie=(req:IncomingMessage)=>{const a=(req.headers.cookie??'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(nomeCookie+'='));if(a.length!==1)return null;const v=a[0].slice(nomeCookie.length+1);return /^[a-zA-Z0-9_-]{43}$/.test(v)?v:null;};
const iguais=(a:string,b:string)=>{const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y);};
export function criarAutenticacaoHub(c:{central:Pool;local:Pool;origem:string;csrfSecret:string;cacheIdentidadeMs?:number}){
 if(c.origem!=='https://atendimento.grazinghub.com.br'&&c.origem!=='http://127.0.0.1:4194')throw Error('ORIGEM_ACESSO_RECUSADA');
 if(c.csrfSecret.length<32)throw Error('ACESSO_NAO_CONFIGURADO');
 const segura=c.origem.startsWith('https:');
 const emitir=(res:ServerResponse,token:string,idade:number)=>res.setHeader('Set-Cookie',`${nomeCookie}=${token}; Path=/; HttpOnly; SameSite=Lax; ${segura?'Secure; ':''}Max-Age=${idade}`);
 const csrf=(token:string)=>createHmac('sha256',c.csrfSecret).update('csrf:'+token).digest('base64url');
 async function consultarCentral(id:string){const r=await c.central.query<Usuario>('SELECT * FROM atendimento_integracao.identidade WHERE id=$1',[id]);return r.rows.length===1?r.rows[0]:null;}
 // Memória curta e opcional da identidade do HUB. Consultas simultâneas do mesmo
 // usuário compartilham uma leitura; falha nunca fica guardada. O login relê sempre.
 const cacheMs=Math.min(Math.max(c.cacheIdentidadeMs??0,0),5000),cache=new Map<string,{ate:number;valor:Promise<Usuario|null>}>();
 function central(id:string,reler=false):Promise<Usuario|null>{if(!cacheMs||reler)return consultarCentral(id);const agora=Date.now(),guardada=cache.get(id);if(guardada&&guardada.ate>agora)return guardada.valor;if(cache.size>500)for(const [k,v] of cache)if(v.ate<=agora)cache.delete(k);const valor=consultarCentral(id);cache.set(id,{ate:agora+cacheMs,valor});valor.catch(()=>{if(cache.get(id)?.valor===valor)cache.delete(id);});return valor;}
 async function vinculo(id:string,tx:Pool|PoolClient=c.local){return (await tx.query('SELECT 1 FROM atendimento_acesso.vinculo WHERE hub_usuario_id=$1 AND ativo',[id])).rowCount===1;}
 const identidade=(u:Usuario):IdentidadeOperacaoHub=>({id:u.id,nome:u.nome,perfilId:u.perfilId??'',sessaoVersao:u.sessaoVersao,permissoes:permitidas(u),tipo:'usuario'});
 async function autenticar(req:IncomingMessage){const token=cookie(req);if(!token)return null;const s=await c.local.query<{hub_usuario_id:string;versao:number}>('SELECT hub_usuario_id,versao FROM atendimento_acesso.sessao WHERE token_hash=$1 AND revogada_em IS NULL AND expira_em>now()',[hash(token)]);if(s.rows.length!==1)return null;const u=await central(s.rows[0].hub_usuario_id);if(!u||!u.ativo||u.senhaDefinida===false||u.excluido||u.sessaoVersao!==s.rows[0].versao||!await vinculo(u.id))return null;return identidade(u);}
 // Acesso delegado pelo HUB (MCP). Sem cookie: o token vem no Authorization e só o
 // hash existe no banco central, com validade curta filtrada pela própria view.
 // GET usa a view de leitura. Os demais métodos usam a view de escrita, que devolve
 // também o hash do pedido autorizado; o servidor confere esse hash com o corpo.
 // Antes da migration do HUB a view não existe (42P01): tratar como token ausente.
 async function autenticarDelegado(req:IncomingMessage):Promise<(IdentidadeOperacaoHub&{delegada:true;escritaDelegada?:string})|null>{
  const token=tokenDelegado(req.headers.authorization);if(!token||req.headers.cookie)return null;
  const escrita=req.method!=='GET';
  let linhas:{usuario_id:string;pedido_hash?:string}[];
  try{linhas=(await c.central.query<{usuario_id:string;pedido_hash?:string}>(escrita?'SELECT usuario_id,pedido_hash FROM atendimento_integracao.acesso_delegado_escrita WHERE token_hash=$1':'SELECT usuario_id FROM atendimento_integracao.acesso_delegado WHERE token_hash=$1',[hash(token)])).rows;}
  catch(e){if((e as {code?:unknown}|null)?.code==='42P01')return null;throw e;}
  if(linhas.length!==1||escrita&&!/^[a-f0-9]{64}$/.test(String(linhas[0].pedido_hash)))return null;
  const u=await central(linhas[0].usuario_id,true);
  if(!u||!u.ativo||u.senhaDefinida===false||u.excluido||!await vinculo(u.id))return null;
  return {...identidade(u),delegada:true,...(escrita?{escritaDelegada:linhas[0].pedido_hash}:{})};
 }
 async function autorizar(i:IdentidadeOperacao,acao:string,tx?:PoolClient){const u=await central(i.id);return !!u&&u.ativo&&u.senhaDefinida!==false&&!u.excluido&&u.sessaoVersao===i.sessaoVersao&&u.perfilId===i.perfilId&&permitidas(u).some(a=>a===acao)&&await vinculo(i.id,tx);}
 const conferirCsrf=(req:IncomingMessage)=>{const t=cookie(req),v=req.headers['x-csrf-token'];return !!t&&req.headers.origin===c.origem&&typeof v==='string'&&iguais(csrf(t),v);};
 async function listarEquipe(){const r=await c.local.query<{hub_usuario_id:string}>('SELECT hub_usuario_id FROM atendimento_acesso.vinculo WHERE ativo ORDER BY hub_usuario_id LIMIT 100');const equipe=[];for(const l of r.rows){const u=await central(l.hub_usuario_id);if(u?.ativo&&!u.excluido&&permitidas(u).includes('consultar'))equipe.push({id:u.id,nome:u.nome,perfilId:u.perfilId});}return equipe;}
 async function login(req:IncomingMessage,res:ServerResponse,email:string,senha:string){
  email=email.trim().toLowerCase();
  if(req.headers.origin!==c.origem||email.length>254||Buffer.byteLength(senha,'utf8')>72||!email||!senha)return {status:400,erro:'ENTRADA_INVALIDA'};
  const chave=hash('login:'+email);const bloqueio=await c.local.query('SELECT 1 FROM atendimento_acesso.tentativa WHERE chave=$1 AND falhas>=5 AND ate>now()',[chave]);if(bloqueio.rowCount)return {status:429,erro:'AGUARDE_NOVA_TENTATIVA'};
  const r=await c.central.query<Usuario>('SELECT * FROM atendimento_integracao.identidade WHERE lower(email)=$1',[email]);const u=r.rows.length===1?r.rows[0]:null;
  const senhaValida=!!u&&u.ativo&&!u.excluido&&u.senhaDefinida!==false&&permitidas(u).includes('consultar')&&await bcrypt.compare(senha,u.senhaHash);
  // Relê a identidade depois do hash para recusar uma redefinição concorrente.
  const atual=senhaValida?await central(u.id,true):null;
  const elegivel=!!atual&&atual.ativo&&!atual.excluido&&atual.senhaDefinida!==false&&atual.senhaHash===u!.senhaHash&&atual.sessaoVersao===u!.sessaoVersao&&permitidas(atual).includes('consultar');
  // O vínculo local é técnico. A permissão continua vindo do HUB.
  // DO NOTHING preserva qualquer vínculo que tenha sido revogado explicitamente.
  if(elegivel)await c.local.query('INSERT INTO atendimento_acesso.vinculo(hub_usuario_id,revisado_em) VALUES($1,now()) ON CONFLICT(hub_usuario_id) DO NOTHING',[atual.id]);
  const valido=elegivel&&await vinculo(atual.id);
  if(!valido){await c.local.query("INSERT INTO atendimento_acesso.tentativa(chave,falhas,ate) VALUES($1,1,now()+interval '15 minutes') ON CONFLICT(chave) DO UPDATE SET falhas=CASE WHEN atendimento_acesso.tentativa.ate<now() THEN 1 ELSE atendimento_acesso.tentativa.falhas+1 END,ate=now()+interval '15 minutes'",[chave]);return {status:401,erro:'LOGIN_NAO_CONCLUIDO'};}
  // O papel da aplicação possui SELECT/INSERT/UPDATE, sem exclusão de registros.
  const token=randomBytes(32).toString('base64url');await c.local.query("INSERT INTO atendimento_acesso.sessao(token_hash,hub_usuario_id,versao,expira_em) VALUES($1,$2,$3,now()+interval '8 hours')",[hash(token),atual!.id,atual!.sessaoVersao]);await c.local.query('UPDATE atendimento_acesso.tentativa SET falhas=0,ate=now() WHERE chave=$1',[chave]);emitir(res,token,28800);return {status:200,usuario:identidade(atual!),csrfToken:csrf(token)};
 }
 // Entrada pelo HUB: quem já tem sessão aberta no HUB chega com um passe de uso único e
 // vida curta, sem digitar a senha de novo. Só o hash do passe existe no banco central,
 // lido pela view da integração, que já ignora o que expirou. O token da sessão deriva
 // do passe com o segredo do servidor: repetir o passe colide na chave primária e não
 // abre outra sessão, e conhecer o passe não revela o cookie. As condições são as do
 // login, com a versão da sessão do HUB no lugar da senha.
 // Antes da migration do HUB a view não existe (42P01): tratar como passe ausente.
 async function entrarPeloHub(res:ServerResponse,passe:unknown){
  if(typeof passe!=='string'||!/^[a-zA-Z0-9_-]{43}$/.test(passe))return false;
  let linhas:{usuario_id:string;sessao_versao:number}[];
  try{linhas=(await c.central.query<{usuario_id:string;sessao_versao:number}>('SELECT usuario_id,sessao_versao FROM atendimento_integracao.entrada_hub WHERE token_hash=$1',[hash(passe)])).rows;}
  catch(e){if((e as {code?:unknown}|null)?.code==='42P01')return false;throw e;}
  if(linhas.length!==1)return false;
  const u=await central(linhas[0].usuario_id,true);
  if(!u||!u.ativo||u.excluido||u.senhaDefinida===false||u.sessaoVersao!==Number(linhas[0].sessao_versao)||!permitidas(u).includes('consultar'))return false;
  // Mesmo vínculo técnico do login: DO NOTHING preserva o que foi revogado explicitamente.
  await c.local.query('INSERT INTO atendimento_acesso.vinculo(hub_usuario_id,revisado_em) VALUES($1,now()) ON CONFLICT(hub_usuario_id) DO NOTHING',[u.id]);
  if(!await vinculo(u.id))return false;
  const token=createHmac('sha256',c.csrfSecret).update('entrada-hub:'+passe).digest('base64url');
  const criada=await c.local.query("INSERT INTO atendimento_acesso.sessao(token_hash,hub_usuario_id,versao,expira_em) VALUES($1,$2,$3,now()+interval '8 hours') ON CONFLICT(token_hash) DO NOTHING",[hash(token),u.id,u.sessaoVersao]);
  if(criada.rowCount!==1)return false;
  emitir(res,token,28800);return true;
 }
 async function logout(req:IncomingMessage,res:ServerResponse){if(!conferirCsrf(req))return false;const t=cookie(req);if(t)await c.local.query('UPDATE atendimento_acesso.sessao SET revogada_em=now() WHERE token_hash=$1',[hash(t)]);emitir(res,'',0);return true;}
 function tokenCsrf(req:IncomingMessage){const t=cookie(req);return t?csrf(t):null;}
 return {autenticar,autenticarDelegado,autorizar,conferirCsrf,entrarPeloHub,listarEquipe,login,logout,tokenCsrf};
}
