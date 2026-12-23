import {useRef,useState} from 'react';
import {CalendarClock,Clock,Eye,Pause,Pencil,Play,Plus,Square,TriangleAlert} from 'lucide-react';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '../../src/components/ui/dialog';
import {porcentagemDisparo,type AcaoCampanhaDisparo} from '../../src/lib/atendimento/operacao-disparos';
import {MOTIVOS_EXCLUSAO_EMAIL,comNomeEmail,falhaEmail,motivoPausaEmail,type CampanhaEmail,type PainelEmail} from '../../src/lib/atendimento/operacao-disparos-email';
import {ErroOperacao,mensagemErroOperacao,type ClienteOperacao} from './operacao-api';
import DisparosEmailPrevia from './DisparosEmailPrevia';
import {SituacaoCampanha,qtd,quando,reais} from './disparos-ui';

type Propriedades={cliente:ClienteOperacao;painel:PainelEmail;selecionada:string|null;selecionar:(id:string)=>void;pode:boolean;falhar:(e:unknown)=>void;avisar:(s:string)=>void;atualizar:()=>void;nova:()=>void;editar:(c:CampanhaEmail)=>void};
const assunto=(c:CampanhaEmail)=>comNomeEmail(c.conteudo.assunto,'Marina')||'Sem assunto';

export default function DisparosEmailCampanhas({cliente,painel,selecionada,selecionar,pode,falhar,avisar,atualizar,nova,editar}:Propriedades){
 const {campanhas}=painel,c=campanhas.find(x=>x.id===selecionada)??campanhas[0];
 const [ocupado,setOcupado]=useState(false),[erro,setErro]=useState(''),[cancelando,setCancelando]=useState<CampanhaEmail|null>(null),[vendo,setVendo]=useState(false),chaves=useRef(new Map<string,string>());
 async function agir(alvo:CampanhaEmail,acao:AcaoCampanhaDisparo){
  const k=alvo.id+acao+alvo.versao,idempotencia=chaves.current.get(k)??crypto.randomUUID();chaves.current.set(k,idempotencia);setOcupado(true);setErro('');
  try{await cliente.agirCampanhaEmail({id:alvo.id,acao,versao:alvo.versao,idempotencia});avisar(acao==='pausar'?'Campanha pausada.':acao==='retomar'?'Campanha retomada.':'Campanha cancelada.');atualizar();}
  catch(e){if(e instanceof ErroOperacao&&e.codigo==='LOGIN')falhar(e);else setErro(mensagemErroOperacao(e));}finally{setOcupado(false);setCancelando(null);}
 }
 const n=c?.numeros,base=n?.publico||1,editavel=c&&['rascunho','agendada'].includes(c.situacao);
 const funil:[string,number][]=n?[['Público',n.publico],['Enviados',n.enviados],['Entregues',n.entregues],['Abriram',n.abertos],['Clicaram',n.clicaram]]:[];
 const largura=(v:number)=>Math.max(v?2:0,porcentagemDisparo(v,base))+'%';
 return <>
  <section className="panel"><div className="disparos-cabeca"><h2>Campanhas de e-mail</h2><span className="flex-spacer"/>{pode&&<button type="button" className="btn primary" onClick={nova}><Plus size={16} aria-hidden="true"/>Nova campanha</button>}</div>
   {!campanhas.length?<p className="disparos-vazio">Nenhuma campanha de e-mail ainda.</p>:<><div className="disparos-campanha cabeca" aria-hidden="true"><span>Campanha</span><span>Situação</span><span className="some">Abriram</span><span className="some disparos-direita-num">Pedidos depois</span></div>
    {campanhas.map(x=><button type="button" key={x.id} className="disparos-campanha" aria-current={x.id===c.id} onClick={()=>{setErro('');setVendo(false);selecionar(x.id);}}><span><strong>{x.nome}</strong><small>{assunto(x)} · {qtd(x.numeros.publico)} contatos{x.inicio?` · ${quando(x.inicio)}`:''}</small></span><span><SituacaoCampanha situacao={x.situacao}/></span><span className="some">{x.numeros.entregues?<><span className="disparos-barra" aria-hidden="true"><i style={{width:porcentagemDisparo(x.numeros.abertos,x.numeros.entregues)+'%'}}/></span><small>{porcentagemDisparo(x.numeros.abertos,x.numeros.entregues)}% dos entregues</small></>:<small>—</small>}</span><span className="some disparos-direita-num">{Number(x.numeros.receita)>0?<><span className="disparos-receita">{reais(x.numeros.receita)}</span><small>{qtd(x.numeros.pedidos)} pedidos</small></>:<small>—</small>}</span></button>)}</>}
  </section>
  {c&&n&&<div className="disparos-detalhes"><section className="panel" aria-label={'Campanha '+c.nome}>
   <div className="disparos-cabeca"><h3>{c.nome}</h3><SituacaoCampanha situacao={c.situacao}/><span className="flex-spacer"/><div className="toolbar">
    <button type="button" className="btn" aria-expanded={vendo} onClick={()=>setVendo(v=>!v)}><Eye size={15} aria-hidden="true"/>{vendo?'Fechar e-mail':'Ver e-mail'}</button>
    {pode&&editavel&&<button type="button" className="btn" disabled={ocupado} onClick={()=>editar(c)}><Pencil size={15} aria-hidden="true"/>{c.situacao==='rascunho'?'Continuar':'Editar'}</button>}
    {pode&&c.situacao==='enviando'&&<button type="button" className="btn" disabled={ocupado} onClick={()=>void agir(c,'pausar')}><Pause size={15} aria-hidden="true"/>Pausar</button>}
    {pode&&c.situacao==='pausada'&&<button type="button" className="btn" disabled={ocupado} onClick={()=>void agir(c,'retomar')}><Play size={15} aria-hidden="true"/>Retomar</button>}
    {pode&&!['concluida','cancelada'].includes(c.situacao)&&<button type="button" className="btn" disabled={ocupado} onClick={()=>setCancelando(c)}><Square size={15} aria-hidden="true"/>Cancelar</button>}
   </div></div>
   {erro&&<div className="aviso" role="alert">{erro}</div>}
   {c.situacao==='agendada'&&c.inicio&&<div className="disparos-faixa disparos-tinta-roxo"><CalendarClock size={16} aria-hidden="true"/><span>Começa em {quando(c.inicio)}{c.dias>1?` e se divide em ${c.dias} dias, cerca de ${qtd(Math.ceil(c.naFila/c.dias))} contatos por dia`:''}. Quem se descadastrar até lá não recebe.</span></div>}
   {c.situacao==='pausada'&&c.motivoPausa&&<div className="disparos-faixa disparos-tinta-aviso" role="status"><TriangleAlert size={16} aria-hidden="true"/><span>Pausou sozinha: {motivoPausaEmail(c.motivoPausa)} Faltam {qtd(c.naFila)} contatos.</span></div>}
   {c.situacao==='enviando'&&<div className="disparos-faixa disparos-tinta-roxo"><Clock size={16} aria-hidden="true"/><span>Enviando. Faltam {qtd(c.naFila)} contatos.</span></div>}
   {c.situacao==='rascunho'?<p className="muted">Rascunho com {qtd(c.naFila)} contatos guardados. Ainda não tem envio marcado.</p>:n.enviados>0&&<><div className="disparos-funil">{funil.map(([r,v])=><div key={r} className="disparos-funil-linha"><span>{r}</span><span className="disparos-funil-barra" aria-hidden="true"><i style={{width:largura(v)}}/></span><span>{qtd(v)} {r!=='Público'&&<span className="muted">{porcentagemDisparo(v,base)}%</span>}</span></div>)}<div className="disparos-funil-linha dinheiro"><span>Fizeram pedido</span><span className="disparos-funil-barra" aria-hidden="true"><i style={{width:largura(n.pedidos)}}/></span><span>{qtd(n.pedidos)} · <span className="disparos-receita">{reais(n.receita)}</span></span></div></div>
    <div className="disparos-mini"><div><b>{qtd(n.descadastros)}</b><span>saíram da lista</span></div><div><b>{qtd(n.denuncias)}</b><span>marcaram como spam</span></div><div><b>{qtd(n.falharam)}</b><span>não chegaram</span></div></div><p className="disparos-ajuda" style={{marginTop:10}}>A abertura é aproximada: alguns aplicativos abrem o e-mail sozinhos e outros escondem. Confie mais nos cliques e pedidos.</p></>}
  </section>
  {vendo?<DisparosEmailPrevia conteudo={c.conteudo} campanha={c.nome} remetente={painel.remetente}/>:<section className="panel"><h3 style={{margin:'0 0 8px'}}>Ficaram de fora</h3>{c.exclusoes.length?<table className="disparos-tabela"><tbody>{c.exclusoes.map(x=><tr key={x.motivo}><td>{MOTIVOS_EXCLUSAO_EMAIL[x.motivo]}</td><td className="num">{qtd(x.quantidade)}</td></tr>)}</tbody></table>:<p className="muted">Ninguém.</p>}<h3 style={{margin:'18px 0 8px'}}>Por que não chegaram</h3>{c.falhas.length?<table className="disparos-tabela"><tbody>{c.falhas.map(f=><tr key={f.codigo}><td>{falhaEmail(f.codigo)}</td><td className="num">{qtd(f.quantidade)}</td></tr>)}</tbody></table>:<p className="muted">Nenhuma falha.</p>}</section>}
  </div>}
  {cancelando&&<Dialog open onOpenChange={v=>{if(!v&&!ocupado)setCancelando(null);}}><DialogContent className="modal"><DialogHeader><DialogTitle>Cancelar a campanha?</DialogTitle></DialogHeader><DialogDescription>{cancelando.situacao==='rascunho'||cancelando.situacao==='agendada'?'Ninguém vai receber. Ela fica na lista como cancelada.':'Quem já recebeu não é afetado. Os outros contatos não recebem mais.'}</DialogDescription><div className="toolbar"><DialogClose className="btn" disabled={ocupado}>Voltar</DialogClose><button type="button" className="btn disparos-perigo" disabled={ocupado} onClick={()=>void agir(cancelando,'cancelar')}><Square size={15} aria-hidden="true"/>Cancelar campanha</button></div></DialogContent></Dialog>}
 </>;
}
