import {useEffect,useState} from 'react';
import {Ban,Banknote,Bot,Check,CheckCheck,CircleX,Inbox,MessageSquare,Reply,Send,ShoppingBag,TriangleAlert,Users} from 'lucide-react';
import {CampoBusca} from '../../src/components/campo-busca';
import {COMO_SAIU,falhaDisparo,porcentagemDisparo,type CampanhaDisparo,type ConsultaFeedDisparos,type EnvioDisparo,type FeedDisparos,type SituacaoEnvioDisparo} from '../../src/lib/atendimento/operacao-disparos';
import {Escolha} from './operacao-ui';
import {limparTextoOperacao,type ClienteOperacao} from './operacao-api';
import {SituacaoEnvio,iniciais,qtd,quando,reais} from './disparos-ui';

type Propriedades={cliente:ClienteOperacao;campanhas:CampanhaDisparo[];falhar:(e:unknown)=>void;abrirConversa?:(id:string)=>void;revisao:number};
type Numero='enviados'|'entregues'|'lidos'|'responderam'|'pedidos'|'descadastros'|'falharam';
const INICIAL:ConsultaFeedDisparos={periodo:'hoje',campanhaId:'',filtro:'todos',situacao:'',busca:'',pagina:0};
/** Cada número do topo vira um filtro da lista. */
const FILTRO_DO_NUMERO:Record<Numero,Pick<ConsultaFeedDisparos,'filtro'|'situacao'>>={
 enviados:{filtro:'todos',situacao:'enviado'},entregues:{filtro:'todos',situacao:'entregue'},lidos:{filtro:'todos',situacao:'lido'},
 responderam:{filtro:'responderam',situacao:''},pedidos:{filtro:'pedidos',situacao:''},descadastros:{filtro:'descadastros',situacao:''},falharam:{filtro:'todos',situacao:'falhou'},
};
const SITUACOES:{valor:SituacaoEnvioDisparo|'';rotulo:string}[]=[{valor:'',rotulo:'Todos'},{valor:'enviado',rotulo:'Enviado'},{valor:'entregue',rotulo:'Entregue'},{valor:'lido',rotulo:'Lido'},{valor:'falhou',rotulo:'Falhou'}];
const PERIODOS:{valor:ConsultaFeedDisparos['periodo'];rotulo:string}[]=[{valor:'hoje',rotulo:'Hoje'},{valor:'7d',rotulo:'7 dias'},{valor:'30d',rotulo:'30 dias'}];

export default function DisparosFeed({cliente,campanhas,falhar,abrirConversa,revisao}:Propriedades){
 const [consulta,setConsulta]=useState(INICIAL),[busca,setBusca]=useState(''),[feed,setFeed]=useState<FeedDisparos|null>(null),[carregando,setCarregando]=useState(false),[aberto,setAberto]=useState<string|null>(null);
 // A busca espera a pessoa parar de digitar.
 useEffect(()=>{const t=setTimeout(()=>setConsulta(c=>c.busca===busca?c:{...c,busca,pagina:0}),300);return()=>clearTimeout(t);},[busca]);
 useEffect(()=>{const c=new AbortController();queueMicrotask(async()=>{if(c.signal.aborted)return;setCarregando(true);try{const f=await cliente.feedDisparos(consulta,c.signal);if(!c.signal.aborted)setFeed(f);}catch(e){if(!c.signal.aborted)falhar(e);}finally{if(!c.signal.aborted)setCarregando(false);}});return()=>c.abort();},[cliente,consulta,falhar,revisao]);
 const mudar=(m:Partial<ConsultaFeedDisparos>)=>setConsulta(c=>({...c,...m,pagina:m.pagina??0}));
 const ativo=(n:Numero)=>consulta.filtro===FILTRO_DO_NUMERO[n].filtro&&consulta.situacao===FILTRO_DO_NUMERO[n].situacao;
 const alternar=(n:Numero)=>mudar(ativo(n)?{filtro:'todos',situacao:''}:FILTRO_DO_NUMERO[n]);
 const n=feed?.numeros;
 const cartoes:{id:Numero;Icone:typeof Send;titulo:string;valor:string;sub:string}[]=n?[
  {id:'enviados',Icone:Send,titulo:'Enviados',valor:qtd(n.enviados),sub:consulta.periodo==='hoje'?'hoje':'no período'},
  {id:'entregues',Icone:CheckCheck,titulo:'Entregues',valor:qtd(n.entregues),sub:`${porcentagemDisparo(n.entregues,n.enviados)}% dos enviados`},
  {id:'lidos',Icone:CheckCheck,titulo:'Lidos',valor:qtd(n.lidos),sub:`${porcentagemDisparo(n.lidos,n.entregues)}% dos entregues`},
  {id:'responderam',Icone:MessageSquare,titulo:'Responderam',valor:qtd(n.responderam),sub:`${porcentagemDisparo(n.responderam,n.entregues)}% dos entregues`},
  {id:'pedidos',Icone:Banknote,titulo:'Pedidos depois',valor:reais(n.receita),sub:`${qtd(n.pedidos)} ${n.pedidos===1?'pedido':'pedidos'}`},
  {id:'descadastros',Icone:Ban,titulo:'Descadastros',valor:qtd(n.descadastros),sub:`${porcentagemDisparo(n.descadastros,n.entregues)}% dos entregues`},
  {id:'falharam',Icone:CircleX,titulo:'Falharam',valor:qtd(n.falharam),sub:'ver motivos'},
 ]:[];
 return <>
  <div className="disparos-periodo"><span className="muted">Números de</span><div className="disparos-segmento" role="group" aria-label="Período">{PERIODOS.map(p=><button key={p.valor} type="button" aria-pressed={consulta.periodo===p.valor} onClick={()=>mudar({periodo:p.valor})}>{p.rotulo}</button>)}</div><span className="flex-spacer"/><span className="muted" style={{fontSize:12}}>Clique num número para filtrar a lista</span></div>
  <div className="disparos-kpis">{cartoes.map(({id,Icone,titulo,valor,sub})=><button key={id} type="button" className={'disparos-kpi'+(id==='pedidos'?' receita':'')} aria-pressed={ativo(id)} onClick={()=>alternar(id)}><small><Icone size={13} aria-hidden="true"/>{titulo}</small><strong>{valor}</strong><span>{sub}</span></button>)}</div>
  <section className="panel disparos-filtros" aria-label="Filtros do feed">
   <CampoBusca containerClassName="disparos-busca" aria-label="Buscar por cliente, telefone ou resposta" placeholder="Buscar por cliente, telefone ou resposta…" maxLength={120} value={busca} onChange={v=>setBusca(limparTextoOperacao(v,120))}/>
   <Escolha label="Campanha" value={consulta.campanhaId||'todas'} options={[{valor:'todas',rotulo:'Todas as campanhas'},...campanhas.filter(c=>c.numeros.enviados>0).map(c=>({valor:c.id,rotulo:c.nome}))]} onChange={v=>mudar({campanhaId:v==='todas'?'':v})}/>
   {(['responderam','descadastros','pedidos'] as const).map(f=><button key={f} type="button" className="disparos-chip" aria-pressed={consulta.filtro===f} onClick={()=>mudar({filtro:consulta.filtro===f?'todos':f})}>{f==='responderam'?'Só respondidos':f==='descadastros'?'Só descadastros':'Com pedido'}</button>)}
   <div className="disparos-segmento" role="group" aria-label="Situação da mensagem">{SITUACOES.map(s=><button key={s.valor||'todos'} type="button" aria-pressed={consulta.situacao===s.valor} onClick={()=>mudar({situacao:s.valor})}>{s.rotulo}</button>)}</div>
  </section>
  <section className="panel" aria-label="Mensagens enviadas" aria-busy={carregando}>
   {!feed?<p role="status">Carregando mensagens…</p>:!feed.registros.length?<div className="disparos-vazio"><Inbox size={34} aria-hidden="true"/><strong>Nenhum disparo</strong>Ajuste os filtros ou aguarde a primeira campanha disparar.</div>:
   <ul className="disparos-lista">{feed.registros.map(e=><ItemFeed key={e.id} envio={e} aberto={aberto===e.id} alternar={()=>setAberto(a=>a===e.id?null:e.id)} abrirConversa={abrirConversa}/>)}</ul>}
   {feed&&(feed.pagina>0||feed.mais)&&<div className="disparos-paginacao"><button className="btn" type="button" disabled={!feed.pagina||carregando} onClick={()=>mudar({pagina:feed.pagina-1})}>Anteriores</button><button className="btn" type="button" disabled={!feed.mais||carregando} onClick={()=>mudar({pagina:feed.pagina+1})}>Próximas</button></div>}
  </section>
 </>;
}

const ORDEM:Record<SituacaoEnvioDisparo,number>={na_fila:-1,enviado:0,entregue:1,lido:2,falhou:-1};
function ItemFeed({envio:e,aberto,alternar,abrirConversa}:{envio:EnvioDisparo;aberto:boolean;alternar:()=>void;abrirConversa?:(id:string)=>void}){
 const selos=[];
 if(e.descadastro)selos.push(<span key="saiu" className="disparos-selo disparos-tinta-perigo"><Ban size={12} aria-hidden="true"/>Saiu da lista · {COMO_SAIU[e.descadastro]}</span>);
 else if(e.resposta&&e.respondidoPor)selos.push(e.respondidoPor==='donatella'?<span key="quem" className="disparos-selo disparos-tinta-roxo"><Bot size={12} aria-hidden="true"/>{e.reacao?'Reação, sem resposta':'Donatella respondeu'}</span>:<span key="quem" className="disparos-selo disparos-tinta-aviso"><Users size={12} aria-hidden="true"/>Passou para o {e.respondidoPor==='comercial'?'Comercial':'Suporte'}{e.chamado?' · chamado aberto':''}</span>);
 if(e.pedido)selos.push(<span key="pedido" className="disparos-selo disparos-tinta-ok"><ShoppingBag size={12} aria-hidden="true"/>Pedido #{e.pedido.numero} · {reais(e.pedido.valor)}</span>);
 const passos:[SituacaoEnvioDisparo,typeof Send,string][]=[['enviado',Send,'Enviado'],['entregue',Check,'Entregue'],['lido',CheckCheck,'Lido']];
 return <li className="disparos-item">
  <button type="button" className="disparos-item-botao" aria-expanded={aberto} onClick={alternar}>
   <span className="avatar" aria-hidden="true">{iniciais(e.nome)}</span>
   <span>
    <span className="disparos-linha"><span className="disparos-nome">{e.nome}</span><span className="disparos-tel">{e.telefone}</span><span className="disparos-etiqueta">{e.campanha.split(' · ')[0]}</span></span>
    {e.resposta&&<span className="disparos-resposta"><Reply size={14} aria-hidden="true"/><span className="disparos-bolha">{e.resposta}</span></span>}
    {e.falha&&<span className="disparos-falha"><TriangleAlert size={14} aria-hidden="true"/><span>{falhaDisparo(e.falha)}</span></span>}
    {selos.length>0&&<span className="disparos-selos">{selos}</span>}
   </span>
   <span className="disparos-direita"><SituacaoEnvio situacao={e.situacao}/><time dateTime={e.em}>{quando(e.em)}</time></span>
  </button>
  {aberto&&<div className="disparos-detalhe">
   <p style={{margin:0}}><strong>Campanha:</strong> {e.campanha}</p>
   {e.situacao!=='falhou'&&<div className="disparos-passos">{passos.map(([s,Icone,rotulo])=><span key={s} className={ORDEM[e.situacao]>=ORDEM[s]?'':'nao'}><Icone size={14} aria-hidden="true"/>{rotulo}</span>)}{e.resposta&&<span><Reply size={14} aria-hidden="true"/>Respondeu</span>}</div>}
   <div className="toolbar">{e.conversaId&&abrirConversa?<button type="button" className="btn" onClick={()=>abrirConversa(e.conversaId!)}><MessageSquare size={15} aria-hidden="true"/>Abrir conversa</button>:<span className="muted">A conversa aparece no Chat quando o cliente responde.</span>}</div>
  </div>}
 </li>;
}
