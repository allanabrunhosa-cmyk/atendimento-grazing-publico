import {useCallback,useEffect,useMemo,useRef,useState,type DragEvent} from 'react';
import {AlarmClock,ChevronLeft,ChevronRight,ExternalLink,MessageSquare,RefreshCw,TriangleAlert,X} from 'lucide-react';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '../../src/components/ui/dialog';
import {CampoBusca} from '../../src/components/campo-busca';
import {Escolha} from './operacao-ui';
import {ErroOperacao,limparTextoOperacao,type CardQuadroOperacao,type ChaveEtapaQuadro,type ClienteOperacao,type QuadroPipelineOperacao,type SessaoOperacao} from './operacao-api';
import './QuadroPipeline.css';

type Propriedades={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void;abrirConversa?:(id:string)=>void};
type Rascunho={titulo:string;valor:string;notas:string};

/** Rótulos dos status do pedido, como aparecem no painel do site. */
export const STATUS_PEDIDO:Record<string,string>={'on-hold':'Em orçamento',processing:'Pago Online',completed:'Pago Manual / Confirmado','em-producao':'Impresso','pedido-pronto':'Pronto','retirado-entrega':'Retirado','pedido-entregue':'Entregue',negado:'Proposta negada',cancelled:'Cancelado',refunded:'Estornado',failed:'Chargeback',pending:'Novo pedido'};
const moeda=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
export const formatarValorQuadro=(v:string|null)=>v===null?'':moeda.format(Number(v));
/** Data sem horário (AAAA-MM-DD) fica no próprio dia, sem conversão de fuso. */
export const formatarDiaQuadro=(v:string|null)=>{if(!v)return '';const [a,m,d]=v.slice(0,10).split('-');return `${d}/${m}/${a}`;};
const diaLocal=(v:string|null)=>v?new Date(v).toLocaleDateString('pt-BR',{timeZone:'America/Sao_Paulo'}):'';
const cnpjFormatado=(v:string)=>v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/,'$1.$2.$3/$4-$5');
const telefoneFormatado=(v:string)=>v.replace(/^55(\d{2})(\d{4,5})(\d{4})$/,'($1) $2-$3');
/** Quantidade como no pedido: 2, 1,5. */
export const formatarQuantidadeQuadro=(q:number)=>q.toLocaleString('pt-BR',{maximumFractionDigits:3});
const diasNaEtapa=(desde:string,agora:number)=>Math.max(0,Math.floor((agora-Date.parse(desde))/86400000));
const ATUALIZAR_A_CADA_MS=60000,ITENS_NO_CARD=3;

/** Dia de hoje em São Paulo, AAAA-MM-DD. */
const DIA_SAO_PAULO=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'});
export type AlertaEntregaQuadro={nivel:'atencao'|'perto'|'amanha'|'hoje'|'passou';dias:number;texto:string};
/**
 * Só orçamentos: quanto mais perto da entrega, mais forte o alerta, para a equipe não
 * esquecer o follow-up. Até 7 dias, amarelo; até 3, laranja; amanhã, vermelho; hoje,
 * faixa vermelha. Conta o dia de São Paulo. Pago, Impresso e os outros não têm alerta.
 */
export function alertaEntregaQuadro(card:Pick<CardQuadroOperacao,'chave'|'entregaEm'>,agora:number):AlertaEntregaQuadro|null{
 if(card.chave!=='orcamento'||!card.entregaEm||!/^\d{4}-\d\d-\d\d/.test(card.entregaEm))return null;
 const dias=Math.round((Date.parse(card.entregaEm.slice(0,10)+'T00:00:00Z')-Date.parse(DIA_SAO_PAULO.format(agora)+'T00:00:00Z'))/86400000);
 if(!Number.isFinite(dias)||dias>7)return null;
 // Orçamento vencido vai sozinho para Perdido; fica aqui se a equipe o trouxe de volta.
 if(dias<0)return {nivel:'passou',dias,texto:'Entrega passou'};
 if(dias===0)return {nivel:'hoje',dias,texto:'Entrega hoje'};
 if(dias===1)return {nivel:'amanha',dias,texto:'Entrega amanhã'};
 return {nivel:dias<=3?'perto':'atencao',dias,texto:`Entrega em ${dias} dias`};
}
/** Em Orçamento, a entrega mais próxima fica no topo e o card sem data, no fim. As outras colunas seguem a ordem do servidor. */
export function ordenarCardsColuna(chave:ChaveEtapaQuadro,cards:CardQuadroOperacao[]){
 if(chave!=='orcamento')return cards;
 const data=(c:CardQuadroOperacao)=>c.entregaEm?.slice(0,10)??'9999-99-99';
 return cards.map((c,i)=>({c,i})).sort((a,b)=>data(a.c)<data(b.c)?-1:data(a.c)>data(b.c)?1:a.i-b.i).map(v=>v.c);
}
/** Resumo no topo de Orçamento: só o que pede follow-up já (até 3 dias). */
export function resumoAlertasOrcamento(cards:CardQuadroOperacao[],agora:number){
 const n={passou:0,hoje:0,amanha:0,perto:0};
 for(const c of cards){const a=alertaEntregaQuadro(c,agora);if(a&&a.nivel!=='atencao')n[a.nivel]++;}
 return [n.passou?`${n.passou} já ${n.passou===1?'passou':'passaram'}`:'',n.hoje?`${n.hoje} hoje`:'',n.amanha?`${n.amanha} amanhã`:'',n.perto?`${n.perto} em até 3 dias`:''].filter(Boolean);
}

/** Soma em centavos para não acumular erro de ponto flutuante. */
export function totalColunaQuadro(cards:Pick<CardQuadroOperacao,'valor'>[]){return cards.reduce((s,c)=>s+(c.valor===null?0:Math.round(Number(c.valor)*100)),0)/100;}
export function filtrarCardsQuadro(cards:CardQuadroOperacao[],busca:string){
 const t=busca.trim().toLocaleLowerCase('pt-BR'),digitos=t.replace(/\D/g,'');if(!t)return cards;
 return cards.filter(c=>[c.titulo,c.cliente.nome,c.cliente.empresa??'',c.cliente.email??'',...c.itens.map(i=>i.nome)].some(v=>v.toLocaleLowerCase('pt-BR').includes(t))||!!digitos&&[c.pedido??'',c.cliente.telefone??'',c.cliente.cnpj??''].some(v=>v.includes(digitos)));
}

export default function QuadroPipeline({cliente,sessao,falhar,avisar,abrirConversa}:Propriedades){
 const [quadro,setQuadro]=useState<QuadroPipelineOperacao|null>(null),[ocupado,setOcupado]=useState(false),[busca,setBusca]=useState('');
 const [arrastando,setArrastando]=useState<string|null>(null),[alvo,setAlvo]=useState<string|null>(null),[perdidoAberto,setPerdidoAberto]=useState(false);
 const [abertoId,setAbertoId]=useState<string|null>(null),[rascunho,setRascunho]=useState<Rascunho|null>(null),[salvando,setSalvando]=useState(false),[agora,setAgora]=useState(()=>Date.now());
 const pode=(p:string)=>sessao.usuario.permissoes.some(v=>v===p);
 const podeEditar=pode('pipeline.editar'),podeAdicionar=pode('pipeline.adicionar'),criacaoFeita=useRef(false),movendo=useRef(new Set<string>());
 const carregar=useCallback(async(signal?:AbortSignal)=>{setOcupado(true);try{const q=await cliente.quadroPipeline(signal);setQuadro(q);setAgora(Date.parse(q.atualizadoEm)||Date.now());return q;}catch(e){if(!signal?.aborted)falhar(e);return null;}finally{setOcupado(false);}},[cliente,falhar]);
 const abrirCard=useCallback((c:CardQuadroOperacao)=>{setAbertoId(c.id);setRascunho({titulo:c.titulo,valor:c.valor??'',notas:c.notas});},[]);
 useEffect(()=>{const c=new AbortController();queueMicrotask(()=>{if(!c.signal.aborted)void carregar(c.signal);});const t=setInterval(()=>{if(document.visibilityState==='visible'&&!movendo.current.size)void carregar(c.signal);},ATUALIZAR_A_CADA_MS);return()=>{c.abort();clearInterval(t);};},[carregar]);
 // "Adicionar ao pipeline" na conversa chega aqui com ?conversaId=.
 useEffect(()=>{
  const conversaId=new URLSearchParams(location.search).get('conversaId');if(!conversaId||criacaoFeita.current)return;criacaoFeita.current=true;limparConversaDaUrl();
  if(!podeAdicionar)return;
  void (async()=>{try{const r=await cliente.criarCardPipeline({id:crypto.randomUUID(),conversaId,idempotencia:crypto.randomUUID()});avisar(r.existente?'Este cliente já tem um card aberto no pipeline.':'Card criado em Novo lead.');const card=(await carregar())?.cards.find(c=>c.id===r.id);if(card)abrirCard(card);}catch(e){falhar(e);}})();
 },[cliente,avisar,falhar,carregar,abrirCard,podeAdicionar]);
 const etapas=useMemo(()=>quadro?.etapas??[],[quadro]);
 const visiveis=useMemo(()=>filtrarCardsQuadro(quadro?.cards??[],busca),[quadro,busca]);
 const aberto=quadro?.cards.find(c=>c.id===abertoId)??null,alertaAberto=aberto?alertaEntregaQuadro(aberto,agora):null;

 async function mover(card:CardQuadroOperacao,etapaId:string){
  const etapa=etapas.find(e=>e.id===etapaId);if(!etapa||card.etapaId===etapaId||!podeEditar||movendo.current.has(card.id))return;
  movendo.current.add(card.id);const desde=new Date().toISOString();
  setQuadro(q=>q&&{...q,cards:q.cards.map(c=>c.id===card.id?{...c,etapaId,chave:etapa.chave,etapaDesde:desde}:c)});
  try{const r=await cliente.moverCardPipeline({id:card.id,etapaId,versao:card.versao,idempotencia:crypto.randomUUID()});setQuadro(q=>q&&{...q,cards:q.cards.map(c=>c.id===card.id?{...c,versao:r.versao}:c)});}
  catch(e){setQuadro(q=>q&&{...q,cards:q.cards.map(c=>c.id===card.id?card:c)});if(e instanceof ErroOperacao&&e.codigo==='CONFLITO'){avisar('Este card mudou enquanto você arrastava. O quadro foi atualizado.');await carregar();}else falhar(e);}
  finally{movendo.current.delete(card.id);}
 }
 function soltar(e:DragEvent<HTMLElement>,etapaId:string){e.preventDefault();setAlvo(null);const id=e.dataTransfer.getData('text/plain')||arrastando;setArrastando(null);const card=quadro?.cards.find(c=>c.id===id);if(card)void mover(card,etapaId);}
 async function salvar(){
  if(!aberto||!rascunho||!podeEditar)return;setSalvando(true);
  try{const r=await cliente.editarCardPipeline({id:aberto.id,titulo:rascunho.titulo.trim(),valor:aberto.pedido?aberto.valor:rascunho.valor.trim()||null,notas:rascunho.notas,versao:aberto.versao,idempotencia:crypto.randomUUID()});avisar('Card salvo.');setQuadro(q=>q&&{...q,cards:q.cards.map(c=>c.id===aberto.id?{...c,titulo:rascunho.titulo.trim(),notas:rascunho.notas,valor:aberto.pedido?c.valor:rascunho.valor.trim()?Number(rascunho.valor.trim().replace(',','.')).toFixed(2):null,versao:r.versao}:c)});fechar();}
  catch(e){if(e instanceof ErroOperacao&&e.codigo==='CONFLITO'){avisar('Este card mudou enquanto você editava. Abra de novo para ver a versão atual.');fechar();await carregar();}else falhar(e);}
  finally{setSalvando(false);}
 }
 function fechar(){setAbertoId(null);setRascunho(null);}
 const valorValido=!rascunho||!rascunho.valor.trim()||/^\d{1,13}(?:[.,]\d{1,2})?$/.test(rascunho.valor.trim());
 const alterado=!!aberto&&!!rascunho&&(rascunho.titulo!==aberto.titulo||rascunho.notas!==aberto.notas||!aberto.pedido&&rascunho.valor!==(aberto.valor??''));

 return <section className="panel quadro-pipeline" aria-label="Pipeline comercial">
  <div className="toolbar quadro-topo"><CampoBusca aria-label="Buscar no pipeline" placeholder="Buscar cliente, empresa, pedido, produto ou telefone…" value={busca} maxLength={80} onChange={setBusca} containerClassName="quadro-busca"/><span className="flex-spacer"/><button className="btn" disabled={ocupado} onClick={()=>void carregar()}><RefreshCw size={16}/>Atualizar</button></div>
  {podeEditar&&<p className="muted quadro-ajuda">Arraste um card para mudar de coluna. Quando o pedido mudar de status no site, o card segue o site.</p>}
  {quadro===null?<p role="status">Carregando o pipeline…</p>:!etapas.length?<p className="empty-state">O quadro ainda não foi preparado no servidor.</p>:<div className="quadro-colunas" role="list">
   {etapas.map(etapa=>{
    const cards=ordenarCardsColuna(etapa.chave,visiveis.filter(c=>c.etapaId===etapa.id)),recolhida=etapa.chave==='perdido'&&!perdidoAberto,total=totalColunaQuadro(cards);
    const alertas=etapa.chave==='orcamento'?resumoAlertasOrcamento(cards,agora):[];
    return <div role="listitem" key={etapa.id} className={'quadro-coluna'+(recolhida?' recolhida':'')+(alvo===etapa.id?' alvo':'')} data-chave={etapa.chave}
     onDragOver={podeEditar?e=>{e.preventDefault();e.dataTransfer.dropEffect='move';if(alvo!==etapa.id)setAlvo(etapa.id);}:undefined} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node|null))setAlvo(a=>a===etapa.id?null:a);}} onDrop={podeEditar?e=>soltar(e,etapa.id):undefined}>
     <header className="quadro-coluna-topo">
      {etapa.chave==='perdido'?<button className="quadro-recolher" aria-expanded={!recolhida} onClick={()=>setPerdidoAberto(v=>!v)} aria-label={recolhida?'Mostrar a coluna Perdido':'Recolher a coluna Perdido'}>{recolhida?<ChevronLeft size={16}/>:<ChevronRight size={16}/>}<h3>{etapa.titulo}</h3></button>:<h3>{etapa.titulo}</h3>}
      <span className="quadro-contagem" aria-label={cards.length===1?'1 card':`${cards.length} cards`}>{cards.length}</span>
      {!recolhida&&total>0&&<span className="quadro-total">{moeda.format(total)}</span>}
      {alertas.length>0&&<p className="quadro-coluna-alertas" aria-label={'Entregas próximas: '+alertas.join(', ')}><TriangleAlert size={13} aria-hidden/> {alertas.join(' · ')}</p>}
     </header>
     {!recolhida&&<ul className="quadro-cards">{cards.map(c=><li key={c.id}><CardQuadro card={c} agora={agora} arrastavel={podeEditar} arrastando={arrastando===c.id} aoArrastar={()=>setArrastando(c.id)} aoSoltar={()=>{setArrastando(null);setAlvo(null);}} abrir={()=>abrirCard(c)}/></li>)}{!cards.length&&<li className="quadro-vazio">{busca.trim()?'Nada encontrado':'Sem cards'}</li>}</ul>}
    </div>;
   })}
  </div>}
  {quadro?.mais&&<p className="muted">Mostrando os {quadro.cards.length} cards mais recentes.</p>}
  {aberto&&rascunho&&<Dialog open alterado={alterado} onOpenChange={v=>{if(!v)fechar();}}><DialogContent className="modal quadro-detalhe" showCloseButton={false}>
   <DialogHeader className="quadro-detalhe-topo"><DialogTitle>{aberto.titulo}</DialogTitle><DialogClose className="close-icon" aria-label="Fechar o card"><X size={20}/></DialogClose></DialogHeader>
   <DialogDescription>{etapas.find(e=>e.id===aberto.etapaId)?.titulo} desde {diaLocal(aberto.etapaDesde)}{aberto.pedido?` · Pedido ${aberto.pedido}${aberto.statusPedido?` (${STATUS_PEDIDO[aberto.statusPedido]??aberto.statusPedido} no site)`:''}`:' · Sem pedido no site'}</DialogDescription>
   <div className="quadro-detalhe-grade">
    <div className="operacao-form quadro-detalhe-edicao">
     <label htmlFor="quadro-coluna">Coluna<Escolha id="quadro-coluna" label="Coluna do card" disabled={!podeEditar||salvando} value={aberto.etapaId} options={etapas.map(e=>({valor:e.id,rotulo:e.titulo}))} onChange={id=>void mover(aberto,id)}/></label>
     <label>Título<input className="field" disabled={!podeEditar||salvando} maxLength={200} value={rascunho.titulo} onChange={e=>setRascunho(r=>r&&{...r,titulo:limparTextoOperacao(e.target.value,200)})}/></label>
     <label>Valor (R$)<input className="field" inputMode="decimal" disabled={!podeEditar||salvando||!!aberto.pedido} maxLength={16} value={aberto.pedido?formatarValorQuadro(aberto.valor):rascunho.valor} aria-invalid={!valorValido} onChange={e=>setRascunho(r=>r&&{...r,valor:e.target.value.replace(/[^\d.,]/g,'').slice(0,16)})}/>{aberto.pedido?<small className="muted">Vem do pedido {aberto.pedido} no site.</small>:!valorValido&&<small className="quadro-erro">Use só números, com até 2 casas: 1250,00</small>}</label>
     <label>Próxima atividade<textarea className="field" disabled={!podeEditar||salvando} maxLength={8000} rows={3} value={rascunho.notas} onChange={e=>setRascunho(r=>r&&{...r,notas:limparTextoOperacao(e.target.value,8000)})}/></label>
    </div>
    <dl className="quadro-detalhe-dados">
     {aberto.pedido&&<><dt>Pedido</dt><dd>nº {aberto.pedido}{aberto.statusPedido?` · ${STATUS_PEDIDO[aberto.statusPedido]??aberto.statusPedido}`:''}</dd></>}
     <dt>Cliente</dt><dd>{aberto.cliente.nome||'Sem nome'}</dd>
     {aberto.cliente.empresa&&<><dt>Empresa</dt><dd>{aberto.cliente.empresa}</dd></>}
     {aberto.cliente.cnpj&&<><dt>CNPJ</dt><dd>{cnpjFormatado(aberto.cliente.cnpj)}</dd></>}
     <dt>Telefone</dt><dd>{aberto.cliente.telefone?telefoneFormatado(aberto.cliente.telefone):'Não informado'}</dd>
     <dt>E-mail</dt><dd>{aberto.cliente.email??'Não informado'}</dd>
     <dt>Origem</dt><dd>{aberto.origem??'Não informada'}</dd>
     <dt>Data do orçamento</dt><dd>{aberto.orcamentoEm?diaLocal(aberto.orcamentoEm):'Sem orçamento'}</dd>
     <dt>Data de entrega</dt><dd>{aberto.entregaEm?formatarDiaQuadro(aberto.entregaEm):'Não agendada'}{alertaAberto&&<span className={'quadro-alerta '+(alertaAberto.nivel==='hoje'||alertaAberto.nivel==='passou'?'amanha':alertaAberto.nivel)}>{alertaAberto.texto}</span>}</dd>
     {aberto.perdidoPorPrazo&&<><dt>Perdido</dt><dd>Automático: a entrega passou com o pedido ainda em orçamento. Se a data mudar no site para hoje ou depois, o card volta para Orçamento.</dd></>}
    </dl>
   </div>
   {aberto.itens.length>0&&<section className="quadro-detalhe-itens" aria-label="Produtos do pedido">
    <h3>Produtos</h3>
    <ul>{aberto.itens.map((i,n)=><li key={n}><span className="quadro-item-qtd">{formatarQuantidadeQuadro(i.quantidade)}×</span><span><span className="quadro-item-nome">{i.nome}</span>{i.opcoes.length>0&&<span className="quadro-item-opcoes">{i.opcoes.map(o=>`${o.nome}: ${o.valor}`).join(' · ')}</span>}</span></li>)}</ul>
   </section>}
   <div className="toolbar quadro-detalhe-acoes">
    {aberto.conversaId&&abrirConversa?<button className="btn" onClick={()=>{const id=aberto.conversaId!;fechar();abrirConversa(id);}}><MessageSquare size={16}/>Abrir conversa</button>:<span className="chip">Sem conversa no WhatsApp</span>}
    {aberto.pedidoUrl&&<a className="btn" href={aberto.pedidoUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={16}/>Pedido {aberto.pedido} no site</a>}
    <span className="flex-spacer"/>
    {podeEditar&&<button className="btn primary" disabled={salvando||!alterado||!rascunho.titulo.trim()||!valorValido||aberto.ficticia===false&&!sessao.escritasReais} onClick={()=>void salvar()}>Salvar</button>}
   </div>
  </DialogContent></Dialog>}
 </section>;
}

function CardQuadro({card,agora,arrastavel,arrastando,aoArrastar,aoSoltar,abrir}:{card:CardQuadroOperacao;agora:number;arrastavel:boolean;arrastando:boolean;aoArrastar:()=>void;aoSoltar:()=>void;abrir:()=>void}){
 const dias=diasNaEtapa(card.etapaDesde,agora),parado=(['orcamento','novo_lead'] as ChaveEtapaQuadro[]).includes(card.chave)&&dias>=3;
 const alerta=alertaEntregaQuadro(card,agora),faixa=alerta?.nivel==='hoje'||alerta?.nivel==='passou';
 return <button type="button" className={'quadro-card'+(arrastando?' arrastando':'')+(alerta?' alerta-'+alerta.nivel:'')} draggable={arrastavel} onDragStart={e=>{e.dataTransfer.setData('text/plain',card.id);e.dataTransfer.effectAllowed='move';aoArrastar();}} onDragEnd={aoSoltar} onClick={abrir} aria-label={`${card.titulo}.${alerta?` ${alerta.texto}.`:''} Abrir card`}>
  {faixa&&<span className="quadro-alerta-faixa"><AlarmClock size={14} aria-hidden/>{alerta.texto}</span>}
  {card.pedido&&<span className="quadro-card-numero">Pedido nº {card.pedido}</span>}
  <span className="quadro-card-titulo">{card.titulo}</span>
  {card.valor!==null&&<span className="quadro-card-valor">{formatarValorQuadro(card.valor)}</span>}
  {card.itens.length>0&&<span className="quadro-card-itens">{card.itens.slice(0,ITENS_NO_CARD).map((i,n)=><span key={n}>{formatarQuantidadeQuadro(i.quantidade)}× {i.nome}</span>)}{card.itens.length>ITENS_NO_CARD&&<span className="quadro-card-mais">+{card.itens.length-ITENS_NO_CARD} {card.itens.length-ITENS_NO_CARD===1?'item':'itens'}</span>}</span>}
  <span className="quadro-card-linhas">
   {card.orcamentoEm&&<span>Orçamento {diaLocal(card.orcamentoEm)}</span>}
   {card.entregaEm&&<span>Entrega {formatarDiaQuadro(card.entregaEm)}</span>}
  </span>
  {alerta&&!faixa&&<span className={'quadro-alerta '+alerta.nivel}>{alerta.nivel!=='atencao'&&<TriangleAlert size={12} aria-hidden/>}{alerta.texto}</span>}
  <span className="quadro-card-rodape">
   {card.origem&&<span className="chip">{card.origem}</span>}
   {!card.conversaId&&<span className="chip quadro-sem-conversa">Sem conversa</span>}
   {card.perdidoPorPrazo&&<span className="chip quadro-vencido" title="Foi para Perdido sozinho: a data de entrega passou com o pedido ainda em orçamento">Entrega vencida</span>}
   <span className={'quadro-card-dias'+(parado?' parado':'')} title="Dias nesta coluna">{dias===0?'Hoje':dias===1?'1 dia':`${dias} dias`}</span>
  </span>
 </button>;
}

function limparConversaDaUrl(){const q=new URLSearchParams(location.search);q.delete('conversaId');history.replaceState(null,'',location.pathname+(q.size?'?'+q:''));}
