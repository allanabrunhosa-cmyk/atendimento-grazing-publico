import {Check,CheckCheck,CircleX,Clock,Radio,Send} from 'lucide-react';
import {SITUACOES_CAMPANHA,SITUACOES_ENVIO,type SituacaoCampanhaDisparo,type SituacaoEnvioDisparo} from '../../src/lib/atendimento/operacao-disparos';

const moeda=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
/** Valor decimal do servidor ("3870.00") em reais, sem centavos. */
export const reais=(v:string)=>moeda.format(Number(v));
export const qtd=(n:number)=>n.toLocaleString('pt-BR');
const fuso={timeZone:'America/Sao_Paulo'} as const;
const DIA=new Intl.DateTimeFormat('en-CA',{...fuso,year:'numeric',month:'2-digit',day:'2-digit'});
/** "16:42" se for hoje em São Paulo; senão "02/12, 10:00". */
export function quando(iso:string,agora=Date.now()){
 const d=new Date(iso),hora=d.toLocaleTimeString('pt-BR',{...fuso,hour:'2-digit',minute:'2-digit'});
 return DIA.format(d)===DIA.format(agora)?hora:d.toLocaleDateString('pt-BR',{...fuso,day:'2-digit',month:'2-digit'})+', '+hora;
}
export const iniciais=(nome:string)=>nome.trim().split(/\s+/).slice(0,2).map(p=>p[0]).join('').toUpperCase();

const TINTA_ENVIO:Record<SituacaoEnvioDisparo,string>={na_fila:'neutra',enviado:'neutra',entregue:'neutra',lido:'roxo',falhou:'perigo'};
const ICONE_ENVIO={na_fila:Clock,enviado:Send,entregue:Check,lido:CheckCheck,falhou:CircleX};
export function SituacaoEnvio({situacao}:{situacao:SituacaoEnvioDisparo}){
 const Icone=ICONE_ENVIO[situacao];
 return <span className={'disparos-situacao disparos-tinta-'+TINTA_ENVIO[situacao]}><Icone size={12} aria-hidden="true"/>{SITUACOES_ENVIO[situacao]}</span>;
}
const TINTA_CAMPANHA:Record<SituacaoCampanhaDisparo,string>={rascunho:'neutra',agendada:'roxo',enviando:'roxo',pausada:'aviso',concluida:'ok',cancelada:'neutra'};
export function SituacaoCampanha({situacao}:{situacao:SituacaoCampanhaDisparo}){
 return <span className={'disparos-situacao disparos-tinta-'+TINTA_CAMPANHA[situacao]}>{situacao==='enviando'&&<Radio size={12} aria-hidden="true"/>}{SITUACOES_CAMPANHA[situacao]}</span>;
}
/** Custo de referência por mensagem entregue, só para estimar. O preço real vem da tabela da Meta. */
export const CUSTO_REFERENCIA_MENSAGEM=0.38;
const doisDigitos=(n:number)=>String(n).padStart(2,'0');
/** Data local no formato do campo de data (aaaa-mm-dd). */
export const diaInput=(d:Date)=>`${d.getFullYear()}-${doisDigitos(d.getMonth()+1)}-${doisDigitos(d.getDate())}`;
export const amanhaDezHoras=()=>{const d=new Date(Date.now()+86400000);d.setHours(10,0,0,0);return d;};
