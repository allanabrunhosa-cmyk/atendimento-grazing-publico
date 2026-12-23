import 'server-only';
import {createHmac,timingSafeEqual} from 'node:crypto';
import type {IncomingMessage,ServerResponse} from 'node:http';
import type {PoolClient} from 'pg';
import type {RepositorioOperacaoPg} from './operacao-repositorio-pg';
import {emailDisparo} from './operacao-disparos-email';
import {registrarSaidaEmailTx} from './operacao-disparos-email-envio';

/** Retornos da Resend: entregue, abriu, clicou, voltou, marcou como spam e saiu da lista.
 * Repetir ou trocar a ordem dos avisos não muda o resultado: a situação só anda para a frente. */
type Objeto=Record<string,unknown>;
const objeto=(v:unknown):v is Objeto=>!!v&&typeof v==='object'&&!Array.isArray(v);
export const CAMINHO_RETORNO_EMAIL='/operacao/email/retorno';
const LIMITE_CORPO=256*1024,TOLERANCIA_S=300;

/** Assinatura Svix: HMAC-SHA256 de "id.instante.corpo", com o segredo em base64 depois de whsec_. */
export function assinaturaRetornoValida(segredo:string,h:{id:unknown;instante:unknown;assinatura:unknown},corpo:Buffer,agora=Date.now()){
 if(!/^whsec_[A-Za-z0-9+/]{16,}={0,2}$/.test(segredo)||typeof h.id!=='string'||!h.id||h.id.length>200||typeof h.instante!=='string'||!/^\d{9,11}$/.test(h.instante)||typeof h.assinatura!=='string'||h.assinatura.length>2000)return false;
 if(Math.abs(agora/1000-Number(h.instante))>TOLERANCIA_S)return false;
 const certa=createHmac('sha256',Buffer.from(segredo.slice(6),'base64')).update(`${h.id}.${h.instante}.`).update(corpo).digest();
 return h.assinatura.split(' ').some(a=>{const [versao,valor]=a.split(',');if(versao!=='v1'||!valor)return false;const b=Buffer.from(valor,'base64');return b.length===certa.length&&timingSafeEqual(b,certa);});
}

const AVANCOS:Record<string,{situacao:string;de:string[]}>={
 'email.delivered':{situacao:'entregue',de:['na_fila','enviado']},
 'email.opened':{situacao:'aberto',de:['na_fila','enviado','entregue']},
 'email.clicked':{situacao:'clicou',de:['na_fila','enviado','entregue','aberto']},
};
/** Código da falha e se o endereço sai de vez das próximas campanhas. */
function falhaDoRetorno(tipo:string,d:Objeto):{codigo:string;sai:boolean}|null{
 if(tipo==='email.suppressed')return {codigo:'bloqueado',sai:true};
 if(tipo==='email.failed')return {codigo:'nao_saiu',sai:false};
 if(tipo!=='email.bounced')return null;
 const b=objeto(d.bounce)?d.bounce:{},sub=String(b.subType??'');
 if(sub==='MailboxFull')return {codigo:'caixa_cheia',sai:false};
 if(/suppress/i.test(sub))return {codigo:'bloqueado',sai:true};
 return b.type==='Permanent'&&['General','NoEmail',''].includes(sub)?{codigo:'inexistente',sai:true}:{codigo:'recusado',sai:false};
}
export async function receberRetornoEmailTx(tx:PoolClient,evento:unknown){
 if(!objeto(evento)||typeof evento.type!=='string'||!objeto(evento.data))return;
 const tipo=evento.type,d=evento.data,instante=typeof evento.created_at==='string'&&Number.isFinite(Date.parse(evento.created_at))?new Date(evento.created_at):new Date();
 const agora=new Date(),em=instante>agora?agora:instante;
 if(tipo==='contact.updated'){
  const email=d.unsubscribed===true&&typeof d.email==='string'?emailDisparo(d.email):null;
  if(email&&(await tx.query('SELECT 1 FROM atendimento_operacao.email_contato WHERE email=$1 AND enviado_em IS NOT NULL LIMIT 1',[email])).rowCount)await registrarSaidaEmailTx(tx,{email,como:'link'});
  return;
 }
 const para=Array.isArray(d.to)&&typeof d.to[0]==='string'?emailDisparo(d.to[0]):null;
 if(!para||typeof d.broadcast_id!=='string')return;
 const l=(await tx.query<{campanha_id:string}>('SELECT campanha_id FROM atendimento_operacao.email_lote WHERE broadcast_id=$1',[d.broadcast_id])).rows[0];
 if(!l)return;
 const mudar=(situacao:string,de:string[],codigo:string|null)=>tx.query('UPDATE atendimento_operacao.email_contato SET situacao=$3,codigo=$5,situacao_em=$6,enviado_em=coalesce(enviado_em,$6) WHERE campanha_id=$1 AND email=$2 AND situacao=ANY($4::text[])',[l.campanha_id,para,situacao,de,codigo,em]);
 // Clicar no link de sair não é interesse no e-mail.
 if(tipo==='email.clicked'&&/unsubscribe/i.test(String(objeto(d.click)?d.click.link??'':'')))return;
 if(Object.hasOwn(AVANCOS,tipo)){await mudar(AVANCOS[tipo].situacao,AVANCOS[tipo].de,null);return;}
 if(tipo==='email.complained'){await mudar('entregue',['na_fila','enviado'],null);await registrarSaidaEmailTx(tx,{email:para,como:'denuncia',campanhaId:l.campanha_id});return;}
 const f=falhaDoRetorno(tipo,d);if(!f)return;
 await mudar('falhou',['na_fila','enviado','entregue'],f.codigo);
 if(f.sai)await registrarSaidaEmailTx(tx,{email:para,como:'voltou',campanhaId:l.campanha_id});
}

/** Rota pública: só vale com a assinatura da Resend. Erro nosso devolve 503 e ela tenta de novo. */
export function criarRotaRetornoEmail(op:{repo:RepositorioOperacaoPg;segredo:string;agora?:()=>number;registrar?:(e:Objeto)=>void}){
 return async(req:IncomingMessage,res:ServerResponse,caminho:string)=>{
  if(caminho!==CAMINHO_RETORNO_EMAIL)return false;
  const responder=(status:number)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({recebido:status===200}));return true;};
  if(req.method!=='POST')return responder(405);
  const partes:Buffer[]=[];let n=0;for await(const b of req){n+=b.length;if(n>LIMITE_CORPO)return responder(413);partes.push(b);}
  const corpo=Buffer.concat(partes);
  if(!assinaturaRetornoValida(op.segredo,{id:req.headers['svix-id'],instante:req.headers['svix-timestamp'],assinatura:req.headers['svix-signature']},corpo,op.agora?.()))return responder(401);
  let evento:unknown;try{evento=JSON.parse(corpo.toString('utf8'));}catch{return responder(400);}
  try{await op.repo.transacao(tx=>receberRetornoEmailTx(tx,evento));}
  catch(e){op.registrar?.({evento:'email_retorno_falha',codigo:e instanceof Error&&/^[A-Z0-9_]{1,80}$/.test(e.message)?e.message:'RETORNO_FALHOU',horario:new Date().toISOString()});return responder(503);}
  return responder(200);
 };
}
