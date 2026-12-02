import {describe,it,expect,vi,beforeEach} from 'vitest';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import type {Pool} from 'pg';
import type {IncomingMessage,ServerResponse} from 'node:http';
import {criarAutenticacaoHub} from '../../src/lib/atendimento/operacao-autenticacao-hub';
import {leituraDelegadaPermitida,tokenDelegado} from '../../src/lib/atendimento/operacao-acesso-delegado';
import {criarHandlerOperacao} from '../../scripts/atendimento/operacao-servidor';
import type {RepositorioOperacaoPg,RepositorioEntradaPg} from '../../src/lib/atendimento/operacao-repositorio-pg';
import type {IdentidadeOperacao} from '../../src/lib/atendimento/operacao-tipos';
vi.mock('server-only',()=>({}));
const origem='https://atendimento.grazinghub.com.br';
const token='t'.repeat(43),hash=createHash('sha256').update(token).digest('hex');

describe('leitura delegada pelo HUB: token curto conferido na view central',()=>{
 let usuario:Record<string,unknown>,tokens:Map<string,string>,vinculado:boolean,viewAusente:boolean,auth:ReturnType<typeof criarAutenticacaoHub>;
 const req=(headers:Record<string,string>={})=>({headers} as IncomingMessage);
 beforeEach(()=>{
  usuario={id:'fixture-hub',nome:'Pessoa fictícia',email:'fixture@example.invalid',senhaHash:'x',senhaDefinida:true,ativo:true,excluido:false,sessaoVersao:3,perfilId:'perfil-ficticio',perfilSistema:null,permissoes:{'crm.atendimento':['visualizar']},excecoes:{},permissoesGranulares:true};
  tokens=new Map([[hash,'fixture-hub']]);vinculado=true;viewAusente=false;
  const central={query:async(sql:string,p:unknown[])=>{
   if(sql.includes('acesso_delegado')){if(viewAusente)throw Object.assign(Error('relation does not exist'),{code:'42P01'});const id=tokens.get(String(p[0]));return {rows:id?[{usuario_id:id}]:[]};}
   return {rows:p[0]===usuario.id?[usuario]:[]};
  }};
  const local={query:async(sql:string)=>sql.includes('atendimento_acesso.vinculo')?{rowCount:vinculado?1:0,rows:[]}:{rowCount:0,rows:[]}};
  auth=criarAutenticacaoHub({central:central as unknown as Pool,local:local as unknown as Pool,origem,csrfSecret:'f'.repeat(40)});
 });
 it('aceita o token vigente e devolve a identidade atual do HUB marcada como delegada',async()=>{
  const i=await auth.autenticarDelegado(req({authorization:'Bearer '+token}));
  expect(i).toMatchObject({id:'fixture-hub',sessaoVersao:3,delegada:true});expect(i!.permissoes).toContain('consultar');
  expect(await auth.autorizar(i!,'consultar')).toBe(true);
 });
 it('recusa token desconhecido, malformado, ausente ou acompanhado de cookie',async()=>{
  for(const h of [{},{authorization:'Bearer '+'x'.repeat(43)},{authorization:'Bearer curto'},{authorization:token},{authorization:'Basic '+token},{authorization:'Bearer '+token,cookie:'donatella_operacao_v2='+'a'.repeat(43)}] as Record<string,string>[])expect(await auth.autenticarDelegado(req(h))).toBeNull();
 });
 it('recusa usuário inativo, excluído, sem senha definida ou sem vínculo local',async()=>{
  for(const mudar of [()=>{usuario.ativo=false;},()=>{usuario.excluido=true;},()=>{usuario.senhaDefinida=false;},()=>{vinculado=false;}]){usuario.ativo=true;usuario.excluido=false;usuario.senhaDefinida=true;vinculado=true;mudar();expect(await auth.autenticarDelegado(req({authorization:'Bearer '+token}))).toBeNull();}
 });
 it('antes da migration do HUB a view ausente equivale a token ausente; outra falha propaga',async()=>{
  viewAusente=true;expect(await auth.autenticarDelegado(req({authorization:'Bearer '+token}))).toBeNull();
 });
 it('a sessão por cookie não aceita o token delegado',async()=>{expect(await auth.autenticar(req({authorization:'Bearer '+token}))).toBeNull();});
});

describe('leitura delegada pelo HUB: só GET nas rotas da lista',()=>{
 it('lista fechada de rotas e formato do token',()=>{
  for(const r of ['/conversas','/historico','/contatos','/contato','/pipeline','/agenda','/atividades','/status','/equipe'])expect(leituraDelegadaPermitida('GET',r)).toBe(true);
  for(const [m,r] of [['POST','/conversas'],['HEAD','/conversas'],['PUT','/rascunho'],['GET','/rascunho'],['GET','/eventos'],['GET','/sessao'],['GET','/configuracao'],['GET','/anexo/11111111-1111-4111-a111-111111111111'],['POST','/mensagens/envio'],[undefined,'/conversas']] as const)expect(leituraDelegadaPermitida(m,r)).toBe(false);
  expect(tokenDelegado('Bearer '+token)).toBe(token);expect(tokenDelegado(['Bearer '+token])).toBeNull();expect(tokenDelegado('Bearer '+token+' ')).toBeNull();
 });
 const delegada:IdentidadeOperacao={id:'fixture',nome:'Fictício',perfilId:'fixture',sessaoVersao:1,permissoes:['consultar','atender','mensagens.adicionar'],delegada:true};
 function requisicao(path:string,method='GET',body?:unknown,headers:Record<string,string>={}){const stream=Readable.from(body===undefined?[]:[Buffer.from(JSON.stringify(body))]);Object.assign(stream,{url:path,method,headers:{host:new URL(origem).host,...headers}});return stream as unknown as IncomingMessage;}
 function resposta(){const r={statusCode:0,headers:{} as Record<string,unknown>,bytes:Buffer.alloc(0),setHeader(k:string,v:unknown){this.headers[k]=v;},writeHead(c:number,h:Record<string,unknown>={}){this.statusCode=c;Object.assign(this.headers,h);return this;},end(v?:string|Buffer){this.bytes=Buffer.from(v??'');}};return r as typeof r&ServerResponse;}
 function criar(){const repo={autorizar:vi.fn(async()=>true),modo:()=>'operacao',listar:vi.fn(async()=>({registros:[{id:'fixture',ficticia:false}],pagina:1,mais:false})),historico:vi.fn(async()=>({mensagens:[]})),enfileirar:vi.fn(),registrarLeitura:vi.fn(),agir:vi.fn(),rascunho:vi.fn()} as unknown as RepositorioOperacaoPg;return {repo,handler:criarHandlerOperacao({repo,entrada:{persistir:vi.fn()} as unknown as RepositorioEntradaPg,webhook:null,origem,autenticar:async()=>delegada,conferirCsrf:async()=>true,listarEquipe:async()=>({usuarios:[],equipes:[]}),sessao:async()=>({csrf:'fixture-csrf'})})};}
 it('consulta conversas e histórico com a identidade delegada',async()=>{
  const c=criar(),lista=resposta();await c.handler(requisicao('/api/atendimento/operacao/conversas?busca=fixture'),lista);expect(lista.statusCode).toBe(200);expect(c.repo.listar).toHaveBeenCalledWith(delegada,expect.objectContaining({busca:'fixture'}),false);
  const h=resposta();await c.handler(requisicao('/api/atendimento/operacao/historico?conversaId=11111111-1111-4111-a111-111111111111'),h);expect(h.statusCode).toBe(200);expect(c.repo.historico).toHaveBeenCalledOnce();
 });
 it('recusa qualquer escrita, a sessão e o fluxo de eventos, mesmo com permissão e CSRF válidos',async()=>{
  const c=criar(),json={origin:origem,'content-type':'application/json'};
  for(const [path,method,body] of [['/mensagens/envio','POST',{conversaId:'11111111-1111-4111-a111-111111111111',versao:1,idempotencia:'fixture',tipo:'texto',texto:'x'}],['/conversa/11111111-1111-4111-a111-111111111111/leitura','POST',{mensagemIds:[]}],['/conversa/11111111-1111-4111-a111-111111111111/acao','POST',{acao:'encerrar'}],['/rascunho','PUT',{conversaId:'x',texto:'x',versao:0,idempotencia:'x'}],['/sessao','GET',undefined],['/eventos','GET',undefined],['/rascunho?conversaId=x','GET',undefined]] as const){
   const r=resposta();await c.handler(requisicao('/api/atendimento/operacao'+path,method,body,json),r);expect(r.statusCode,path).toBe(403);expect(JSON.parse(r.bytes.toString()).erro).toBe('ACESSO_DELEGADO_SOMENTE_LEITURA');
  }
  for(const m of ['enfileirar','registrarLeitura','agir','rascunho'] as const)expect(c.repo[m]).not.toHaveBeenCalled();
 });
});
