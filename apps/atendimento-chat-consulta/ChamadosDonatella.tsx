import {useEffect,useRef,useState} from 'react';
import {Hand} from 'lucide-react';
import type {ChamadoAbertoOperacao,ClienteOperacao} from './operacao-api';
import './ChamadosDonatella.css';

/** Faixa fixa acima da lista: conversas em que a Donatella chamou a equipe e
 * ninguém assumiu ainda. Toca o som de chamado quando um novo chega e de novo
 * aos 15 minutos sem dono (para quem estiver com o som ligado). */
export const REAVISO_SOM_CHAMADO_MS=15*60000;
const EQUIPES={comercial:'Comercial',suporte:'Suporte'} as const;
export function esperaChamado(abertoEm:string,agora:number){const min=Math.max(0,Math.floor((agora-Date.parse(abertoEm))/60000));return min<1?'agora':min<60?`há ${min} min`:`há ${Math.floor(min/60)} h ${min%60} min`;}
type Props={cliente:ClienteOperacao;revisao:number;avisarSom:()=>void;abrir:(c:ChamadoAbertoOperacao)=>void;falhar:(e:unknown)=>void;ocupado?:boolean};
export default function ChamadosDonatella({cliente,revisao,avisarSom,abrir,falhar,ocupado}:Props){
 const [chamados,setChamados]=useState<ChamadoAbertoOperacao[]>([]),[agora,setAgora]=useState(()=>Date.now());
 const vistos=useRef<Set<string>|null>(null),reavisados=useRef(new Set<string>());
 useEffect(()=>{const c=new AbortController();void cliente.chamados(c.signal).then(lista=>{
  // Na primeira leitura só registra o que já estava aberto, sem tocar.
  if(vistos.current&&lista.some(ch=>!vistos.current!.has(ch.id)))avisarSom();
  vistos.current=new Set(lista.map(ch=>ch.id));setChamados(lista);setAgora(Date.now());
 }).catch(e=>{if(!c.signal.aborted&&e instanceof Error&&e.message==='LOGIN')falhar(e);});return()=>c.abort();},[cliente,revisao,avisarSom,falhar]);
 useEffect(()=>{const t=setInterval(()=>setAgora(Date.now()),30000);return()=>clearInterval(t);},[]);
 useEffect(()=>{
  const vencidos=chamados.filter(ch=>agora-Date.parse(ch.abertoEm)>=REAVISO_SOM_CHAMADO_MS&&!reavisados.current.has(ch.id));
  if(vencidos.length){vencidos.forEach(ch=>reavisados.current.add(ch.id));avisarSom();}
 },[chamados,agora,avisarSom]);
 if(!chamados.length)return null;
 return <section className="chamados-donatella" aria-label="Chamados da Donatella aguardando a equipe">
  <header><Hand size={15} aria-hidden="true"/><strong>{chamados.length===1?'1 chamado da Donatella':`${chamados.length} chamados da Donatella`}</strong><span>aguardando alguém assumir</span></header>
  <ul>{chamados.map(ch=>{const atrasado=agora-Date.parse(ch.abertoEm)>=REAVISO_SOM_CHAMADO_MS;return <li key={ch.id}><button type="button" className={'chamado-item'+(atrasado?' atrasado':'')} disabled={ocupado} onClick={()=>abrir(ch)} aria-label={`Abrir conversa de ${ch.nome}. Chamado para o ${EQUIPES[ch.equipe]}, ${esperaChamado(ch.abertoEm,agora)}. ${ch.resumo}`}>
   <span className={'chip chamado-equipe equipe-'+ch.equipe}>{EQUIPES[ch.equipe]}</span><span className="chamado-nome">{ch.nome}</span><time dateTime={ch.abertoEm}>{esperaChamado(ch.abertoEm,agora)}</time>
   <small>{ch.resumo}</small>
  </button></li>;})}</ul>
 </section>;
}
