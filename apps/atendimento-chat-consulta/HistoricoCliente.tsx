import {useCallback,useEffect,useMemo,useRef,useState,type FormEvent} from 'react';
import {History,RefreshCw,Search} from 'lucide-react';
import type {ClienteOperacao} from './operacao-api';
import {criarClienteComercial,erroConsulta,type HistoricoClienteResposta,type PedidosComerciaisResposta} from './comercial-api';
import {STATUS_PEDIDO,formatarQuantidadeQuadro,formatarValorQuadro} from './QuadroPipeline';
import './HistoricoCliente.css';

type Props={cliente:ClienteOperacao;conversaId:string;podeConsultar:boolean};
type Consulta<T>={valor:T|null;erro:string;carregando:boolean};
const FUSO={timeZone:'America/Sao_Paulo'} as const,PEDIDOS_FECHADO=3;
const dia=(s:string)=>new Date(s).toLocaleDateString('pt-BR',FUSO);
const diaHora=(s:string)=>new Date(s).toLocaleString('pt-BR',{...FUSO,day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
/** "mai/2025" */
const mesAno=(s:string)=>{const p=new Intl.DateTimeFormat('pt-BR',{...FUSO,month:'short',year:'numeric'}).formatToParts(new Date(s)),parte=(t:string)=>p.find(v=>v.type===t)?.value.replace('.','')??'';return parte('month')+'/'+parte('year');};
const reais=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL',maximumFractionDigits:0});
const Itens=({itens}:{itens:{nome:string;quantidade:number}[]})=><ul>{itens.map((v,i)=><li key={i}>{formatarQuantidadeQuadro(v.quantidade)} × {v.nome}</li>)}</ul>;
const Situacao=({codigo,rotulo}:{codigo:string;rotulo?:string})=><span className="chip historico-situacao" data-situacao={codigo}>{STATUS_PEDIDO[codigo]??rotulo??codigo}</span>;

/** Pedidos do site feitos com o telefone do WhatsApp desta conversa. Só leitura.
 * Use com key={conversaId}: trocar de conversa descarta o que estava na tela. */
export function HistoricoCliente({cliente,conversaId,podeConsultar}:Props){
 const api=useMemo(()=>criarClienteComercial(cliente),[cliente]);
 const [historico,setHistorico]=useState<Consulta<HistoricoClienteResposta>>({valor:null,erro:'',carregando:true}),[todos,setTodos]=useState(false);
 const [buscando,setBuscando]=useState(false),[numero,setNumero]=useState(''),[busca,setBusca]=useState<Consulta<PedidosComerciaisResposta>|null>(null);
 const leitura=useRef<AbortController|null>(null),leituraBusca=useRef<AbortController|null>(null);
 const ler=useCallback(()=>{
  leitura.current?.abort();const c=new AbortController();leitura.current=c;
  void api.comercialHistorico(conversaId,c.signal).then(valor=>{if(!c.signal.aborted)setHistorico({valor,erro:'',carregando:false});}).catch(e=>{if(!c.signal.aborted)setHistorico({valor:null,erro:erroConsulta(e,'o histórico'),carregando:false});});
 },[api,conversaId]);
 useEffect(()=>{if(podeConsultar)ler();return()=>{leitura.current?.abort();leituraBusca.current?.abort();};},[ler,podeConsultar]);
 function buscar(e:FormEvent){
  e.preventDefault();if(!numero)return;leituraBusca.current?.abort();const c=new AbortController();leituraBusca.current=c;setBusca({valor:null,erro:'',carregando:true});
  void api.comercialPedidos(conversaId,numero,c.signal).then(valor=>{if(!c.signal.aborted)setBusca({valor,erro:'',carregando:false});}).catch(e=>{if(!c.signal.aborted)setBusca({valor:null,erro:erroConsulta(e,'o pedido no site'),carregando:false});});
 }
 const h=historico.valor,visiveis=h?.pedidos.slice(0,todos?undefined:PEDIDOS_FECHADO)??[];
 return <section className="detail-section historico-cliente" aria-label="Histórico do cliente">
  <div className="toolbar"><h2><History size={18} aria-hidden="true"/>Histórico do cliente</h2><span className="flex-spacer"/><button type="button" className="btn icon" aria-label="Atualizar histórico do cliente" title="Atualizar histórico do cliente" disabled={!podeConsultar||historico.carregando} onClick={()=>{setHistorico(v=>({...v,erro:'',carregando:true}));ler();}}><RefreshCw size={17} aria-hidden="true"/></button></div>
  {!podeConsultar?<p className="muted">Sua conta não tem permissão para consultar pedidos nesta conversa.</p>
  // A leitura é automática: a falha avisa sem alarme, para não disputar com os avisos de envio.
  :historico.erro?<p className="comercial-erro" role="status">{historico.erro}</p>
  :!h?<p role="status">Buscando o histórico…</p>
  :h.estado==='sem_telefone'?<p className="muted">Esta conversa não traz o telefone do cliente. O histórico aparece nas conversas do WhatsApp.</p>
  :<>
   {!h.totalPedidos?<p className="muted">Nenhum pedido do site com este telefone. O cliente pode ter comprado pelo iFood ou com outro número.</p>:<>
    <dl className="historico-resumo"><div><dt>Compras</dt><dd>{h.resumo.pedidos}</dd></div><div><dt>Total</dt><dd>{reais.format(Number(h.resumo.total))}</dd></div><div><dt>Desde</dt><dd>{h.resumo.desde?mesAno(h.resumo.desde):'—'}</dd></div></dl>
    {h.resumo.pedidos>1&&<div className="historico-grupo"><h3>Mais compra</h3>{h.maisComprados.length?<ul className="historico-produtos">{h.maisComprados.map((p,i)=><li key={i}><span>{p.nome}</span><small>{p.pedidos} de {h.resumo.pedidos} compras</small><i aria-hidden="true"><b style={{width:100*p.pedidos/h.resumo.pedidos+'%'}}/></i></li>)}</ul>:<p className="muted">Ainda não repetiu nenhum produto.</p>}{h.levaJunto.length>0&&<p className="muted">Costuma levar junto: {h.levaJunto.join(', ')}.</p>}</div>}
    <div className="historico-grupo"><h3>Pedidos</h3><div className="historico-pedidos">{visiveis.map((p,i)=><details key={p.numero} open={i===0}><summary><span>{p.numero} · {dia(p.data)}</span><Situacao codigo={p.status}/></summary><Itens itens={p.itens}/><p className="muted">{[p.agendamento??'Sem data de entrega no pedido',p.valor&&formatarValorQuadro(p.valor)].filter(Boolean).join(' · ')}</p></details>)}</div></div>
    {todos&&h.totalPedidos>h.pedidos.length&&<p className="muted">Mostrando os {h.pedidos.length} mais recentes de {h.totalPedidos}.</p>}
    {h.parcial&&<p className="muted">A conta considera só os {h.totalPedidos.toLocaleString('pt-BR')} pedidos mais recentes.</p>}
   </>}
   <div className="historico-acoes">{h.pedidos.length>PEDIDOS_FECHADO&&<button type="button" className="btn" aria-expanded={todos} onClick={()=>setTodos(v=>!v)}>{todos?'Ver menos':`Ver os ${h.totalPedidos} pedidos`}</button>}<button type="button" className="btn" aria-expanded={buscando} onClick={()=>setBuscando(v=>!v)}><Search size={14} aria-hidden="true"/>Buscar por número</button></div>
   {buscando&&<form className="historico-busca" onSubmit={buscar}><label>Número do pedido<input className="field" autoFocus autoComplete="off" inputMode="numeric" maxLength={40} value={numero} onChange={e=>{setNumero(e.target.value.replace(/[^A-Za-z0-9#_-]/g,''));leituraBusca.current?.abort();setBusca(null);}}/></label><button className="btn" disabled={!numero||busca?.carregando}>Buscar</button></form>}
   {buscando&&busca&&(busca.carregando?<p role="status">Consultando o site…</p>:busca.erro?<p className="comercial-erro" role="alert">{busca.erro}</p>:busca.valor&&<>
    {!busca.valor.pedidos.length&&<p role="status">{busca.valor.mensagem??'Nenhum pedido com este número para este cliente.'}</p>}
    {busca.valor.pedidos.map(p=><article className="historico-encontrado" key={p.numero}><h3>Pedido {p.numero}<Situacao codigo={p.status.codigo} rotulo={p.status.rotulo}/></h3><p className="muted">Pedido em {dia(p.data)}</p><Itens itens={p.itens}/>{p.agendamento&&<p>{p.agendamento}</p>}{p.rastreio&&<p>Rastreio: {p.rastreio}</p>}<small>Consultado no site em {diaHora(p.consultadoEm)}.</small></article>)}
   </>)}
   <small className="historico-fonte">{h.conferidoEm?`Pedidos do site com este telefone, conferidos em ${diaHora(h.conferidoEm)}. O iFood não entra.`:'O histórico ainda está sendo carregado do site. Pode faltar pedido antigo.'}</small>
  </>}
 </section>;
}
