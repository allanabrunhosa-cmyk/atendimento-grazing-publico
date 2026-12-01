import {useEffect,useRef,useState} from 'react';
import {Hand} from 'lucide-react';
import type {ChamadoAbertoOperacao,ClienteOperacao,DuvidaAbertaOperacao} from './operacao-api';
import './ChamadosDonatella.css';

/** Faixa fixa acima da lista: conversas em que a Donatella chamou a equipe e
 * ninguém assumiu ainda, e as dúvidas que ela perguntou ao consultor. Toca o som
 * de chamado quando um novo chega e de novo aos 15 minutos sem dono (para quem
 * estiver com o som ligado). As dúvidas não tocam: o consultor é avisado no celular. */
export const REAVISO_SOM_CHAMADO_MS=15*60000;
const EQUIPES={comercial:'Comercial',suporte:'Suporte'} as const;
export function esperaChamado(abertoEm:string,agora:number){const min=Math.max(0,Math.floor((agora-Date.parse(abertoEm))/60000));return min<1?'agora':min<60?`há ${min} min`:`há ${Math.floor(min/60)} h ${min%60} min`;}
/** Situação da dúvida para a faixa: quanto falta para o plantão, ou que já foi respondida. */
export function situacaoDuvida(d:Pick<DuvidaAbertaOperacao,'estado'|'equipeEm'>,agora:number){
 if(d.estado==='respondida'||d.estado==='retomada')return 'respondida, ela está retomando';
 const min=Math.ceil((Date.parse(d.equipeEm)-agora)/60000);return min<=0?'chamando o plantão':`plantão em ${min} min`;
}
type Props={cliente:ClienteOperacao;revisao:number;avisarSom:()=>void;abrir:(c:{conversaId:string;nome:string})=>void;falhar:(e:unknown)=>void;ocupado?:boolean};
export default function ChamadosDonatella({cliente,revisao,avisarSom,abrir,falhar,ocupado}:Props){
 const [chamados,setChamados]=useState<ChamadoAbertoOperacao[]>([]),[duvidas,setDuvidas]=useState<DuvidaAbertaOperacao[]>([]),[agora,setAgora]=useState(()=>Date.now());
 const vistos=useRef<Set<string>|null>(null),reavisados=useRef(new Set<string>());
 useEffect(()=>{const c=new AbortController();void cliente.chamados(c.signal).then(({chamados:lista,duvidas})=>{
  // Na primeira leitura só registra o que já estava aberto, sem tocar.
  if(vistos.current&&lista.some(ch=>!vistos.current!.has(ch.id)))avisarSom();
  vistos.current=new Set(lista.map(ch=>ch.id));setChamados(lista);setDuvidas(duvidas);setAgora(Date.now());
 }).catch(e=>{if(!c.signal.aborted&&e instanceof Error&&e.message==='LOGIN')falhar(e);});return()=>c.abort();},[cliente,revisao,avisarSom,falhar]);
 useEffect(()=>{const t=setInterval(()=>setAgora(Date.now()),30000);return()=>clearInterval(t);},[]);
 useEffect(()=>{
  const vencidos=chamados.filter(ch=>agora-Date.parse(ch.abertoEm)>=REAVISO_SOM_CHAMADO_MS&&!reavisados.current.has(ch.id));
  if(vencidos.length){vencidos.forEach(ch=>reavisados.current.add(ch.id));avisarSom();}
 },[chamados,agora,avisarSom]);
 // Uma conversa com chamado aberto aparece só como chamado.
 const comChamado=new Set(chamados.map(ch=>ch.conversaId)),soDuvidas=duvidas.filter(d=>!comChamado.has(d.conversaId));
 if(!chamados.length&&!soDuvidas.length)return null;
 const partes=[chamados.length?(chamados.length===1?'1 chamado':`${chamados.length} chamados`):'',soDuvidas.length?(soDuvidas.length===1?'1 dúvida':`${soDuvidas.length} dúvidas`):''].filter(Boolean).join(' e ');
 return <section className="chamados-donatella" aria-label="Chamados e dúvidas da Donatella">
  <header><Hand size={15} aria-hidden="true"/><strong>{partes} da Donatella</strong><span>{chamados.length?'aguardando alguém assumir':'perguntadas ao consultor'}</span></header>
  <ul>
   {chamados.map(ch=>{const atrasado=agora-Date.parse(ch.abertoEm)>=REAVISO_SOM_CHAMADO_MS;return <li key={ch.id}><button type="button" className={'chamado-item'+(atrasado?' atrasado':'')} disabled={ocupado} onClick={()=>abrir(ch)} aria-label={`Abrir conversa de ${ch.nome}. Chamado para o ${EQUIPES[ch.equipe]}, ${esperaChamado(ch.abertoEm,agora)}. ${ch.resumo}`}>
    <span className={'chip chamado-equipe equipe-'+ch.equipe}>{EQUIPES[ch.equipe]}</span><span className="chamado-nome">{ch.nome}</span><time dateTime={ch.abertoEm}>{esperaChamado(ch.abertoEm,agora)}</time>
    <small>{ch.resumo}</small>
   </button></li>;})}
   {soDuvidas.map(d=><li key={d.id}><button type="button" className="chamado-item duvida" disabled={ocupado} onClick={()=>abrir(d)} aria-label={`Abrir conversa de ${d.nome}. A Donatella perguntou ao consultor, ${situacaoDuvida(d,agora)}. ${d.resumo}`}>
    <span className="chip chamado-equipe equipe-duvida">Dúvida</span><span className="chamado-nome">{d.nome}</span><time dateTime={d.equipeEm}>{situacaoDuvida(d,agora)}</time>
    <small>{d.resumo}</small>
   </button></li>)}
  </ul>
 </section>;
}
