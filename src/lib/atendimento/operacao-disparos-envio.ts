import 'server-only';
import {createHash,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {hashOperacao,type RepositorioOperacaoPg} from './operacao-repositorio-pg';
import type {IdentidadeOperacao,MensagemNovaOperacao} from './operacao-tipos';
import {lerJsonLimitadoOperacao,type IntencaoOperacao} from './operacao-envio';
import {codigoFalhaMetaOperacao} from './operacao-falhas';
import {contratoModeloOperacao,modeloComImagemOperacao,variaveisModeloOperacao} from './operacao-modelos';
import {configuracaoChamadosTx,mesmoTelefone,telefoneCanonico,variantesTelefone} from './operacao-chamado-humano';
import {foraDaListaTx,modeloDisparo,regrasDisparoTx} from './operacao-disparos-servidor';
import {
 FALHAS_PESSOA_DISPARO,FOLGA_LIMITE_DISPARO,HORAS_TESTE_DISPARO,LIMITE_PADRAO_DISPARO,capacidadeHojeDisparo,TEXTO_CONFIRMACAO_SAIDA_DISPARO,chaveTelefoneDisparo,pedidoSaidaDisparo,primeiroNomeDisparo,telefoneValidoDisparo,valorVariavelDisparo,
 type QualidadeNumeroDisparo,type RegrasDisparo,
} from './operacao-disparos';

/** Envio da Central de Disparos. Cada contato vira uma intenção na fila comum do Chat,
 * com a identidade própria abaixo; o worker de envio chama validarEnvio imediatamente
 * antes do POST. Nada sai com o envio desligado na configuração (ligado()). */
export const IDENTIDADE_DISPAROS:IdentidadeOperacao={id:'service:donatella-disparos',nome:'Central de Disparos',perfilId:'service:donatella-disparos',sessaoVersao:1,permissoes:['atender'],tipo:'automacao'};

type Objeto=Record<string,unknown>;
const objeto=(v:unknown):v is Objeto=>!!v&&typeof v==='object'&&!Array.isArray(v);
function idEstavel(s:string){const h=createHash('sha256').update(s).digest('hex');return `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;}
const codigoErro=(e:unknown,padrao:string)=>e instanceof Error&&/^[A-Z0-9_]{1,80}$/.test(e.message)?e.message:padrao;

/* ---------- Número na Meta: qualidade e limite do dia ---------- */

/** limiteConhecido: a Meta respondeu o limite. limiteDia null com limite conhecido = sem limite. */
export type NumeroMetaDisparo={qualidade:QualidadeNumeroDisparo;limiteDia:number|null;limiteConhecido:boolean;conferidoEm:string|null};
export const NUMERO_META_DESCONHECIDO:NumeroMetaDisparo={qualidade:'desconhecida',limiteDia:null,limiteConhecido:false,conferidoEm:null};
export const qualidadeMetaDisparo=(v:unknown):QualidadeNumeroDisparo=>v==='GREEN'?'alta':v==='YELLOW'?'media':v==='RED'?'baixa':'desconhecida';
/** TIER_250, TIER_2K, TIER_10K, TIER_100K, TIER_UNLIMITED. */
export function limiteMetaDisparo(v:unknown):{limiteDia:number|null;limiteConhecido:boolean}{
 if(v==='TIER_UNLIMITED'||v==='UNLIMITED')return {limiteDia:null,limiteConhecido:true};
 const m=typeof v==='string'?/^TIER_(\d{1,6})(K?)$/.exec(v):null;
 return m&&Number(m[1])>0?{limiteDia:Number(m[1])*(m[2]?1000:1),limiteConhecido:true}:{limiteDia:null,limiteConhecido:false};
}
/** Sem limite informado, vale o menor da Meta. Fica uma folga para os avisos de pedido e os
 * templates da equipe, que contam no mesmo limite. */
export {LIMITE_PADRAO_DISPARO,FOLGA_LIMITE_DISPARO};
export const capacidadeDiaDisparo=(n:NumeroMetaDisparo)=>n.limiteConhecido&&n.limiteDia===null?Number.POSITIVE_INFINITY:capacidadeHojeDisparo(n.limiteConhecido?n.limiteDia:null);
export type MetaDisparo={token:string;numeroId:string;versao:string};
/** Qualidade e limite do número. O campo novo do limite é tentado primeiro; o antigo e só a
 * qualidade ficam de reserva para versões da API que não os conhecem. */
export async function lerNumeroMetaDisparo(c:MetaDisparo,fetcher:typeof fetch=fetch,agora=new Date()):Promise<NumeroMetaDisparo>{
 if(!c.token||!/^\d{5,25}$/.test(c.numeroId)||!/^v\d{1,2}\.0$/.test(c.versao))throw Error('DISPARO_META_CONFIGURACAO');
 let ultimo='DISPARO_META_INDISPONIVEL';
 for(const [campos,limite] of [['quality_rating,whatsapp_business_manager_messaging_limit','whatsapp_business_manager_messaging_limit'],['quality_rating,messaging_limit_tier','messaging_limit_tier'],['quality_rating','']] as const){
  const r=await fetcher(`https://graph.facebook.com/${c.versao}/${c.numeroId}?fields=${campos}`,{headers:{Authorization:'Bearer '+c.token},redirect:'error',signal:AbortSignal.timeout(12000),cache:'no-store'});
  const d=await lerJsonLimitadoOperacao(r);
  if(!r.ok){ultimo=codigoFalhaMetaOperacao(d);if(r.status===400)continue;throw Error(ultimo);}
  return {qualidade:qualidadeMetaDisparo(d.quality_rating),...(limite?limiteMetaDisparo(d[limite]):{limiteDia:null,limiteConhecido:false}),conferidoEm:agora.toISOString()};
 }
 throw Error(ultimo);
}

/* ---------- Horário, ritmo e pausa ---------- */

const DIAS_PERMITIDOS:Record<RegrasDisparo['dias'],number[]>={seg_sab:[1,2,3,4,5,6],seg_sex:[1,2,3,4,5],todos:[0,1,2,3,4,5,6]};
/** Dia e hora da loja (São Paulo) dentro das Regras: fim é exclusivo (20 = até 19h59). */
export function horarioDisparoPermitido(r:Pick<RegrasDisparo,'dias'|'inicio'|'fim'>,agora:Date){
 const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/Sao_Paulo',weekday:'short',hour:'numeric',hourCycle:'h23'}).formatToParts(agora).map(x=>[x.type,x.value]));
 const dia=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(p.weekday),hora=Number(p.hour);
 return DIAS_PERMITIDOS[r.dias].includes(dia)&&hora>=r.inicio&&hora<r.fim;
}
/** Códigos da Meta que valem para a campanha toda (conta, token, template, spam): param na hora. */
export const FALHAS_CAMPANHA_DISPARO=['0','3','4','10','190','200','368','80007','130429','131000','131005','131008','131009','131031','131042','131048','131053','132000','132001','132005','132007','132012','132015','132016','132068','132069','133010'];
/** Contas mínimas antes de pausar por porcentagem: poucas mensagens não dizem nada. */
export const MINIMO_FALHAS_DISPARO=20,MINIMO_DESCADASTROS_DISPARO=30;
export type ContasPausaDisparo={tentados:number;falhas:number;entregues:number;descadastros:number;fatais:string[]};
/** Motivo para a campanha parar sozinha, ou null. A qualidade pausa se cair abaixo da que
 * havia ao começar, ou se ficar baixa. */
export function motivoPausaAutomaticaDisparo(r:Pick<RegrasDisparo,'pausarFalhasPct'|'pausarDescadastroPct'|'pausarQualidade'>,c:ContasPausaDisparo,qualidade:{agora:QualidadeNumeroDisparo;inicio:QualidadeNumeroDisparo|null}):string|null{
 if(c.fatais.length)return 'META_'+[...c.fatais].sort()[0];
 if(r.pausarQualidade&&(qualidade.agora==='baixa'||qualidade.inicio==='alta'&&qualidade.agora==='media'))return 'QUALIDADE_CAIU';
 if(c.tentados>=MINIMO_FALHAS_DISPARO&&c.falhas*100>=r.pausarFalhasPct*c.tentados)return 'FALHAS_ACIMA';
 if(c.entregues>=MINIMO_DESCADASTROS_DISPARO&&c.descadastros*100>=r.pausarDescadastroPct*c.entregues)return 'DESCADASTROS_ACIMA';
 return null;
}

/* ---------- Contato e conversa do Chat ---------- */

/** Contato e conversa do telefone, como o WhatsApp entregaria a resposta: com e sem o
 * nono dígito vale o contato de onde a pessoa já escreveu. Telefone em mais de um
 * contato não recebe. Sem conversa aberta, nasce uma no estado inicial do Chat. */
export async function destinoDisparoTx(repo:RepositorioOperacaoPg,tx:PoolClient,p:{telefone:string;nome:string}):Promise<{conversaId:string;versao:number}|{bloqueio:string}>{
 const numero=repo.canalWhatsApp?.numeroId;
 if(typeof numero!=='string'||!/^\d{5,25}$/.test(numero))return {bloqueio:'CANAL_WHATSAPP_INDISPONIVEL'};
 if(!telefoneValidoDisparo(p.telefone))return {bloqueio:'TELEFONE_INVALIDO'};
 const variantes=variantesTelefone(p.telefone),identidade=`whatsapp:${numero}:${p.telefone}`;
 await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[`whatsapp:${numero}:${telefoneCanonico(p.telefone)}`]);
 let contatoId=(await tx.query<{id:string}>(`SELECT c.id FROM atendimento_operacao.contato c LEFT JOIN LATERAL (SELECT max(v.ultima_cliente_em) u FROM atendimento_operacao.conversa v WHERE v.contato_id=c.id AND NOT v.ficticia) x ON true
  WHERE c.identidade_canal=ANY($1::text[]) ORDER BY x.u DESC NULLS LAST,(c.identidade_canal=$2) DESC,c.id LIMIT 1`,[variantes.map(t=>`whatsapp:${numero}:${t}`),identidade])).rows[0]?.id;
 if(!contatoId){
  const porId=new Map<string,{id:string;identidade_canal:string|null}>();
  for(const t of variantes)for(const x of await repo.contatosTelefoneExatoTx(tx,t))porId.set(x.id,x);
  const iguais=[...porId.values()];
  if(iguais.length>1||iguais.some(x=>x.identidade_canal!==null))return {bloqueio:'CONTATO_CONFLITO'};
  if(iguais.length){contatoId=iguais[0].id;await tx.query('UPDATE atendimento_operacao.contato SET identidade_canal=$2,versao=versao+1,atualizada_em=now() WHERE id=$1',[contatoId,identidade]);}
  else{contatoId=randomUUID();await tx.query('INSERT INTO atendimento_operacao.contato(id,nome,telefone,identidade_canal,memoria) VALUES($1,$2,$3,$4,$5::jsonb)',[contatoId,p.nome.trim()||'Cliente (disparo)',p.telefone,identidade,JSON.stringify({origemAutenticada:'disparo'})]);}
 }
 let conversa=(await tx.query<{id:string;versao:string}>("SELECT id,versao FROM atendimento_operacao.conversa WHERE contato_id=$1 AND estado<>'encerrada' AND NOT ficticia ORDER BY ultima_mensagem_em DESC NULLS LAST,criada_em DESC,id LIMIT 1 FOR UPDATE",[contatoId])).rows[0];
 if(!conversa){
  const inicial=repo.estadoInicialConversa,estado=typeof inicial==='function'?await inicial(tx,new Date().toISOString()):inicial??'ia';
  conversa=(await tx.query<{id:string;versao:string}>('INSERT INTO atendimento_operacao.conversa(id,contato_id,estado,ficticia) VALUES($1,$2,$3,false) RETURNING id,versao',[randomUUID(),contatoId,estado])).rows[0];
 }
 return {conversaId:conversa.id,versao:Number(conversa.versao)};
}

/* ---------- Imagem do cabeçalho ---------- */

type ModeloLinha={id:string;nome:string;idioma:string;categoria:string|null;componentes:unknown};
const HOSTS_IMAGEM=/^(?:[a-z0-9-]+\.)*(?:whatsapp\.net|fbcdn\.net|fbsbx\.com)$/;
/** Endereço da imagem aprovada no template (o exemplo guardado pela Meta). */
export function imagemExemploModeloDisparo(componentes:unknown):string|null{
 const h=Array.isArray(componentes)?componentes.find(c=>objeto(c)&&c.type==='HEADER'&&c.format==='IMAGE'):null;
 const url=objeto(h)&&objeto(h.example)&&Array.isArray(h.example.header_handle)?h.example.header_handle[0]:null;
 if(typeof url!=='string'||url.length>4096)return null;
 try{const u=new URL(url);return u.protocol==='https:'&&!u.username&&!u.password&&HOSTS_IMAGEM.test(u.hostname)?u.toString():null;}catch{return null;}
}
async function bytesLimitados(r:Response,max:number){
 if(!r.body)throw Error('DISPARO_IMAGEM_INDISPONIVEL');
 const leitor=r.body.getReader(),partes:Uint8Array[]=[];let n=0;
 try{for(;;){const p=await leitor.read();if(p.done)break;n+=p.value.byteLength;if(n>max){await leitor.cancel();throw Error('DISPARO_IMAGEM_GRANDE');}partes.push(p.value);}}finally{leitor.releaseLock();}
 return Buffer.concat(partes);
}

/* ---------- Serviço ---------- */

export type ConfiguracaoEnvioDisparos={
 repo:RepositorioOperacaoPg;
 /** Envio ligado na configuração do servidor (modo operação, envios reais, disparos.envio). */
 ligado:()=>boolean;
 numero:()=>NumeroMetaDisparo;
 meta:MetaDisparo;
 fetcher?:typeof fetch;
 agora?:()=>Date;
 registrar?:(evento:Objeto)=>void;
};
type CampanhaLinha={id:string;modelo_id:string;variavel:'primeiro_nome'|'texto_fixo';ritmo:number;qualidade_inicio:QualidadeNumeroDisparo|null;situacao:string};
export type ResultadoPassoDisparo={estado:'desligado'|'sem_campanha'|'fora_do_horario'|'aguardando_ritmo'|'limite_do_dia'|'pausada'|'parou'|'concluida'|'aguardando_envios'|'fora'|'falhou'|'enfileirado'|'confirmacao';codigo?:string};

export class EnvioDisparos{
 constructor(readonly op:ConfiguracaoEnvioDisparos){}
 private get fetcher(){return this.op.fetcher??fetch;}
 private agora(){return this.op.agora?.()??new Date();}
 ligado(){return this.op.ligado()&&this.op.repo.modo()==='operacao';}
 numero(){return this.op.numero();}

 /** Variáveis do template: nenhuma, ou o {{1}} com o primeiro nome ("ELOÍSA SANTOS" vira
 * "Eloísa"; empresa, e-mail ou número viram "tudo bem") ou o texto fixo. */
 private variaveis(m:ModeloLinha,variavel:'primeiro_nome'|'texto_fixo',nome:string){return variaveisModeloOperacao(m.componentes,{imagem:true}).length?[valorVariavelDisparo(variavel,primeiroNomeDisparo(nome))]:[];}
 private async modeloTx(tx:PoolClient,id:string){
  const m=(await tx.query<ModeloLinha>("SELECT id,nome,idioma,categoria,componentes FROM atendimento_operacao.modelo WHERE id=$1 AND estado='APPROVED' AND upper(categoria)='MARKETING'",[id])).rows[0];
  const d=m&&modeloDisparo(m);return m&&d&&d.variaveis<=1?m:null;
 }

 /** Id da imagem do cabeçalho na Meta, enviada uma vez por template e renovada antes de vencer. */
 async garantirMidia(m:ModeloLinha):Promise<string|undefined>{
  if(!modeloComImagemOperacao(m.componentes))return undefined;
  const contrato=hashOperacao(contratoModeloOperacao(m));
  const atual=(await this.op.repo.pool.query<{midia_id:string}>("SELECT midia_id FROM atendimento_operacao.disparo_midia WHERE modelo_id=$1 AND contrato=$2 AND enviada_em>now()-interval '20 days'",[m.id,contrato])).rows[0];
  if(atual)return atual.midia_id;
  const url=imagemExemploModeloDisparo(m.componentes);if(!url)throw Error('DISPARO_IMAGEM_INDISPONIVEL');
  let imagem:Response;try{imagem=await this.fetcher(url,{redirect:'follow',signal:AbortSignal.timeout(20000),cache:'no-store'});}catch{throw Error('DISPARO_IMAGEM_INDISPONIVEL');}
  const mime=(imagem.headers.get('content-type')??'').split(';')[0].trim().toLowerCase();
  if(!imagem.ok||!['image/jpeg','image/png'].includes(mime))throw Error('DISPARO_IMAGEM_INDISPONIVEL');
  const bytes=await bytesLimitados(imagem,5*1024*1024);
  const form=new FormData();form.append('messaging_product','whatsapp');form.append('type',mime);form.append('file',new Blob([new Uint8Array(bytes)],{type:mime}),mime==='image/png'?'cabecalho.png':'cabecalho.jpg');
  const r=await this.fetcher(`https://graph.facebook.com/${this.op.meta.versao}/${this.op.meta.numeroId}/media`,{method:'POST',headers:{Authorization:'Bearer '+this.op.meta.token},body:form,redirect:'error',signal:AbortSignal.timeout(30000),cache:'no-store'});
  const d=await lerJsonLimitadoOperacao(r);
  if(!r.ok)throw Error('DISPARO_IMAGEM_RECUSADA');
  if(typeof d.id!=='string'||!/^\d{5,100}$/.test(d.id))throw Error('DISPARO_IMAGEM_RECUSADA');
  await this.op.repo.pool.query('INSERT INTO atendimento_operacao.disparo_midia(modelo_id,contrato,midia_id,enviada_em) VALUES($1,$2,$3,now()) ON CONFLICT(modelo_id) DO UPDATE SET contrato=excluded.contrato,midia_id=excluded.midia_id,enviada_em=now()',[m.id,contrato,d.id]);
  return d.id;
 }

 /** Teste para um número da equipe (Regras) ou do plantão, com o template e a variável escolhidos. */
 async testar(i:IdentidadeOperacao,p:{modeloId:string;variavel:'primeiro_nome'|'texto_fixo';telefone:string;idempotencia:string}){
  if(!this.ligado())throw Error('DISPARO_TESTE_DESLIGADO');
  const modelo=await this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   const {regras}=await regrasDisparoTx(tx),{configuracao}=await configuracaoChamadosTx(tx);
   const equipe=[...regras.numerosEquipe,...Object.values(configuracao.telefones)].filter(Boolean);
   if(!equipe.some(t=>mesmoTelefone(t,p.telefone)))throw Error('DISPARO_TESTE_NUMERO_INVALIDO');
   const m=await this.modeloTx(tx,p.modeloId);if(!m)throw Error('DISPARO_MODELO_INVALIDO');
   return m;
  });
  const midia=await this.garantirMidia(modelo);
  return this.op.repo.transacao(async tx=>{
   await this.op.repo.exigir(tx,i,'configurar');
   return this.op.repo.comando(tx,i,p.idempotencia,p,async()=>{
    const destino=await destinoDisparoTx(this.op.repo,tx,{telefone:p.telefone,nome:primeiroNomeDisparo(i.nome)});
    if('bloqueio' in destino)throw Error(destino.bloqueio==='CONTATO_CONFLITO'?'DISPARO_TESTE_CONTATO_CONFLITO':'DISPARO_TESTE_INDISPONIVEL');
    const envio=await this.op.repo.enfileirarTx(tx,IDENTIDADE_DISPAROS,{conversaId:destino.conversaId,versao:destino.versao,idempotencia:idEstavel('disparo-teste:'+p.idempotencia),tipo:'template',modeloId:modelo.id,variaveis:this.variaveis(modelo,p.variavel,primeiroNomeDisparo(i.nome)),...(midia?{cabecalhoMidiaId:midia}:{})},'automacao');
    const em=this.agora().toISOString();
    await tx.query('INSERT INTO atendimento_operacao.disparo_teste(id,modelo_id,variavel,telefone,intencao_id,autor_id,autor_nome,em) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[randomUUID(),modelo.id,p.variavel,p.telefone,envio.id,i.id,(i.nome||i.id).slice(0,200),em]);
    await this.op.repo.auditar(tx,i,envio.id,'disparos_teste',1);
    await this.op.repo.notificarChat(tx);
    return {enviadoEm:em,telefone:p.telefone};
   },()=>this.op.repo.exigir(tx,i,'configurar'));
  });
 }

 /** Confere, na transação que liga a campanha, o que o envio exige: teste recente do
 * template, confirmação igual ao número de contatos e o limite das Regras. */
 /** exigirTeste false só na edição de campanha agendada que manteve template e variável. */
 async conferirInicioTx(tx:PoolClient,c:{id:string;modelo_id:string;quem_responde:string},confirmacao:number,exigirTeste=true){
  if(!this.ligado())throw Error('DISPARO_ENVIO_DESLIGADO');
  if(c.quem_responde!=='donatella')throw Error('DISPARO_COMERCIAL_INDISPONIVEL');
  if(!await this.modeloTx(tx,c.modelo_id))throw Error('DISPARO_MODELO_INVALIDO');
  const teste=await tx.query(`SELECT 1 FROM atendimento_operacao.disparo_teste t JOIN atendimento_operacao.intencao i ON i.id=t.intencao_id
   WHERE t.modelo_id=$1 AND t.em>now()-make_interval(hours=>$2) AND i.estado NOT IN ('recusado','cancelado') LIMIT 1`,[c.modelo_id,HORAS_TESTE_DISPARO]);
  if(exigirTeste&&!teste.rowCount)throw Error('DISPARO_TESTE_PENDENTE_INVALIDO');
  const naFila=Number((await tx.query<{n:string}>("SELECT count(*) n FROM atendimento_operacao.disparo_contato WHERE campanha_id=$1 AND situacao='na_fila'",[c.id])).rows[0].n);
  if(!naFila||naFila!==confirmacao)throw Error('DISPARO_CONFIRMACAO_INVALIDA');
  const {regras}=await regrasDisparoTx(tx);if(naFila>regras.limiteInicial)throw Error('DISPARO_ACIMA_LIMITE_INVALIDO');
  return this.numero().qualidade;
 }

 /** Contatos cuja intenção ainda não saiu voltam para a fila (pausa e cancelamento). */
 async devolverPendentesTx(tx:PoolClient,campanhaId:string){
  await tx.query(`WITH canceladas AS (UPDATE atendimento_operacao.intencao i SET estado='cancelado',codigo='DISPARO_PARADO',lease=null,lease_ate=null,atualizada_em=now()
    FROM atendimento_operacao.disparo_contato d WHERE d.campanha_id=$1 AND d.intencao_id=i.id AND i.estado='pendente' RETURNING i.id,i.mensagem_id),
   mensagens AS (UPDATE atendimento_operacao.mensagem m SET estado='cancelado' FROM canceladas c WHERE m.id=c.mensagem_id RETURNING m.id)
   UPDATE atendimento_operacao.disparo_contato d SET situacao='na_fila',intencao_id=null,conversa_id=null,enfileirado_em=null,enviado_em=null,tentativa=tentativa+1 FROM canceladas c WHERE d.intencao_id=c.id`,[campanhaId]);
 }
 /** Na retomada: quem teve a intenção cancelada antes de sair (sem wamid) volta para a fila. */
 async recolocarCanceladosTx(tx:PoolClient,campanhaId:string){
  await tx.query(`UPDATE atendimento_operacao.disparo_contato d SET situacao='na_fila',intencao_id=null,conversa_id=null,enfileirado_em=null,enviado_em=null,tentativa=tentativa+1
   FROM atendimento_operacao.intencao i WHERE d.campanha_id=$1 AND i.id=d.intencao_id AND i.estado='cancelado' AND i.wamid IS NULL AND d.tentativa<50`,[campanhaId]);
 }

 /** Contas desde a última retomada: o que a equipe já viu ao retomar não pausa de novo. */
 private async contasPausa(id:string):Promise<ContasPausaDisparo>{
  const r=(await this.op.repo.pool.query(`SELECT count(*) FILTER (WHERE d.intencao_id IS NOT NULL)::int tentados,
    count(*) FILTER (WHERE m.estado='recusado' AND NOT coalesce(f.codigo,'')=ANY($2::text[]))::int falhas,
    count(*) FILTER (WHERE m.estado IN ('entregue','lido'))::int entregues,
    coalesce(array_agg(DISTINCT f.codigo) FILTER (WHERE m.estado='recusado' AND f.codigo=ANY($3::text[])),'{}') fatais
   FROM atendimento_operacao.disparo_contato d LEFT JOIN atendimento_operacao.intencao i ON i.id=d.intencao_id LEFT JOIN atendimento_operacao.mensagem m ON m.id=i.mensagem_id
   LEFT JOIN LATERAL (SELECT coalesce((SELECT s.codigo FROM atendimento_operacao.status_recebido s WHERE s.wamid=i.wamid AND s.estado='failed' AND s.codigo IS NOT NULL ORDER BY s.em DESC LIMIT 1),substring(i.codigo from '^META_CODIGO_([0-9]+)$')) codigo) f ON true
   WHERE d.campanha_id=$1 AND d.enfileirado_em>=(SELECT coalesce(c.retomada_em,'-infinity') FROM atendimento_operacao.disparo_campanha c WHERE c.id=$1)`,[id,FALHAS_PESSOA_DISPARO,FALHAS_CAMPANHA_DISPARO])).rows[0];
  const descadastros=Number((await this.op.repo.pool.query<{n:string}>("SELECT count(*) n FROM atendimento_operacao.disparo_descadastro d WHERE d.campanha_id=$1 AND d.em>=(SELECT coalesce(c.retomada_em,'-infinity') FROM atendimento_operacao.disparo_campanha c WHERE c.id=$1)",[id])).rows[0].n);
  return {tentados:Number(r.tentados),falhas:Number(r.falhas),entregues:Number(r.entregues),descadastros,fatais:Array.isArray(r.fatais)?r.fatais.filter((x:unknown):x is string=>typeof x==='string'):[]};
 }
 private async pausarSozinha(id:string,motivo:string){
  await this.op.repo.transacao(async tx=>{
   const r=await tx.query<{versao:string}>("UPDATE atendimento_operacao.disparo_campanha SET situacao='pausada',motivo_pausa=$2,versao=versao+1,atualizada_em=now() WHERE id=$1 AND situacao='enviando' RETURNING versao",[id,motivo]);
   if(r.rowCount!==1)return;
   await this.devolverPendentesTx(tx,id);
   await this.op.repo.auditar(tx,IDENTIDADE_DISPAROS,id,'disparos_campanha_pausar_sozinha',Number(r.rows[0].versao));
  });
  this.op.registrar?.({evento:'disparo_pausado',campanha:id,motivo,horario:this.agora().toISOString()});
 }

 /** Pedido de saída pela conversa. Chamado na transação da mensagem recebida: registra o
 * descadastro de quem recebeu disparo nos últimos 30 dias. true: a Donatella não responde
 * a esta mensagem (a confirmação sai pelo worker, se as Regras pedem). */
 async receberMensagemTx(tx:PoolClient,m:MensagemNovaOperacao):Promise<boolean>{
  if(m.tipo!=='text'||typeof m.conteudo!=='string'||!m.conteudo.trim()||m.conteudo.length>200)return false;
  await tx.query('SAVEPOINT disparo_saida');
  try{const r=await this.saidaTx(tx,m);await tx.query('RELEASE SAVEPOINT disparo_saida');return r;}
  catch(e){await tx.query('ROLLBACK TO SAVEPOINT disparo_saida');this.op.registrar?.({evento:'disparo_saida_falha',codigo:codigoErro(e,'DISPARO_SAIDA_FALHOU'),horario:this.agora().toISOString()});return false;}
 }
 private async saidaTx(tx:PoolClient,m:MensagemNovaOperacao){
  const v=(await tx.query<{telefone:string;nome:string;ficticia:boolean;metadados:unknown}>(`SELECT ct.telefone,ct.nome,v.ficticia,x.metadados FROM atendimento_operacao.mensagem x JOIN atendimento_operacao.conversa v ON v.id=x.conversa_id
   JOIN atendimento_operacao.contato ct ON ct.id=v.contato_id WHERE x.id=$1 AND x.conversa_id=$2 AND x.autor='cliente'`,[m.mensagemId,m.conversaId])).rows[0];
  if(!v||v.ficticia)return false;
  const telefone=String(v.telefone??'').replace(/\D/g,'');if(!telefoneValidoDisparo(telefone))return false;
  const chave=chaveTelefoneDisparo(telefone);
  const ultimo=(await tx.query<{campanha_id:string}>("SELECT campanha_id FROM atendimento_operacao.disparo_contato WHERE chave=$1 AND enfileirado_em>now()-interval '30 days' ORDER BY enfileirado_em DESC LIMIT 1",[chave])).rows[0];
  if(!ultimo)return false;
  const {regras}=await regrasDisparoTx(tx),md=objeto(v.metadados)?v.metadados:{};
  const botao=md.respostaBotao===true&&/^(parar|stop)\b/i.test(m.conteudo.trim());
  if(!botao&&!pedidoSaidaDisparo(m.conteudo,regras.palavras))return false;
  await tx.query(`INSERT INTO atendimento_operacao.disparo_descadastro(chave,id,telefone,nome,como,detalhe,campanha_id,mensagem_id,conversa_id,confirmar)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(chave) DO NOTHING`,[chave,randomUUID(),telefone,String(v.nome??'').slice(0,200),botao?'botao':'palavra',m.conteudo.trim().slice(0,200),ultimo.campanha_id,m.mensagemId,m.conversaId,regras.confirmarSaida&&this.ligado()]);
  return true;
 }
 /** Confirmação para quem pediu para sair (texto livre, dentro da janela de 24 h aberta pela pessoa). */
 private async confirmarSaidaProxima(){
  return this.op.repo.transacao(async tx=>{
   const s=(await tx.query<{chave:string;conversa_id:string|null}>("SELECT chave,conversa_id FROM atendimento_operacao.disparo_descadastro WHERE confirmar AND confirmacao_intencao_id IS NULL AND em>now()-interval '1 hour' ORDER BY em LIMIT 1 FOR UPDATE SKIP LOCKED")).rows[0];
   if(!s)return false;
   const desistir=()=>tx.query('UPDATE atendimento_operacao.disparo_descadastro SET confirmar=false WHERE chave=$1',[s.chave]);
   const c=s.conversa_id?(await tx.query<{id:string;versao:string;estado:string}>('SELECT id,versao,estado FROM atendimento_operacao.conversa WHERE id=$1 AND NOT ficticia FOR UPDATE',[s.conversa_id])).rows[0]:undefined;
   if(!c||c.estado==='encerrada'){await desistir();return true;}
   await tx.query('SAVEPOINT disparo_confirmacao');
   try{
    const envio=await this.op.repo.enfileirarTx(tx,IDENTIDADE_DISPAROS,{conversaId:c.id,versao:Number(c.versao),idempotencia:idEstavel('disparo-saida:'+s.chave+':'+c.id),tipo:'text',texto:TEXTO_CONFIRMACAO_SAIDA_DISPARO},'automacao');
    await tx.query('UPDATE atendimento_operacao.disparo_descadastro SET confirmacao_intencao_id=$2 WHERE chave=$1',[s.chave,envio.id]);
    await this.op.repo.notificarChat(tx);
   }catch(e){await tx.query('ROLLBACK TO SAVEPOINT disparo_confirmacao');await desistir();this.op.registrar?.({evento:'disparo_confirmacao_falha',codigo:codigoErro(e,'DISPARO_CONFIRMACAO_FALHOU'),horario:this.agora().toISOString()});}
   return true;
  });
 }
 /** Quem pediu à Meta para não receber marketing (131050) entra nos descadastrados. */
 private async registrarBloqueiosMeta(){
  await this.op.repo.pool.query(`INSERT INTO atendimento_operacao.disparo_descadastro(chave,id,telefone,nome,como,detalhe,campanha_id)
   SELECT DISTINCT ON (d.chave) d.chave,gen_random_uuid(),d.telefone,d.nome,'bloqueio','Pediu à Meta para não receber marketing',d.campanha_id
   FROM atendimento_operacao.disparo_contato d JOIN atendimento_operacao.intencao i ON i.id=d.intencao_id JOIN atendimento_operacao.status_recebido s ON s.wamid=i.wamid AND s.estado='failed' AND s.codigo='131050'
   WHERE d.enfileirado_em>now()-interval '3 days' AND NOT EXISTS(SELECT 1 FROM atendimento_operacao.disparo_descadastro x WHERE x.chave=d.chave) ORDER BY d.chave,d.enfileirado_em DESC
   ON CONFLICT(chave) DO NOTHING`);
 }

 /** Um passo do worker: no máximo um contato vai para a fila do Chat. */
 async processarProximo():Promise<ResultadoPassoDisparo>{
  if(!this.ligado())return {estado:'desligado'};
  if(await this.confirmarSaidaProxima())return {estado:'confirmacao'};
  const escolha=await this.op.repo.transacao(async tx=>{
   await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('disparos:envio',0))");
   const agendadas=await tx.query<{id:string;versao:string}>("UPDATE atendimento_operacao.disparo_campanha SET situacao='enviando',iniciada_em=coalesce(iniciada_em,now()),versao=versao+1,atualizada_em=now() WHERE situacao='agendada' AND inicio<=now() RETURNING id,versao");
   for(const a of agendadas.rows)await this.op.repo.auditar(tx,IDENTIDADE_DISPAROS,a.id,'disparos_campanha_comecar',Number(a.versao));
   const c=(await tx.query<CampanhaLinha>("SELECT id,modelo_id,variavel,ritmo,qualidade_inicio,situacao FROM atendimento_operacao.disparo_campanha WHERE situacao='enviando' ORDER BY iniciada_em NULLS FIRST,criada_em,id LIMIT 1")).rows[0];
   return c?{c,regras:(await regrasDisparoTx(tx)).regras}:null;
  });
  if(!escolha)return {estado:'sem_campanha'};
  const {c,regras}=escolha,agora=this.agora();
  if(!horarioDisparoPermitido(regras,agora))return {estado:'fora_do_horario'};
  const ultimo=(await this.op.repo.pool.query<{em:Date|null}>('SELECT max(enfileirado_em) em FROM atendimento_operacao.disparo_contato WHERE campanha_id=$1',[c.id])).rows[0]?.em;
  if(ultimo&&agora.getTime()-new Date(ultimo).getTime()<60000/Number(c.ritmo))return {estado:'aguardando_ritmo'};
  const usados=Number((await this.op.repo.pool.query<{n:string}>("SELECT count(DISTINCT chave) n FROM atendimento_operacao.disparo_contato WHERE enfileirado_em>now()-interval '24 hours'")).rows[0].n);
  if(usados>=capacidadeDiaDisparo(this.numero()))return {estado:'limite_do_dia'};
  await this.registrarBloqueiosMeta();
  const motivo=motivoPausaAutomaticaDisparo(regras,await this.contasPausa(c.id),{agora:this.numero().qualidade,inicio:c.qualidade_inicio});
  if(motivo){await this.pausarSozinha(c.id,motivo);return {estado:'pausada',codigo:motivo};}
  const modelo=await this.op.repo.transacao(tx=>this.modeloTx(tx,c.modelo_id));
  if(!modelo){await this.pausarSozinha(c.id,'MODELO_INDISPONIVEL');return {estado:'pausada',codigo:'MODELO_INDISPONIVEL'};}
  let midia:string|undefined;
  try{midia=await this.garantirMidia(modelo);}catch(e){const codigo=codigoErro(e,'DISPARO_IMAGEM_INDISPONIVEL').replace(/^DISPARO_/,'');await this.pausarSozinha(c.id,codigo);return {estado:'pausada',codigo};}
  return this.op.repo.transacao(async tx=>{
   const atual=(await tx.query<{situacao:string}>('SELECT situacao FROM atendimento_operacao.disparo_campanha WHERE id=$1 FOR UPDATE',[c.id])).rows[0];
   if(atual?.situacao!=='enviando')return {estado:'parou'};
   const d=(await tx.query<{chave:string;telefone:string;nome:string;tentativa:number}>("SELECT chave,telefone,nome,tentativa FROM atendimento_operacao.disparo_contato WHERE campanha_id=$1 AND situacao='na_fila' ORDER BY posicao LIMIT 1 FOR UPDATE SKIP LOCKED",[c.id])).rows[0];
   if(!d){
    const pendentes=Number((await tx.query<{n:string}>("SELECT count(*) n FROM atendimento_operacao.disparo_contato d JOIN atendimento_operacao.intencao i ON i.id=d.intencao_id WHERE d.campanha_id=$1 AND i.estado IN ('pendente','processando')",[c.id])).rows[0].n);
    if(pendentes)return {estado:'aguardando_envios'};
    const v=(await tx.query<{versao:string}>("UPDATE atendimento_operacao.disparo_campanha SET situacao='concluida',concluida_em=now(),motivo_pausa=null,versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao",[c.id])).rows[0];
    await this.op.repo.auditar(tx,IDENTIDADE_DISPAROS,c.id,'disparos_campanha_concluir',Number(v.versao));
    return {estado:'concluida'};
   }
   const fora=(await foraDaListaTx(tx,[d.chave],regras)).get(d.chave);
   if(fora){await tx.query("UPDATE atendimento_operacao.disparo_contato SET situacao='fora',codigo=$3 WHERE campanha_id=$1 AND chave=$2",[c.id,d.chave,fora]);return {estado:'fora',codigo:fora};}
   await tx.query('SAVEPOINT disparo_contato');
   try{
    const destino=await destinoDisparoTx(this.op.repo,tx,{telefone:d.telefone,nome:d.nome});
    if('bloqueio' in destino){await tx.query("UPDATE atendimento_operacao.disparo_contato SET situacao='falhou',codigo=$3 WHERE campanha_id=$1 AND chave=$2",[c.id,d.chave,destino.bloqueio]);return {estado:'falhou',codigo:destino.bloqueio};}
    const envio=await this.op.repo.enfileirarTx(tx,IDENTIDADE_DISPAROS,{conversaId:destino.conversaId,versao:destino.versao,idempotencia:idEstavel(`disparo:${c.id}:${d.chave}:${d.tentativa}`),tipo:'template',modeloId:modelo.id,variaveis:this.variaveis(modelo,c.variavel,d.nome),...(midia?{cabecalhoMidiaId:midia}:{})},'automacao');
    await tx.query("UPDATE atendimento_operacao.disparo_contato SET situacao='enviado',intencao_id=$3,conversa_id=$4,enfileirado_em=now(),enviado_em=now(),codigo=null WHERE campanha_id=$1 AND chave=$2",[c.id,d.chave,envio.id,destino.conversaId]);
    await this.op.repo.notificarChat(tx);
    return {estado:'enfileirado'};
   }catch(e){
    // Erro da fila do Chat vale para a campanha (template, permissão, banco): para e espera a equipe.
    await tx.query('ROLLBACK TO SAVEPOINT disparo_contato');
    const codigo=codigoErro(e,'FILA_RECUSOU');
    const v=(await tx.query<{versao:string}>("UPDATE atendimento_operacao.disparo_campanha SET situacao='pausada',motivo_pausa='FILA_RECUSOU',versao=versao+1,atualizada_em=now() WHERE id=$1 RETURNING versao",[c.id])).rows[0];
    await this.op.repo.auditar(tx,IDENTIDADE_DISPAROS,c.id,'disparos_campanha_pausar_sozinha',Number(v.versao));
    this.op.registrar?.({evento:'disparo_pausado',campanha:c.id,motivo:'FILA_RECUSOU',codigo,horario:agora.toISOString()});
    return {estado:'pausada',codigo:'FILA_RECUSOU'};
   }
  });
 }

 /** Revalida, imediatamente antes do POST, uma intenção da Central: contato de campanha
 * ainda enviando e fora dos descadastrados, teste recente ou confirmação de saída. */
 async validarEnvio(t:IntencaoOperacao){
  if(!this.ligado()||t.autor_id!==IDENTIDADE_DISPAROS.id||t.conteudo.autor!=='automacao'||t.conteudo.ficticia)return false;
  return this.op.repo.transacao(async tx=>{
   const telefone=String(t.conteudo.telefone??'');
   const d=(await tx.query<{telefone:string;chave:string;nome:string;situacao:string;modelo_id:string;variavel:'primeiro_nome'|'texto_fixo'}>(`SELECT d.telefone,d.chave,d.nome,c.situacao,c.modelo_id,c.variavel FROM atendimento_operacao.disparo_contato d
    JOIN atendimento_operacao.disparo_campanha c ON c.id=d.campanha_id WHERE d.intencao_id=$1`,[t.id])).rows[0];
   if(d){
    if(d.situacao!=='enviando'||t.conteudo.tipo!=='template'||t.conteudo.modeloId!==d.modelo_id||!mesmoTelefone(telefone,d.telefone))return false;
    if((await tx.query('SELECT 1 FROM atendimento_operacao.disparo_descadastro WHERE chave=$1',[d.chave])).rowCount)return false;
    const m=await this.modeloTx(tx,d.modelo_id);
    return !!m&&hashOperacao(t.conteudo.variaveis??[])===hashOperacao(this.variaveis(m,d.variavel,d.nome));
   }
   const teste=(await tx.query<{telefone:string;modelo_id:string}>(`SELECT telefone,modelo_id FROM atendimento_operacao.disparo_teste WHERE intencao_id=$1 AND em>now()-interval '30 minutes'`,[t.id])).rows[0];
   if(teste)return t.conteudo.tipo==='template'&&t.conteudo.modeloId===teste.modelo_id&&mesmoTelefone(telefone,teste.telefone);
   const saida=(await tx.query<{telefone:string}>(`SELECT telefone FROM atendimento_operacao.disparo_descadastro WHERE confirmacao_intencao_id=$1 AND em>now()-interval '1 hour'`,[t.id])).rows[0];
   if(saida)return t.conteudo.tipo==='text'&&t.conteudo.texto===TEXTO_CONFIRMACAO_SAIDA_DISPARO&&mesmoTelefone(telefone,saida.telefone);
   return false;
  });
 }
}
