import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import {CalendarDays,RefreshCw,TriangleAlert} from 'lucide-react';
import {Popover,PopoverContent,PopoverTrigger} from '../../src/components/ui/popover';
import {CAMINHOS_VENDA,FAIXAS_ESPERA,META_RESPOSTA_MIN,PERIODOS_RESULTADOS,diaLocal,problemaDatasResultados,type FiltroResultados,type PainelResultados} from '../../src/lib/atendimento/operacao-resultados';
import {porcentagemDisparo as porcentagem} from '../../src/lib/atendimento/operacao-disparos';
import {ErroOperacao,type ClienteOperacao} from './operacao-api';
import {qtd,quando,reais} from './disparos-ui';
import './Resultados.css';

const PERIODOS=(['hoje','7d','30d','mes'] as const);
const plural=(n:number,um:string,varios:string)=>`${qtd(n)} ${n===1?um:varios}`;
const espera=(min:number)=>min<60?`${min} min`:`${Math.floor(min/60)}h${min%60?String(min%60).padStart(2,'0'):''}`;
const dolar=(v:number)=>'US$ '+v.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2});
const dia=(iso:string)=>new Date(iso).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit'});
/** "10/12 a 16/12"; com o ano quando algum dos dias não é deste ano. */
function intervalo(de:string,ate:string){
 const comAno=[de,ate].some(d=>d.slice(0,4)!==diaLocal(Date.now()).slice(0,4)),curto=(d:string)=>d.slice(8)+'/'+d.slice(5,7)+(comAno?'/'+d.slice(0,4):'');
 return de===ate?curto(de):`${curto(de)} a ${curto(ate)}`;
}

/** Os números vêm prontos do servidor; a tela só mostra. Regras em docs/RESULTADOS.md. */
export default function Resultados({cliente,falhar}:{cliente:ClienteOperacao;falhar:(e:unknown)=>void}){
 const [filtro,setFiltro]=useState<FiltroResultados>({periodo:'30d'}),[painel,setPainel]=useState<PainelResultados|null>(null),[situacao,setSituacao]=useState<'carregando'|'pronto'|'falhou'|'indisponivel'>('carregando');
 const pedido=useRef<AbortController|null>(null);
 const carregar=useCallback(async(f:FiltroResultados)=>{
  pedido.current?.abort();const c=new AbortController();pedido.current=c;setSituacao('carregando');
  try{const v=await cliente.painelResultados(f,c.signal);if(!c.signal.aborted){setPainel(v);setSituacao('pronto');}}
  catch(e){if(c.signal.aborted)return;if(e instanceof ErroOperacao&&e.status===404){setSituacao('indisponivel');return;}setSituacao('falhou');falhar(e);}
 },[cliente,falhar]);
 useEffect(()=>{let vivo=true;queueMicrotask(()=>{if(vivo)void carregar(filtro);});return()=>{vivo=false;pedido.current?.abort();};},[carregar,filtro]);
 if(situacao==='indisponivel')return <section className="panel empty-state"><h2>Resultados</h2><p>Esta aba ainda não está ligada no servidor.</p></section>;
 // Ao trocar o período, os números antigos não ficam com o rótulo do novo.
 const atual=painel&&painel.periodo===filtro.periodo&&(filtro.periodo!=='personalizado'||painel.de===filtro.de&&painel.ate===filtro.ate)?painel:null,carregando=situacao==='carregando';
 return <div className="resultados" aria-busy={carregando}>
  <div className="resultados-topo">
   <div className="resultados-segmento" role="group" aria-label="Período">{PERIODOS.map(p=><button key={p} type="button" aria-pressed={p===filtro.periodo} onClick={()=>{if(p!==filtro.periodo)setFiltro({periodo:p});}}>{PERIODOS_RESULTADOS[p]}</button>)}<Datas ativo={filtro.periodo==='personalizado'} de={atual?.de??''} ate={atual?.ate??''} aplicar={(de,ate)=>setFiltro({periodo:'personalizado',de,ate})}/></div>
   {atual&&<span className="resultados-nota">{intervalo(atual.de,atual.ate)}</span>}
   <span className="flex-spacer"/>
   {atual&&<span className="resultados-nota">Atualizado às {quando(atual.atualizadoEm)}</span>}
   <button type="button" className="btn" disabled={carregando} onClick={()=>void carregar(filtro)}><RefreshCw size={16} aria-hidden="true"/>Atualizar</button>
  </div>
  {atual?<Blocos painel={atual}/>:<section className="panel"><p role="status">{carregando?'Somando os resultados…':'Os resultados não carregaram. Clique em Atualizar para tentar de novo.'}</p></section>}
 </div>;
}

/** Abre já com as datas do período em tela. Os números só mudam ao aplicar. */
function Datas({ativo,de,ate,aplicar}:{ativo:boolean;de:string;ate:string;aplicar:(de:string,ate:string)=>void}){
 const [aberto,setAberto]=useState(false),[inicio,setInicio]=useState(''),[fim,setFim]=useState(''),[erro,setErro]=useState<string|null>(null);
 const hoje=diaLocal(Date.now());
 function abrir(v:boolean){if(v){setInicio(de||hoje);setFim(ate||hoje);setErro(null);}setAberto(v);}
 function enviar(e:FormEvent){e.preventDefault();const problema=problemaDatasResultados(inicio,fim,new Date());setErro(problema);if(!problema){aplicar(inicio,fim);setAberto(false);}}
 return <Popover open={aberto} onOpenChange={abrir}><PopoverTrigger type="button" aria-pressed={ativo}><CalendarDays size={14} aria-hidden="true"/>{PERIODOS_RESULTADOS.personalizado}</PopoverTrigger>
  <PopoverContent className="operacao-filtros-popup resultados-datas" align="start" aria-label="Período personalizado"><form noValidate onSubmit={enviar}>
   <label>Data inicial<input className="field" type="date" max={hoje} value={inicio} onChange={e=>{setInicio(e.target.value);setErro(null);}}/></label>
   <label>Data final<input className="field" type="date" max={hoje} value={fim} onChange={e=>{setFim(e.target.value);setErro(null);}}/></label>
   {erro&&<p role="alert">{erro}</p>}
   <button className="btn primary">Aplicar</button>
  </form></PopoverContent></Popover>;
}

function Numero({rotulo,valor,detalhe}:{rotulo:string;valor:string;detalhe:string}){return <div className="resultados-numero"><span>{rotulo}</span><strong>{valor}</strong><span>{detalhe}</span></div>;}
function Barras({titulo,linhas}:{titulo:string;linhas:{nome:string;quantidade:number}[]}){
 const maior=Math.max(1,...linhas.map(l=>l.quantidade));
 return <div><h3>{titulo}</h3><ul className="resultados-barras">{linhas.map(l=><li key={l.nome}><span>{l.nome}</span><span className="resultados-trilho" aria-hidden="true"><i style={{width:l.quantidade/maior*100+'%'}}/></span><strong>{qtd(l.quantidade)}</strong></li>)}</ul></div>;
}

function Blocos({painel:p}:{painel:PainelResultados}){
 const {agora,equipe,donatella}=p,concluidas=equipe.respondidas+equipe.semResposta;
 // Período inteiro antes do primeiro registro: zero aqui seria falta de dado, não bom resultado.
 const semRegistro=!!equipe.desde&&diaLocal(Date.parse(equipe.desde))>p.ate;
 return <>
  <section className="panel" aria-label="Agora"><h2>Agora</h2><div className="resultados-numeros">
   <Numero rotulo="Esperando a equipe" valor={qtd(agora.esperando)} detalhe={agora.esperaMaisAntigaMin===null?'ninguém na espera':`a mais antiga há ${espera(agora.esperaMaisAntigaMin)}`}/>
   <Numero rotulo="Com a equipe" valor={qtd(agora.comEquipe)} detalhe={agora.comEquipe===1?'conversa aberta':'conversas abertas'}/>
   <Numero rotulo="Orçamentos em aberto" valor={reais(agora.orcamentos.valor)} detalhe={plural(agora.orcamentos.quantidade,'orçamento','orçamentos')}/>
  </div></section>
  <Vendas vendas={p.vendas} lendo={p.lendoPedidos}/>
  <section className="panel" aria-label="Tempo de resposta da equipe"><h2>Tempo de resposta da equipe</h2>
   {equipe.desde&&equipe.desde>p.inicio&&<p className="resultados-aviso" role="note"><TriangleAlert size={16} aria-hidden="true"/><span>As passagens para a equipe são registradas desde {dia(equipe.desde)}. {semRegistro?'Não há dados neste período.':'Este bloco não inclui os dias anteriores.'}</span></p>}
   {!semRegistro&&<><div className="resultados-numeros">
    <Numero rotulo="Tempo típico" valor={equipe.tempoTipicoMin===null?'—':espera(equipe.tempoTipicoMin)} detalhe="da passagem à primeira resposta"/>
    <Numero rotulo={`Em até ${META_RESPOSTA_MIN} min`} valor={concluidas?porcentagem(equipe.dentroDaMeta,concluidas)+'%':'—'} detalhe={`${qtd(equipe.dentroDaMeta)} de ${plural(concluidas,'passagem','passagens')}`}/>
    <Numero rotulo="Ficaram sem resposta" valor={qtd(equipe.semResposta)} detalhe={`de ${plural(concluidas,'passagem','passagens')}`}/>
   </div>
   <p className="resultados-nota">Só conta o horário de atendimento de cada equipe.{equipe.aguardando>0&&` ${equipe.aguardando===1?'1 passagem ainda espera':qtd(equipe.aguardando)+' passagens ainda esperam'} resposta e não ${equipe.aguardando===1?'entra':'entram'} na conta.`}{equipe.retomadas>0&&` A Donatella retomou ${plural(equipe.retomadas,'conversa','conversas')} antes da equipe.`}</p></>}
   {equipe.respondidas>0&&<div className="resultados-duas">
    <Barras titulo="Passagens por tempo de espera" linhas={FAIXAS_ESPERA.map((f,i)=>({nome:f.nome,quantidade:equipe.faixas[i]}))}/>
    <div><h3>Por pessoa</h3><table className="resultados-tabela"><thead><tr><th scope="col">Quem respondeu</th><th scope="col">Respostas</th><th scope="col">Tempo típico</th></tr></thead><tbody>{equipe.pessoas.map(x=><tr key={x.nome}><th scope="row">{x.nome}</th><td>{qtd(x.respostas)}</td><td>{espera(x.tempoTipicoMin)}</td></tr>)}</tbody></table></div>
   </div>}
  </section>
  <section className="panel" aria-label="Donatella"><h2>Donatella</h2><div className="resultados-numeros">
   <Numero rotulo="Conversas atendidas" valor={qtd(donatella.conversas)} detalhe="no período"/>
   <Numero rotulo="Sem precisar da equipe" valor={donatella.conversas?porcentagem(donatella.semEquipe,donatella.conversas)+'%':'—'} detalhe={plural(donatella.semEquipe,'conversa','conversas')}/>
   <Numero rotulo="Custo da IA" valor={dolar(Number(donatella.custoUsd))} detalhe={donatella.conversas?`${dolar(Number(donatella.custoUsd)/donatella.conversas)} por conversa`:'sem conversas no período'}/>
  </div>{donatella.motivos.length>0&&<Barras titulo="Por que ela passou para a equipe" linhas={donatella.motivos}/>}</section>
  <Horas horas={p.horas}/>
 </>;
}

function Vendas({vendas,lendo}:{vendas:PainelResultados['vendas'];lendo:boolean}){
 const quantidade=vendas.reduce((s,v)=>s+v.quantidade,0),valor=vendas.reduce((s,v)=>s+Number(v.valor),0),ticket=(total:number,n:number)=>n?reais(String(total/n)):'—';
 return <section className="panel" aria-label="Vendas do atendimento"><h2>Vendas do atendimento</h2>
  {lendo?<p className="resultados-aviso" role="note"><TriangleAlert size={16} aria-hidden="true"/><span>Os pedidos da loja ainda estão sendo lidos. As vendas aparecem aqui quando a leitura terminar.</span></p>:!quantidade?<p className="resultados-nota">Nenhuma venda passou pelo atendimento neste período.</p>:<>
   <div className="resultados-partes" aria-hidden="true">{vendas.filter(v=>Number(v.valor)>0).map(v=><span key={v.caminho} className={'resultados-cor-'+v.caminho} style={{flexGrow:Number(v.valor)}} title={`${CAMINHOS_VENDA[v.caminho]}: ${reais(v.valor)} (${porcentagem(Number(v.valor),valor)}%)`}/>)}</div>
   <div className="resultados-rolagem"><table className="resultados-tabela"><thead><tr><th scope="col">Caminho</th><th scope="col">Vendas</th><th scope="col">Valor</th><th scope="col">Ticket médio</th></tr></thead>
    <tbody>{vendas.map(v=><tr key={v.caminho}><th scope="row"><i className={'resultados-marca resultados-cor-'+v.caminho} aria-hidden="true"/>{CAMINHOS_VENDA[v.caminho]}</th><td>{qtd(v.quantidade)}</td><td>{reais(v.valor)}</td><td>{ticket(Number(v.valor),v.quantidade)}</td></tr>)}</tbody>
    <tfoot><tr><th scope="row">Total</th><td>{qtd(quantidade)}</td><td>{reais(String(valor))}</td><td>{ticket(valor,quantidade)}</td></tr></tfoot></table></div>
   <p className="resultados-nota">O cliente conversou nos 7 dias antes da compra, com o mesmo telefone. iFood e compras sem conversa ficam de fora.</p>
  </>}
 </section>;
}

function Horas({horas}:{horas:PainelResultados['horas']}){
 const total=horas.reduce((s,h)=>s+h.aberto+h.fora,0),fora=horas.reduce((s,h)=>s+h.fora,0),maior=Math.max(1,...horas.map(h=>h.aberto+h.fora));
 return <section className="panel" aria-label="Horário em que o cliente chama"><h2>Horário em que o cliente chama</h2>
  {!total?<p className="resultados-nota">Nenhuma conversa começou neste período.</p>:<>
   <p className="resultados-legenda"><span><i className="resultados-marca resultados-cor-aberto" aria-hidden="true"/>Comercial aberto, segunda a sexta, 8h às 18h</span><span><i className="resultados-marca resultados-cor-fora" aria-hidden="true"/>Fora desse horário, {porcentagem(fora,total)}% das conversas</span></p>
   <div className="resultados-horas" aria-hidden="true">{horas.map((h,i)=><div key={i} className="resultados-hora"><span className="resultados-dica"><strong>{i}h</strong>{plural(h.aberto+h.fora,'conversa','conversas')}{h.aberto>0&&h.fora>0&&<small>{qtd(h.fora)} fora do horário</small>}</span>{h.fora>0&&<i className="resultados-cor-fora" style={{height:h.fora/maior*100+'%'}}/>}{h.aberto>0&&<i className="resultados-cor-aberto" style={{height:h.aberto/maior*100+'%'}}/>}</div>)}</div>
   <div className="resultados-eixo" aria-hidden="true">{horas.map((_,i)=><span key={i}>{i%6===0||i===23?i+'h':''}</span>)}</div>
   <details className="resultados-detalhes"><summary>Ver em tabela</summary><table className="resultados-tabela"><thead><tr><th scope="col">Hora</th><th scope="col">Comercial aberto</th><th scope="col">Fora do horário</th></tr></thead><tbody>{horas.map((h,i)=><tr key={i}><th scope="row">{i}h</th><td>{qtd(h.aberto)}</td><td>{qtd(h.fora)}</td></tr>)}</tbody></table></details>
  </>}
 </section>;
}
