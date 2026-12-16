import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Copy,ExternalLink,Link,PackageSearch,RefreshCw} from 'lucide-react';
import {CampoBusca} from '../../src/components/campo-busca';
import {limparTextoOperacao,type ClienteOperacao} from './operacao-api';
import {criarClienteComercial,erroConsulta,type ProdutoComercial,type ProdutosComerciaisResposta,type StatusComercial} from './comercial-api';
import type {PrecoSiteComercial} from '../../src/lib/atendimento/comercial-tipos';
import {HistoricoCliente} from './HistoricoCliente';
import './ComercialConversa.css';

type Props={cliente:ClienteOperacao;conversaId:string;podeConsultarProdutos:boolean;podeConsultarPedidos:boolean;podeInserir:boolean;inserir:(texto:string)=>boolean|void|Promise<boolean|void>};
const data=(s:string|null)=>s?new Date(s).toLocaleString('pt-BR'):'Sem consulta registrada';
const podeOferecer=(p:ProdutoComercial)=>p.vinculo.estado==='confirmado'&&p.oferta?.compravel===true;
const moeda=(v:string,c:string)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:c,maximumFractionDigits:4}).format(Number(v));
export function precoSiteComercial(p:PrecoSiteComercial|null){if(!p)return '';const valor=moeda(p.valor,p.moeda);return p.tipo==='a_partir'?'a partir de '+valor:p.tipo==='faixa'?valor+' a '+moeda(p.ate!,p.moeda):valor;}
export function textoOfertaComercial(p:ProdutoComercial){
 if(!podeOferecer(p)||!p.oferta)return '';return [p.nome,p.motivo,p.oferta.preco?'Preço no site: '+precoSiteComercial(p.oferta.preco):'',p.oferta.tipo==='variavel'?'As opções são escolhidas na página do produto.':'',p.oferta.url].filter(Boolean).join('\n');
}

/** As únicas ações preparam texto ou copiam uma URL. Não há envio de mensagem. */
export default function ComercialConversa({cliente,conversaId,podeConsultarProdutos,podeConsultarPedidos,podeInserir,inserir}:Props){
 const api=useMemo(()=>criarClienteComercial(cliente),[cliente]);
 const [busca,setBusca]=useState({conversaId,texto:''}),[produtos,setProdutos]=useState<{conversaId:string;busca:string;valor:ProdutosComerciaisResposta|null;erro:string;carregando:boolean}|null>(null);
 const [acao,setAcao]=useState<{conversaId:string;produtoId:string|null;erro:string;aviso:string}|null>(null);
 const geracaoProdutos=useRef(0),geracaoAcao=useRef(0),acaoAtual=useRef<AbortController|null>(null);
 const buscaAtual=busca.conversaId===conversaId?busca.texto:'',consulta=buscaAtual.trim(),resultado=produtos?.conversaId===conversaId&&produtos.busca===consulta?produtos:null,acaoVisivel=acao?.conversaId===conversaId?acao:null;
 useEffect(()=>{const ticket=++geracaoProdutos.current,controle=new AbortController();if(!podeConsultarProdutos||consulta.length<2)return()=>controle.abort();
  const timer=setTimeout(()=>{setProdutos({conversaId,busca:consulta,valor:null,erro:'',carregando:true});void api.comercialProdutos(consulta,controle.signal).then(valor=>{if(!controle.signal.aborted&&ticket===geracaoProdutos.current)setProdutos({conversaId,busca:consulta,valor,erro:'',carregando:false});}).catch(e=>{if(!controle.signal.aborted&&ticket===geracaoProdutos.current)setProdutos({conversaId,busca:consulta,valor:null,erro:erroConsulta(e,'os produtos'),carregando:false});});},300);
  return()=>{clearTimeout(timer);controle.abort();};
 },[api,conversaId,podeConsultarProdutos,consulta]);
 useEffect(()=>()=>{geracaoAcao.current++;acaoAtual.current?.abort();},[conversaId,podeConsultarProdutos,podeInserir]);
 async function copiar(p:ProdutoComercial){if(!podeConsultarProdutos||!podeOferecer(p)||!p.oferta)return;const ticket=++geracaoAcao.current;try{await navigator.clipboard.writeText(p.oferta.url);if(ticket===geracaoAcao.current)setAcao({conversaId,produtoId:null,erro:'',aviso:'Link copiado.'});}catch{if(ticket===geracaoAcao.current)setAcao({conversaId,produtoId:null,erro:'Não foi possível copiar. Selecione o link para copiar manualmente.',aviso:''});}}
 async function preparar(p:ProdutoComercial){
  if(!podeInserir||!podeConsultarProdutos||!podeOferecer(p)||acaoVisivel?.produtoId)return;const controle=new AbortController(),ticket=++geracaoAcao.current;acaoAtual.current?.abort();acaoAtual.current=controle;setAcao({conversaId,produtoId:p.hubId,erro:'',aviso:''});
  try{const valor=await api.comercialProdutos(consulta,controle.signal);if(controle.signal.aborted||ticket!==geracaoAcao.current)return;setProdutos({conversaId,busca:consulta,valor,erro:'',carregando:false});const atual=valor.produtos.find(v=>v.hubId===p.hubId&&v.oferta?.produtoId===p.oferta?.produtoId&&v.oferta?.variacaoId===p.oferta?.variacaoId);if(!atual||!podeOferecer(atual))throw Error('OFERTA_ALTERADA');const texto=textoOfertaComercial(atual);if(!texto)throw Error('OFERTA_INDISPONIVEL');if(await inserir(texto)===false)throw Error('RASCUNHO_NAO_ALTERADO');if(!controle.signal.aborted&&ticket===geracaoAcao.current)setAcao({conversaId,produtoId:null,erro:'',aviso:'Produto inserido no rascunho. Revise a mensagem antes de enviar.'});}
  catch(e){if(!controle.signal.aborted&&ticket===geracaoAcao.current)setAcao({conversaId,produtoId:null,erro:e instanceof Error&&e.message==='RASCUNHO_NAO_ALTERADO'?'O texto não foi inserido. Confira o rascunho e o limite da mensagem.':e instanceof Error&&e.message==='OFERTA_ALTERADA'?'A oferta mudou. Confira as opções disponíveis antes de inserir.':erroConsulta(e,'a oferta do site'),aviso:''});}
 }
 return <div className="comercial-conversa">
  <section className="detail-section comercial-produtos" aria-label="Produtos do HUB e links do site"><h2><PackageSearch size={18} aria-hidden="true"/>Produtos e links do site</h2>{!podeConsultarProdutos?<p className="muted">Sua conta não tem permissão para consultar produtos neste atendimento.</p>:<>
   <CampoBusca aria-label="Buscar produtos do HUB" placeholder="Buscar produto ou ocasião…" value={buscaAtual} maxLength={200} onChange={v=>{setBusca({conversaId,texto:limparTextoOperacao(v,200)});geracaoAcao.current++;acaoAtual.current?.abort();setAcao(null);}}/>
   <p className="muted comercial-ajuda">Especificações do HUB. Links e condições de compra consultados no site.</p>
   {consulta.length<2?<p className="muted">Digite pelo menos 2 caracteres para buscar.</p>:!resultado||resultado.carregando?<p role="status">Buscando produtos…</p>:resultado.erro?<p className="comercial-erro" role="alert">{resultado.erro}</p>:resultado.valor&&<>
    {!resultado.valor.produtos.length&&<p role="status">Nenhum produto encontrado. Refine a busca.</p>}
    <div className="comercial-lista-produtos">{resultado.valor.produtos.slice(0,3).map(p=><article className="comercial-produto" key={p.hubId}>
     {podeOferecer(p)&&p.oferta?.imagemUrl&&<img src={p.oferta.imagemUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.hidden=true;}}/>}<h3>{p.nome}</h3>{p.motivo&&<p>{p.motivo}</p>}{p.especificacao&&<details><summary>Especificações no HUB</summary><p>{p.especificacao}</p><small>Fonte consultada em {data(p.fonteHub.consultadoEm)}.</small></details>}
     {podeOferecer(p)&&p.oferta?<><p className="comercial-preco">{p.oferta.preco?'Preço no site: '+precoSiteComercial(p.oferta.preco):'Preço a consultar na página do produto.'}</p>{p.oferta.tipo==='variavel'&&<p className="muted">Escolha as opções na página do produto.</p>}{p.oferta.disponibilidade&&<p className="muted">{p.oferta.disponibilidade}</p>}<small>Site consultado em <time dateTime={p.oferta.consultadoEm}>{data(p.oferta.consultadoEm)}</time>.</small><a className="comercial-link" href={p.oferta.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} aria-hidden="true"/>Ver produto no site</a><div className="comercial-acoes"><button type="button" className="btn" aria-label={'Copiar link de '+p.nome} disabled={!!acaoVisivel?.produtoId} onClick={()=>void copiar(p)}><Copy size={15} aria-hidden="true"/>Copiar link</button><button type="button" className="btn" aria-label={'Inserir '+p.nome+' no atendimento'} disabled={!podeInserir||!!acaoVisivel?.produtoId} onClick={()=>void preparar(p)}><Link size={15} aria-hidden="true"/>{acaoVisivel?.produtoId===p.hubId?'Conferindo oferta…':'Inserir no atendimento'}</button></div></>:<p className="muted comercial-vinculo">{p.vinculo.motivo||(p.vinculo.estado==='confirmado'?'Compra pelo site indisponível para esta opção.':'Ainda não foi possível associar este produto com segurança ao anúncio do site.')}</p>}
    </article>)}</div>
    {(resultado.valor.mais||resultado.valor.produtos.length>3)&&<p className="muted">Mostrando até 3 opções. Refine a busca para encontrar outras.</p>}{resultado.valor.avisos.map((v,i)=><p key={i} className="muted">{v}</p>)}
   </>}{acaoVisivel?.erro&&<p className="comercial-erro" role="alert">{acaoVisivel.erro}</p>}{acaoVisivel?.aviso&&<p role="status">{acaoVisivel.aviso}</p>}
  </>}</section>
  <HistoricoCliente key={conversaId} cliente={cliente} conversaId={conversaId} podeConsultar={podeConsultarPedidos}/>
 </div>;
}

export function StatusComercialOperacao({cliente,podeConsultar}:{cliente:ClienteOperacao;podeConsultar:boolean}){
 const api=useMemo(()=>criarClienteComercial(cliente),[cliente]),[estado,setEstado]=useState<StatusComercial|null>(null),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState(''),controle=useRef<AbortController|null>(null);
 const atualizar=useCallback(async()=>{if(!podeConsultar)return;controle.current?.abort();const c=new AbortController();controle.current=c;setOcupado(true);setEstado(null);setErro('');try{const r=await api.comercialStatus(c.signal);if(!c.signal.aborted)setEstado(r);}catch(e){if(!c.signal.aborted)setErro(erroConsulta(e,'a conexão WooCommerce'));}finally{if(!c.signal.aborted)setOcupado(false);}},[api,podeConsultar]);
 useEffect(()=>{let vivo=true;queueMicrotask(()=>{if(vivo)void atualizar();});return()=>{vivo=false;controle.current?.abort();};},[atualizar]);
 const rotulo=estado?{conectado:'Conectado',parcial:'Consulta sob demanda',indisponivel:'Indisponível',nao_configurado:'Não configurado'}[estado.estado]:'';
 return <section className="panel operacao-form comercial-status" aria-label="WooCommerce — consultas de pedidos e links"><div className="toolbar"><h2>WooCommerce — consultas de pedidos e links</h2><span className="flex-spacer"/><button type="button" className="btn icon" aria-label="Atualizar conexão WooCommerce" disabled={ocupado||!podeConsultar} onClick={()=>void atualizar()}><RefreshCw size={18} aria-hidden="true"/></button></div>{!podeConsultar?<p className="muted">Sua conta não tem permissão para consultar esta conexão.</p>:ocupado?<p role="status">Conferindo conexão…</p>:erro?<p className="comercial-erro" role="alert">{erro}</p>:estado&&<><span className="chip">{rotulo}</span><dl className="comercial-status-dados"><div><dt>Produtos com vínculo conferido</dt><dd>{estado.produtosVinculados}</dd></div><div><dt>Ainda sem vínculo conferido</dt><dd>{estado.vinculosPendentes}</dd></div><div><dt>Última consulta concluída</dt><dd>{data(estado.ultimoSucessoEm)}</dd></div><div><dt>Última tentativa</dt><dd>{data(estado.ultimaTentativaEm)}</dd></div></dl>{estado.detalhe&&<p>{estado.detalhe}</p>}</>}<p className="muted">Especificações no HUB. Links, condições do site e pedidos consultados no WooCommerce.</p></section>;
}
