import 'server-only';
import {randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import type {IdentidadeOperacao} from './operacao-tipos';
import {
 HORAS_TESTE_EMAIL,assinaturaConteudoEmail,cabeNaCotaEmail,comNomeEmail,emailDisparo,htmlEmail,pendenciasConteudoEmail,usaNomeEmail,
 type ComoSaiuEmail,type ConteudoEmail,type MotivoExclusaoEmail,type RegrasEmail,type RemetenteEmail,type TesteEmail,
} from './operacao-disparos-email';

/** Envio do canal E-mail pela Resend. A campanha vira lotes (um por dia, separados em com e
 * sem nome). Para cada lote o worker cria um grupo na Resend, coloca os contatos, confere o
 * grupo contra a lista e só então dispara. Um passo por chamada: se o servidor cair, continua
 * de onde parou, e um disparo sem resposta é conferido antes de qualquer nova tentativa. */
export const IDENTIDADE_DISPAROS_EMAIL:IdentidadeOperacao={id:'service:donatella-disparos-email',nome:'Central de Disparos · E-mail',perfilId:'service:donatella-disparos-email',sessaoVersao:1,permissoes:[],tipo:'automacao'};
type Objeto=Record<string,unknown>;
const objeto=(v:unknown):v is Objeto=>!!v&&typeof v==='object'&&!Array.isArray(v);
const DIA_MS=86_400_000;
/** Entre o último lote de um dia e o primeiro do seguinte, mesmo depois de uma pausa longa. */
const FOLGA_ENTRE_DIAS_MS=20*3_600_000;
/** Disparo sem resposta: espera a Resend assentar antes de perguntar o que aconteceu. */
const ESPERA_INCERTO_MS=60_000;
const MINIMO_FALHAS_EMAIL=20,MINIMO_DENUNCIAS_EMAIL=3,TENTATIVAS_CONFERENCIA=5,FALHAS_SEGUIDAS_MAX=30;
/** O plano gratuito aceita 3 grupos, e um deles já vem criado. */
const GRUPOS_SIMULTANEOS=2;

/* ---------- Resend ---------- */

/** Passageiro: vale tentar de novo depois. Os outros códigos param a campanha. */
export class ErroResend extends Error{constructor(codigo:string,public readonly passageiro=false){super(codigo);}}
const ID_RESEND=/^[A-Za-z0-9-]{8,64}$/;
const idResend=(v:unknown)=>{if(typeof v!=='string'||!ID_RESEND.test(v))throw new ErroResend('RESEND_RESPOSTA_INESPERADA');return v;};
async function lerResposta(r:Response):Promise<Objeto>{
 const partes:Uint8Array[]=[];let n=0;const leitor=r.body?.getReader();
 if(leitor)for(;;){const p=await leitor.read();if(p.done)break;n+=p.value.length;if(n>1024*1024){await leitor.cancel();throw new ErroResend('RESEND_RESPOSTA_INESPERADA');}partes.push(p.value);}
 try{const d:unknown=JSON.parse(Buffer.concat(partes).toString('utf8'));return objeto(d)?d:{};}catch{return {};}
}
export class ClienteResend{
 constructor(readonly op:{chave:string;fetcher?:typeof fetch}){}
 /** null quando a Resend diz que não existe (404). */
 async pedir(metodo:'GET'|'POST'|'PATCH'|'DELETE',caminho:string,corpo?:unknown,idempotencia?:string):Promise<Objeto|null>{
  let r:Response,d:Objeto;
  try{
   r=await (this.op.fetcher??fetch)('https://api.resend.com'+caminho,{method:metodo,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(20000),
    headers:{Authorization:'Bearer '+this.op.chave,'User-Agent':'atendimento-disparos/1',...(corpo===undefined?{}:{'Content-Type':'application/json'}),...(idempotencia?{'Idempotency-Key':idempotencia}:{})},body:corpo===undefined?undefined:JSON.stringify(corpo)});
   d=await lerResposta(r);
  }catch(e){if(e instanceof ErroResend)throw e;throw new ErroResend('RESEND_INDISPONIVEL',true);}
  if(r.ok)return d;
  if(r.status===404)return null;
  const nome=String(d.name??''),mensagem=String(d.message??'');
  if(/quota/i.test(nome))throw new ErroResend('RESEND_COTA_ENVIOS');
  if(r.status===429||r.status>=500||r.status===409)throw new ErroResend('RESEND_INDISPONIVEL',true);
  if(/contacts? quota|contacts.*limit/i.test(mensagem))throw new ErroResend('RESEND_COTA_CONTATOS');
  throw new ErroResend(r.status===401||r.status===403?'RESEND_CHAVE_RECUSADA':'RESEND_RECUSOU');
 }
 async dominioVerificado(nome:string){const d=await this.pedir('GET','/domains');return Array.isArray(d?.data)&&d.data.some(x=>objeto(x)&&x.name===nome&&x.status==='verified');}
 /** Reaproveita o grupo de mesmo nome: uma resposta perdida não deixa dois. */
 async garantirSegmento(nome:string){
  const d=await this.pedir('GET','/segments?limit=100'),igual=Array.isArray(d?.data)?d.data.find(x=>objeto(x)&&x.name===nome):null;
  return idResend(objeto(igual)?igual.id:(await this.pedir('POST','/segments',{name:nome}))?.id);
 }
 /** Coloca o contato no grupo sem mexer em quem já saiu da lista. */
 async incluirContato(c:{email:string;nome:string},segmento:string):Promise<'incluido'|'descadastrado'>{
  const rota='/contacts/'+encodeURIComponent(c.email),atual=await this.pedir('GET',rota);
  if(!atual){await this.pedir('POST','/contacts',{email:c.email,first_name:c.nome,segments:[{id:segmento}]});return 'incluido';}
  if(atual.unsubscribed===true)return 'descadastrado';
  if((atual.first_name??'')!==c.nome)await this.pedir('PATCH',rota,{first_name:c.nome});
  if(!await this.pedir('POST',`${rota}/segments/${segmento}`))throw new ErroResend('RESEND_INDISPONIVEL',true);
  return 'incluido';
 }
 tirarContato(email:string,segmento:string){return this.pedir('DELETE',`/contacts/${encodeURIComponent(email)}/segments/${segmento}`);}
 async contatosDoSegmento(segmento:string){
  const r=new Map<string,boolean>();let apos='';
  for(let pagina=0;pagina<100;pagina++){
   const d=await this.pedir('GET',`/contacts?segment_id=${segmento}&limit=100${apos?'&after='+apos:''}`);
   if(!d||!Array.isArray(d.data))throw new ErroResend('RESEND_RESPOSTA_INESPERADA');
   for(const x of d.data){if(!objeto(x)||typeof x.email!=='string')throw new ErroResend('RESEND_RESPOSTA_INESPERADA');r.set(x.email.toLowerCase(),x.unsubscribed===true);apos=idResend(x.id);}
   if(d.has_more!==true)return r;
   if(!d.data.length)break;
  }
  throw new ErroResend('RESEND_RESPOSTA_INESPERADA');
 }
}

/* ---------- Conteúdo ---------- */

/** Nome como vai para a Resend: sem sinais que o e-mail ou o modelo dela interpretem. */
export const nomeSeguroEmail=(nome:string)=>nome.replace(/[<>&"'{}|\\]/g,'').trim();
const remetente=(r:RemetenteEmail)=>`${r.nome} <${r.endereco}>`;
/** E-mail do lote. O nome e o link de saída viram os campos que a Resend troca por pessoa.
 * Chaves escritas pela equipe são neutralizadas, para não virarem campos. */
export function mensagemBroadcast(c:ConteudoEmail,campanha:string,comNome:boolean){
 const marca='nome'+randomUUID().replace(/-/g,''),saida=`https://saida.invalid/${randomUUID()}`;
 const html=htmlEmail(c,{nome:comNome?marca:'',campanha,descadastro:saida}).replace(/\{(?=\{)/g,'&#123;')
  .replaceAll(marca,'{{{contact.first_name}}}').replaceAll(saida,'{{{RESEND_UNSUBSCRIBE_URL}}}');
 return {assunto:comNomeEmail(c.assunto,'').replace(/[{}]/g,''),html};
}

/* ---------- Regras de quem sai ---------- */

export async function registrarSaidaEmailTx(tx:PoolClient,p:{email:string;como:ComoSaiuEmail;campanhaId?:string|null}){
 await tx.query(`INSERT INTO atendimento_operacao.email_descadastro(email,id,nome,como,campanha_id)
  SELECT $1,$2,coalesce(u.nome,''),$3,coalesce($4::uuid,u.campanha_id) FROM (SELECT 1) x LEFT JOIN LATERAL (SELECT nome,campanha_id FROM atendimento_operacao.email_contato WHERE email=$1 AND enviado_em IS NOT NULL ORDER BY enviado_em DESC LIMIT 1) u ON true
  ON CONFLICT(email) DO UPDATE SET como='denuncia' WHERE excluded.como='denuncia' AND email_descadastro.como<>'denuncia'`,[p.email,randomUUID(),p.como,p.campanhaId??null]);
}
const MOTIVO:Record<ComoSaiuEmail,MotivoExclusaoEmail>={link:'descadastrado',equipe:'descadastrado',voltou:'voltou',denuncia:'denunciou'};
/** Quem, desta campanha, não pode receber agora. Outra campanha recente também tira. */
async function foraDaCampanhaTx(tx:PoolClient,campanhaId:string,emails:string[],intervaloDias:number){
 const fora=new Map<string,MotivoExclusaoEmail>();
 for(const x of (await tx.query<{email:string}>('SELECT DISTINCT email FROM atendimento_operacao.email_contato WHERE email=ANY($1::text[]) AND campanha_id<>$2 AND enviado_em>now()-make_interval(days=>$3)',[emails,campanhaId,intervaloDias])).rows)fora.set(x.email,'recebeu_recente');
 for(const x of (await tx.query<{email:string;como:ComoSaiuEmail}>('SELECT email,como FROM atendimento_operacao.email_descadastro WHERE email=ANY($1::text[])',[emails])).rows)fora.set(x.email,MOTIVO[x.como]);
 return fora;
}
/** Contatos que ocupam lugar no plano: já estão na Resend ou reservados por campanha ligada. */
export const NA_COTA_EMAIL=`(d.preparado_em IS NOT NULL OR d.enviado_em IS NOT NULL OR EXISTS(SELECT 1 FROM atendimento_operacao.email_campanha k WHERE k.id=d.campanha_id AND k.situacao IN ('agendada','enviando','pausada')))`;

/* ---------- Envio ---------- */

type Lote={id:string;campanha_id:string;ordem:number;dia:number;com_nome:boolean;situacao:string;segmento_id:string|null;broadcast_id:string|null;tentativas:number;disparado_em:Date|null};
type Campanha={id:string;nome:string;conteudo:ConteudoEmail;iniciada_em:Date;retomada_em:Date|null};
const COLUNAS='l.id,l.campanha_id,l.ordem,l.dia,l.com_nome,l.situacao,l.segmento_id,l.broadcast_id,l.tentativas,l.disparado_em';
export type PassoEmail={estado:'desligado'|'aguardando_resend'|'aguardando_dominio'|'sem_campanha'|'aguardando_dia'|'aguardando_grupo'|'incerto'|'trabalhou'|'enviado'|'pausada'|'concluida';codigo?:string};
export type OpcoesEnvioEmail={
 repo:RepositorioOperacaoPg;resend:ClienteResend;remetente:RemetenteEmail;limiteContatos:number;
 ligado:()=>boolean;regras:(tx:PoolClient)=>Promise<RegrasEmail>;agora?:()=>Date;registrar?:(e:Objeto)=>void;
};
export class EnvioEmailResend{
 private esperarAte=0;private falhas=0;private dominioEm=0;
 constructor(readonly op:OpcoesEnvioEmail){}
 private agora(){return this.op.agora?.()??new Date();}
 ligado(){return this.op.ligado()&&this.op.repo.modo()==='operacao'&&!!emailDisparo(this.op.remetente.endereco);}

 /** Situação do domínio na Resend, relida a cada 15 minutos. Fica no próprio remetente, que a tela mostra. */
 async conferirDominio(){
  if(this.dominioEm&&this.agora().getTime()-this.dominioEm<15*60_000)return this.op.remetente.dominioVerificado;
  this.op.remetente.dominioVerificado=await this.op.resend.dominioVerificado(this.op.remetente.endereco.split('@')[1]);
  this.dominioEm=this.agora().getTime();return this.op.remetente.dominioVerificado;
 }

 /* Pedidos da tela */

 async testar(i:IdentidadeOperacao,p:{conteudo:ConteudoEmail;campanha:string;email:string;idempotencia:string}):Promise<TesteEmail>{
  if(!this.ligado())throw Error('DISPARO_TESTE_DESLIGADO');
  if(pendenciasConteudoEmail(p.conteudo).length)throw Error('DISPARO_EMAIL_CONTEUDO_INVALIDO');
  const regras=await this.op.repo.transacao(async tx=>{await this.op.repo.exigir(tx,i,'configurar');return this.op.regras(tx);});
  if(!regras.respostasPara)throw Error('DISPARO_EMAIL_RESPOSTAS_INVALIDO');
  if(!regras.emailsEquipe.includes(p.email))throw Error('DISPARO_EMAIL_TESTE_INVALIDO');
  const nome=nomeSeguroEmail(i.nome.split(' ')[0]??''),{assunto}=mensagemBroadcast(p.conteudo,p.campanha,false);
  try{
   // No teste, o link de saída abre um e-mail para a equipe: o de verdade só existe na campanha.
   const r=await this.op.resend.pedir('POST','/emails',{from:remetente(this.op.remetente),to:[p.email],reply_to:regras.respostasPara,subject:assunto,html:htmlEmail(p.conteudo,{nome,campanha:p.campanha,descadastro:`mailto:${regras.respostasPara}?subject=Teste%20do%20link%20de%20sair`})},'teste-'+p.idempotencia);
   idResend(r?.id);
  }catch(e){this.op.registrar?.({evento:'email_teste_falha',codigo:e instanceof ErroResend?e.message:'RESEND_INDISPONIVEL',horario:this.agora().toISOString()});throw Error(e instanceof ErroResend&&e.message==='RESEND_COTA_ENVIOS'?'DISPARO_EMAIL_TESTE_COTA_INVALIDA':'DISPARO_EMAIL_TESTE_FALHOU');}
  const teste={assinatura:assinaturaConteudoEmail(p.conteudo),email:p.email,em:this.agora().toISOString()};
  return this.op.repo.transacao(tx=>this.op.repo.comando(tx,i,p.idempotencia,p,async()=>{
   await tx.query('INSERT INTO atendimento_operacao.email_teste(id,assinatura,email,autor_id,em) VALUES($1,$2,$3,$4,$5)',[randomUUID(),teste.assinatura,teste.email,i.id,teste.em]);
   await this.op.repo.auditar(tx,i,p.idempotencia,'disparos_email_teste',1);return teste;
  }));
 }

 /** Liga uma campanha já salva, na mesma transação. jaTestada: agendada que manteve o e-mail. */
 async ligarTx(tx:PoolClient,i:IdentidadeOperacao,c:{id:string;conteudo:ConteudoEmail;confirmacao:number;inicio:Date|null;jaTestada:boolean}){
  if(!this.ligado())throw Error('DISPARO_ENVIO_DESLIGADO');
  const agora=this.agora();
  if(c.inicio&&(c.inicio<=agora||c.inicio.getTime()>agora.getTime()+30*DIA_MS))throw Error('DISPARO_INICIO_INVALIDO');
  if(pendenciasConteudoEmail(c.conteudo).length)throw Error('DISPARO_EMAIL_CONTEUDO_INVALIDO');
  if(!(await this.op.regras(tx)).respostasPara)throw Error('DISPARO_EMAIL_RESPOSTAS_INVALIDO');
  if(!this.op.remetente.dominioVerificado)throw Error('DISPARO_EMAIL_DOMINIO_INVALIDO');
  if(!c.jaTestada&&!(await tx.query('SELECT 1 FROM atendimento_operacao.email_teste WHERE assinatura=$1 AND em>now()-make_interval(hours=>$2) LIMIT 1',[assinaturaConteudoEmail(c.conteudo),HORAS_TESTE_EMAIL])).rowCount)throw Error('DISPARO_EMAIL_TESTE_PENDENTE_INVALIDO');
  const naFila=Number((await tx.query<{n:string}>("SELECT count(*) n FROM atendimento_operacao.email_contato WHERE campanha_id=$1 AND situacao='na_fila'",[c.id])).rows[0].n);
  if(!naFila||naFila!==c.confirmacao)throw Error('DISPARO_CONFIRMACAO_INVALIDA');
  // Duas campanhas ligadas ao mesmo tempo não passam juntas do limite.
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('disparos-email:cota',0))");
  const situacao=c.inicio?'agendada' as const:'enviando' as const;
  const versao=Number((await tx.query<{versao:string}>(`UPDATE atendimento_operacao.email_campanha SET situacao=$2,inicio=coalesce($3,now()),iniciada_por=$4,iniciada_por_nome=$5,iniciada_em=CASE WHEN $3::timestamptz IS NULL THEN now() END,motivo_pausa=null,versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao`,[c.id,situacao,c.inicio,i.id,(i.nome||i.id).slice(0,200)])).rows[0].versao);
  const usados=Number((await tx.query<{n:string}>(`SELECT count(DISTINCT d.email) n FROM atendimento_operacao.email_contato d WHERE ${NA_COTA_EMAIL}`)).rows[0].n);
  if(!cabeNaCotaEmail({limiteContatos:this.op.limiteContatos,usados},0))throw Error('DISPARO_EMAIL_COTA_INVALIDA');
  if(situacao==='enviando')await this.criarLotesTx(tx,c.id);
  await this.op.repo.auditar(tx,i,c.id,situacao==='agendada'?'disparos_email_agendar':'disparos_email_enviar',versao);
  return {id:c.id,versao,situacao};
 }
 /** Ao retomar, a lista do lote é conferida de novo e as contas da pausa recomeçam. */
 async retomarTx(tx:PoolClient,id:string){
  await tx.query("UPDATE atendimento_operacao.email_lote SET situacao=CASE WHEN situacao='pronto' THEN 'conferindo' ELSE situacao END,tentativas=0 WHERE campanha_id=$1 AND situacao NOT IN ('enviado','vazio','disparando')",[id]);
  await tx.query('UPDATE atendimento_operacao.email_campanha SET retomada_em=now() WHERE id=$1',[id]);
 }

 /** Divide a fila em dias iguais e, se o e-mail usa o nome, separa quem não tem nome. */
 private async criarLotesTx(tx:PoolClient,id:string){
  const c=(await tx.query<{conteudo:ConteudoEmail;dias:number}>('SELECT conteudo,dias FROM atendimento_operacao.email_campanha WHERE id=$1',[id])).rows[0];
  const fila=(await tx.query<{email:string;nome:string}>("SELECT email,nome FROM atendimento_operacao.email_contato WHERE campanha_id=$1 AND situacao='na_fila' ORDER BY posicao",[id])).rows;
  const usaNome=usaNomeEmail(c.conteudo),lotes=new Map<number,{dia:number;comNome:boolean}>(),ordens=fila.map((x,k)=>{
   const dia=Math.floor(k*c.dias/fila.length)+1,comNome=usaNome&&!!nomeSeguroEmail(x.nome),ordem=(dia-1)*2+(usaNome&&!comNome?1:0);
   lotes.set(ordem,{dia,comNome});return ordem;
  });
  await tx.query('UPDATE atendimento_operacao.email_contato d SET lote=x.l FROM unnest($2::text[],$3::smallint[]) x(e,l) WHERE d.campanha_id=$1 AND d.email=x.e',[id,fila.map(x=>x.email),ordens]);
  for(const [ordem,l] of lotes)await tx.query('INSERT INTO atendimento_operacao.email_lote(id,campanha_id,ordem,dia,com_nome) VALUES($1,$2,$3,$4,$5)',[randomUUID(),id,ordem,l.dia,l.comNome]);
 }

 /* Worker */

 async processarProximo():Promise<PassoEmail>{
  if(!this.ligado())return {estado:'desligado'};
  if(this.agora().getTime()<this.esperarAte)return {estado:'aguardando_resend'};
  let campanha:string|null=null;
  try{const r=await this.passo(id=>{campanha=id;});this.falhas=0;return r;}
  catch(e){
   if(!(e instanceof ErroResend))throw e;
   if(e.passageiro&&++this.falhas<FALHAS_SEGUIDAS_MAX){this.esperarAte=this.agora().getTime()+Math.min(60_000,1000*2**Math.min(this.falhas,6));return {estado:'aguardando_resend',codigo:e.message};}
   this.falhas=0;
   if(!campanha){this.esperarAte=this.agora().getTime()+5*60_000;this.op.registrar?.({evento:'email_resend_falha',codigo:e.message,horario:this.agora().toISOString()});return {estado:'aguardando_resend',codigo:e.message};}
   this.esperarAte=this.agora().getTime()+30_000;await this.pausarSozinha(campanha,e.message);return {estado:'pausada',codigo:e.message};
  }
 }
 private async passo(emUso:(id:string)=>void):Promise<PassoEmail>{
  const {pool}=this.op.repo;
  // Um disparo sem resposta é resolvido primeiro, mesmo que a campanha já tenha sido parada.
  const incerto=(await pool.query<Lote>(`SELECT ${COLUNAS} FROM atendimento_operacao.email_lote l WHERE l.situacao='disparando' ORDER BY l.disparado_em LIMIT 1`)).rows[0];
  if(incerto){emUso(incerto.campanha_id);return this.resolverIncerto(incerto);}
  const c=await this.op.repo.transacao(async tx=>{
   for(const a of (await tx.query<{id:string;versao:string}>("UPDATE atendimento_operacao.email_campanha SET situacao='enviando',iniciada_em=now(),versao=versao+1,atualizada_em=now() WHERE situacao='agendada' AND inicio<=now() RETURNING id,versao")).rows){await this.criarLotesTx(tx,a.id);await this.op.repo.auditar(tx,IDENTIDADE_DISPAROS_EMAIL,a.id,'disparos_email_comecar',Number(a.versao));}
   return (await tx.query<Campanha>("SELECT id,nome,conteudo,iniciada_em,retomada_em FROM atendimento_operacao.email_campanha WHERE situacao='enviando' ORDER BY iniciada_em,id LIMIT 1")).rows[0];
  });
  if(!c)return await this.limparGrupo()?{estado:'trabalhou'}:{estado:'sem_campanha'};
  emUso(c.id);
  if(!await this.conferirDominio()){this.dominioEm=0;this.esperarAte=this.agora().getTime()+60_000;return {estado:'aguardando_dominio'};}
  const lote=(await pool.query<Lote>(`SELECT ${COLUNAS} FROM atendimento_operacao.email_lote l WHERE l.campanha_id=$1 AND l.situacao NOT IN ('enviado','vazio') ORDER BY l.ordem LIMIT 1`,[c.id])).rows[0];
  if(!lote)return this.concluir(c.id);
  const regras=await this.op.repo.transacao(tx=>this.op.regras(tx)),motivo=await this.motivoPausa(c,regras);
  if(motivo){await this.pausarSozinha(c.id,motivo);return {estado:'pausada',codigo:motivo};}
  const anterior=(await pool.query<{em:Date|null}>("SELECT max(enviado_em) em FROM atendimento_operacao.email_lote WHERE campanha_id=$1 AND dia<$2",[c.id,lote.dia])).rows[0].em;
  if(this.agora().getTime()<Math.max(c.iniciada_em.getTime()+(lote.dia-1)*DIA_MS,anterior?anterior.getTime()+FOLGA_ENTRE_DIAS_MS:0))return await this.limparGrupo()?{estado:'trabalhou'}:{estado:'aguardando_dia'};
  switch(lote.situacao){
   case 'aguardando':return this.abrirGrupo(lote);
   case 'preparando':return this.prepararContato(c,lote,regras);
   case 'conferindo':return this.conferirGrupo(c,lote,regras);
   default:return this.disparar(c,lote);
  }
 }
 private mudarLote(id:string,de:string,sql:string,valores:unknown[]=[]){return this.op.repo.pool.query(`UPDATE atendimento_operacao.email_lote SET ${sql} WHERE id=$1 AND situacao=$2`,[id,de,...valores]);}
 private async abrirGrupo(l:Lote):Promise<PassoEmail>{
  const abertos=Number((await this.op.repo.pool.query<{n:string}>('SELECT count(*) n FROM atendimento_operacao.email_lote WHERE segmento_id IS NOT NULL')).rows[0].n);
  if(abertos>=GRUPOS_SIMULTANEOS)return await this.limparGrupo()?{estado:'trabalhou'}:{estado:'aguardando_grupo'};
  await this.mudarLote(l.id,'aguardando',"segmento_id=$3,situacao='preparando'",[await this.op.resend.garantirSegmento('central-'+l.id)]);return {estado:'trabalhou'};
 }
 private marcarFora(id:string,email:string,motivo:string){return this.op.repo.pool.query("UPDATE atendimento_operacao.email_contato SET situacao='fora',codigo=$3,situacao_em=now() WHERE campanha_id=$1 AND email=$2 AND situacao='na_fila'",[id,email,motivo]);}
 private async prepararContato(c:Campanha,l:Lote,r:RegrasEmail):Promise<PassoEmail>{
  const d=(await this.op.repo.pool.query<{email:string;nome:string}>("SELECT email,nome FROM atendimento_operacao.email_contato WHERE campanha_id=$1 AND lote=$2 AND situacao='na_fila' AND preparado_em IS NULL ORDER BY posicao LIMIT 1",[c.id,l.ordem])).rows[0];
  if(!d){await this.mudarLote(l.id,'preparando',"situacao='conferindo'");return {estado:'trabalhou'};}
  const fora=await this.op.repo.transacao(async tx=>(await foraDaCampanhaTx(tx,c.id,[d.email],r.intervaloDias)).get(d.email));
  if(fora){await this.marcarFora(c.id,d.email,fora);return {estado:'trabalhou'};}
  if(await this.op.resend.incluirContato({email:d.email,nome:nomeSeguroEmail(d.nome)},l.segmento_id!)==='descadastrado')await this.saiu(c.id,d.email);
  else await this.op.repo.pool.query('UPDATE atendimento_operacao.email_contato SET preparado_em=now() WHERE campanha_id=$1 AND email=$2',[c.id,d.email]);
  return {estado:'trabalhou'};
 }
 private async saiu(campanhaId:string,email:string){await this.op.repo.transacao(tx=>registrarSaidaEmailTx(tx,{email,como:'link'}));await this.marcarFora(campanhaId,email,'descadastrado');}
 /** O grupo na Resend precisa ser exatamente a lista do lote. Só então nasce o disparo, ainda parado. */
 private async conferirGrupo(c:Campanha,l:Lote,r:RegrasEmail):Promise<PassoEmail>{
  const {pool}=this.op.repo,{resend}=this.op,ler=async()=>(await pool.query<{email:string}>("SELECT email FROM atendimento_operacao.email_contato WHERE campanha_id=$1 AND lote=$2 AND situacao='na_fila'",[c.id,l.ordem])).rows.map(x=>x.email);
  const fila=await ler();
  for(const [email,motivo] of await this.op.repo.transacao(tx=>foraDaCampanhaTx(tx,c.id,fila,r.intervaloDias)))await this.marcarFora(c.id,email,motivo);
  const grupo=await resend.contatosDoSegmento(l.segmento_id!);
  for(const [email,saiu] of grupo)if(saiu&&fila.includes(email))await this.saiu(c.id,email);
  const esperados=new Set(await ler());
  if(!esperados.size){await this.mudarLote(l.id,'conferindo',"situacao='vazio',limpar_em=now()");return {estado:'trabalhou'};}
  const sobrando=[...grupo.keys()].filter(e=>!esperados.has(e)),faltando=[...esperados].filter(e=>!grupo.has(e));
  if(sobrando.length||faltando.length){
   if(l.tentativas>=TENTATIVAS_CONFERENCIA)throw new ErroResend('RESEND_LISTA_DIVERGENTE');
   for(const e of sobrando)await resend.tirarContato(e,l.segmento_id!);
   if(faltando.length)await pool.query('UPDATE atendimento_operacao.email_contato SET preparado_em=null WHERE campanha_id=$1 AND email=ANY($2::text[])',[c.id,faltando]);
   await this.mudarLote(l.id,'conferindo',`tentativas=tentativas+1,situacao='${faltando.length?'preparando':'conferindo'}'`);
   this.esperarAte=this.agora().getTime()+2000;return {estado:'trabalhou'};
  }
  let broadcast=l.broadcast_id;
  if(!broadcast){
   const m=mensagemBroadcast(c.conteudo,c.nome,l.com_nome);
   broadcast=idResend((await resend.pedir('POST','/broadcasts',{segment_id:l.segmento_id,from:remetente(this.op.remetente),reply_to:r.respostasPara,subject:m.assunto,html:m.html,name:`${c.nome.slice(0,80)} · parte ${l.ordem+1}`}))?.id);
  }
  await this.mudarLote(l.id,'conferindo',"broadcast_id=$3,situacao='pronto'",[broadcast]);return {estado:'trabalhou'};
 }
 private async disparar(c:Campanha,l:Lote):Promise<PassoEmail>{
  // A marca vem antes do pedido e só passa se a campanha continua enviando.
  const vai=await this.op.repo.transacao(async tx=>{
   if((await tx.query<{situacao:string}>('SELECT situacao FROM atendimento_operacao.email_campanha WHERE id=$1 FOR UPDATE',[c.id])).rows[0]?.situacao!=='enviando')return false;
   return (await tx.query("UPDATE atendimento_operacao.email_lote SET situacao='disparando',disparado_em=$2 WHERE id=$1 AND situacao='pronto'",[l.id,this.agora()])).rowCount===1;
  });
  if(!vai)return {estado:'trabalhou'};
  try{if(!await this.op.resend.pedir('POST',`/broadcasts/${l.broadcast_id}/send`,{}))throw new ErroResend('RESEND_RECUSOU');}
  catch(e){
   // Recusa clara: nada saiu. Sem resposta: fica 'disparando' até a Resend dizer o que houve.
   if(e instanceof ErroResend&&!e.passageiro){await this.mudarLote(l.id,'disparando',"situacao='conferindo',disparado_em=null");throw e;}
   return {estado:'incerto'};
  }
  await this.enviado(l);return {estado:'enviado'};
 }
 private async resolverIncerto(l:Lote):Promise<PassoEmail>{
  if(l.disparado_em&&this.agora().getTime()-l.disparado_em.getTime()<ESPERA_INCERTO_MS)return {estado:'incerto'};
  const b=await this.op.resend.pedir('GET','/broadcasts/'+l.broadcast_id);
  if(b?.status==='draft'){await this.mudarLote(l.id,'disparando',"situacao='conferindo',disparado_em=null");return {estado:'trabalhou'};}
  if(!b||!['queued','sending','sent','scheduled'].includes(String(b.status)))throw new ErroResend('RESEND_RESPOSTA_INESPERADA',true);
  await this.enviado(l);return {estado:'enviado'};
 }
 private async enviado(l:Lote){
  await this.op.repo.transacao(async tx=>{
   await tx.query("UPDATE atendimento_operacao.email_lote SET situacao='enviado',enviado_em=coalesce(disparado_em,now()),limpar_em=now()+interval '10 minutes' WHERE id=$1",[l.id]);
   // Um retorno pode ter chegado antes desta marca; a situação dele fica.
   await tx.query("UPDATE atendimento_operacao.email_contato SET situacao=CASE WHEN situacao='na_fila' THEN 'enviado' ELSE situacao END,enviado_em=coalesce(enviado_em,now()) WHERE campanha_id=$1 AND lote=$2 AND situacao<>'fora'",[l.campanha_id,l.ordem]);
  });
 }
 /** Apaga na Resend o grupo que já foi usado. Os contatos ficam. Uma falha aqui não para campanha: tenta de novo depois. */
 private async limparGrupo(){try{return await this.limparProximo();}catch(e){if(e instanceof ErroResend)return false;throw e;}}
 private async limparProximo(){
  const l=(await this.op.repo.pool.query<Lote>(`SELECT ${COLUNAS} FROM atendimento_operacao.email_lote l JOIN atendimento_operacao.email_campanha c ON c.id=l.campanha_id
   WHERE l.segmento_id IS NOT NULL AND coalesce(l.limpar_em,'-infinity')<=$1 AND (l.situacao IN ('enviado','vazio') OR l.situacao<>'disparando' AND c.situacao='cancelada') ORDER BY l.limpar_em NULLS FIRST LIMIT 1`,[this.agora()])).rows[0];
  if(!l)return false;
  await this.op.repo.pool.query("UPDATE atendimento_operacao.email_lote SET limpar_em=$2 WHERE id=$1",[l.id,new Date(this.agora().getTime()+10*60_000)]);
  if(l.broadcast_id){
   const b=await this.op.resend.pedir('GET','/broadcasts/'+l.broadcast_id);
   if(l.situacao==='enviado'&&b&&b.status!=='sent')return true;
   if(b?.status==='draft')await this.op.resend.pedir('DELETE','/broadcasts/'+l.broadcast_id);
  }
  await this.op.resend.pedir('DELETE','/segments/'+l.segmento_id);
  await this.op.repo.pool.query('UPDATE atendimento_operacao.email_lote SET segmento_id=null WHERE id=$1',[l.id]);return true;
 }
 private async concluir(id:string):Promise<PassoEmail>{
  await this.op.repo.transacao(async tx=>{
   const v=(await tx.query<{versao:string}>("UPDATE atendimento_operacao.email_campanha SET situacao='concluida',concluida_em=now(),motivo_pausa=null,versao=versao+1,atualizada_em=now() WHERE id=$1 AND situacao='enviando' RETURNING versao",[id])).rows[0];
   if(v)await this.op.repo.auditar(tx,IDENTIDADE_DISPAROS_EMAIL,id,'disparos_email_concluir',Number(v.versao));
  });
  return {estado:'concluida'};
 }
 /** Conta desde a última retomada: o que a equipe já viu não pausa de novo. */
 private async motivoPausa(c:Campanha,r:RegrasEmail):Promise<string|null>{
  const n=(await this.op.repo.pool.query<{tentados:number;falhas:number;denuncias:number}>(`SELECT count(*)::int tentados,count(*) FILTER (WHERE d.situacao='falhou')::int falhas,count(*) FILTER (WHERE s.como='denuncia')::int denuncias
   FROM atendimento_operacao.email_contato d LEFT JOIN atendimento_operacao.email_descadastro s ON s.email=d.email AND s.campanha_id=d.campanha_id WHERE d.campanha_id=$1 AND d.enviado_em IS NOT NULL AND d.enviado_em>=$2`,[c.id,c.retomada_em??c.iniciada_em])).rows[0];
  if(n.denuncias>=MINIMO_DENUNCIAS_EMAIL)return 'DENUNCIAS_ACIMA';
  return n.tentados>=MINIMO_FALHAS_EMAIL&&n.falhas*100>=r.pausarFalhasPct*n.tentados?'FALHAS_ACIMA':null;
 }
 private async pausarSozinha(id:string,motivo:string){
  await this.op.repo.transacao(async tx=>{
   const v=(await tx.query<{versao:string}>("UPDATE atendimento_operacao.email_campanha SET situacao='pausada',motivo_pausa=$2,versao=versao+1,atualizada_em=now() WHERE id=$1 AND situacao='enviando' RETURNING versao",[id,motivo])).rows[0];
   if(v)await this.op.repo.auditar(tx,IDENTIDADE_DISPAROS_EMAIL,id,'disparos_email_pausar_sozinha',Number(v.versao));
  });
  this.op.registrar?.({evento:'email_pausado',campanha:id,motivo,horario:this.agora().toISOString()});
 }
}
