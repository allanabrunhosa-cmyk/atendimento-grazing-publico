import {useRef,useState} from 'react';
import {CalendarClock,Clock,Pause,Pencil,Play,Plus,Send,Square,TriangleAlert} from 'lucide-react';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '../../src/components/ui/dialog';
import {MOTIVOS_EXCLUSAO,duracaoDisparo,falhaDisparo,motivoPausaDisparo,porcentagemDisparo,type AcaoCampanhaDisparo,type CampanhaDisparo,type PainelDisparos} from '../../src/lib/atendimento/operacao-disparos';
import {ErroOperacao,mensagemErroOperacao,type ClienteOperacao} from './operacao-api';
import DisparosEnviar from './DisparosEnviar';
import {CUSTO_REFERENCIA_MENSAGEM,SituacaoCampanha,qtd,quando,reais} from './disparos-ui';

type Propriedades={cliente:ClienteOperacao;painel:PainelDisparos;campanhas:CampanhaDisparo[];selecionada:string|null;selecionar:(id:string)=>void;pode:boolean;falhar:(e:unknown)=>void;avisar:(s:string)=>void;atualizar:()=>void;novaCampanha:()=>void;editar:(c:CampanhaDisparo)=>void};

export default function DisparosCampanhas({cliente,painel,campanhas,selecionada,selecionar,pode,falhar,avisar,atualizar,novaCampanha,editar}:Propriedades){
 const atual=campanhas.find(c=>c.id===selecionada)??campanhas.find(c=>c.situacao==='enviando')??campanhas[0];
 const [ocupado,setOcupado]=useState(false),[erro,setErro]=useState(''),[cancelando,setCancelando]=useState<CampanhaDisparo|null>(null),[enviando,setEnviando]=useState<string|null>(null);
 const paraEnviar=campanhas.find(c=>c.id===enviando&&c.situacao==='rascunho');
 const pedidos=useRef(new Map<string,string>());
 async function agir(c:CampanhaDisparo,acao:AcaoCampanhaDisparo){
  const chave=c.id+acao+c.versao;let idempotencia=pedidos.current.get(chave);if(!idempotencia){idempotencia=crypto.randomUUID();pedidos.current.set(chave,idempotencia);}
  setOcupado(true);setErro('');
  try{await cliente.agirCampanhaDisparo({id:c.id,acao,versao:c.versao,idempotencia});pedidos.current.delete(chave);avisar(acao==='pausar'?'Campanha pausada.':acao==='retomar'?'Campanha retomada.':'Campanha cancelada.');atualizar();}
  catch(e){if(e instanceof ErroOperacao&&e.codigo==='LOGIN')falhar(e);else setErro(e instanceof ErroOperacao&&e.codigo==='CONFLITO'?'A campanha mudou enquanto você olhava. A lista foi atualizada.':mensagemErroOperacao(e));if(e instanceof ErroOperacao&&e.codigo==='CONFLITO')atualizar();}
  finally{setOcupado(false);setCancelando(null);}
 }
 return <>
  <section className="panel">
   <div className="disparos-cabeca"><h2>Campanhas</h2><span className="flex-spacer"/>{pode&&<button type="button" className="btn primary" onClick={novaCampanha}><Plus size={16} aria-hidden="true"/>Nova campanha</button>}</div>
   {!campanhas.length?<p className="disparos-vazio">Nenhuma campanha ainda.</p>:<>
    <div className="disparos-campanha cabeca" aria-hidden="true"><span>Campanha</span><span>Situação</span><span className="some">Envio</span><span className="some disparos-direita-num">Pedidos depois</span></div>
    {campanhas.map(c=><button type="button" key={c.id} className="disparos-campanha" aria-current={c.id===atual?.id} onClick={()=>selecionar(c.id)}>
     <span><strong>{c.nome}</strong><small>{c.modeloNome?`Template ${c.modeloNome} · `:''}{c.lista?`${c.lista} · `:''}{c.numeros.publico?`${qtd(c.numeros.publico)} contatos`:'público ainda não definido'}{c.inicio?` · ${quando(c.inicio)}`:''}</small></span>
     <span><SituacaoCampanha situacao={c.situacao}/></span>
     <span className="some">{c.numeros.publico?<><span className="disparos-barra" aria-hidden="true"><i style={{width:porcentagemDisparo(c.numeros.enviados,c.numeros.publico)+'%'}}/></span><small>{qtd(c.numeros.enviados)} de {qtd(c.numeros.publico)} enviados</small></>:<small>—</small>}</span>
     <span className="some disparos-direita-num">{Number(c.numeros.receita)>0?<><span className="disparos-receita">{reais(c.numeros.receita)}</span><small>{qtd(c.numeros.pedidos)} pedidos</small></>:<small>—</small>}</span>
    </button>)}
   </>}
  </section>
  {atual&&<Detalhe campanha={atual} pode={pode} envio={painel.envio} ocupado={ocupado} erro={erro} agir={a=>a==='cancelar'?setCancelando(atual):void agir(atual,a)} enviar={()=>{setErro('');setEnviando(atual.id);}} editar={()=>{setErro('');editar(atual);}}/>}
  {paraEnviar&&<DisparosEnviar key={paraEnviar.id+paraEnviar.versao} cliente={cliente} painel={painel} campanha={paraEnviar} fechar={()=>setEnviando(null)} falhar={falhar} avisar={avisar} enviada={()=>{setEnviando(null);atualizar();}}/>}
  {cancelando&&<Dialog open onOpenChange={v=>{if(!v&&!ocupado)setCancelando(null);}}><DialogContent className="modal">
   <DialogHeader><DialogTitle>{cancelando.situacao==='agendada'||cancelando.situacao==='rascunho'?'Cancelar a campanha?':'Cancelar o que falta enviar?'}</DialogTitle></DialogHeader>
   <DialogDescription>{cancelando.situacao==='agendada'||cancelando.situacao==='rascunho'?'Ninguém vai receber. A campanha fica na lista como cancelada.':'Quem já recebeu não é afetado. Os outros contatos não recebem mais esta mensagem.'}</DialogDescription>
   <div className="toolbar"><DialogClose className="btn" disabled={ocupado}>Voltar</DialogClose><button type="button" className="btn disparos-perigo" disabled={ocupado} onClick={()=>void agir(cancelando,'cancelar')}><Square size={15} aria-hidden="true"/>Cancelar campanha</button></div>
  </DialogContent></Dialog>}
 </>;
}

function Detalhe({campanha:c,pode,envio,ocupado,erro,agir,enviar,editar}:{campanha:CampanhaDisparo;pode:boolean;envio:boolean;ocupado:boolean;erro:string;agir:(a:AcaoCampanhaDisparo)=>void;enviar:()=>void;editar:()=>void}){
 const n=c.numeros,base=n.publico||1,faltam=c.naFila;
 const linhas:[string,number][]=[['Público',n.publico],['Enviados',n.enviados],['Entregues',n.entregues],['Lidos',n.lidos],['Responderam',n.responderam]];
 const largura=(v:number)=>Math.max(v?2:0,porcentagemDisparo(v,base))+'%';
 const botaoEditar=<button type="button" className="btn" disabled={ocupado} onClick={editar}><Pencil size={15} aria-hidden="true"/>Editar</button>;
 const acoes=!pode?null:c.situacao==='enviando'?<><button type="button" className="btn" disabled={ocupado} onClick={()=>agir('pausar')}><Pause size={15} aria-hidden="true"/>Pausar</button><button type="button" className="btn" disabled={ocupado} onClick={()=>agir('cancelar')}><Square size={15} aria-hidden="true"/>Cancelar o que falta</button></>
  :c.situacao==='pausada'?<><button type="button" className="btn" disabled={ocupado||!envio} title={envio?undefined:'O envio está desligado no servidor.'} onClick={()=>agir('retomar')}><Play size={15} aria-hidden="true"/>Retomar</button><button type="button" className="btn" disabled={ocupado} onClick={()=>agir('cancelar')}><Square size={15} aria-hidden="true"/>Cancelar o que falta</button></>
  :c.situacao==='rascunho'?<>{envio&&<button type="button" className="btn primary" disabled={ocupado} onClick={enviar}><Send size={15} aria-hidden="true"/>Enviar…</button>}{botaoEditar}<button type="button" className="btn" disabled={ocupado} onClick={()=>agir('cancelar')}><Square size={15} aria-hidden="true"/>Cancelar</button></>
  :c.situacao==='agendada'?<>{botaoEditar}<button type="button" className="btn" disabled={ocupado} onClick={()=>agir('cancelar')}><Square size={15} aria-hidden="true"/>Cancelar</button></>:null;
 return <div className="disparos-detalhes">
  <section className="panel" aria-label={'Campanha '+c.nome}>
   <div className="disparos-cabeca"><h3>{c.nome}</h3><SituacaoCampanha situacao={c.situacao}/><span className="flex-spacer"/><div className="toolbar">{acoes}</div></div>
   {erro&&<div className="aviso" role="alert">{erro}</div>}
   {c.situacao==='enviando'&&<div className="disparos-faixa disparos-tinta-roxo" style={{marginBottom:12}}><Clock size={16} aria-hidden="true"/><span>Enviando {c.ritmo} por minuto. Faltam {qtd(faltam)} contatos, cerca de {duracaoDisparo(faltam,c.ritmo)}. Fora do horário permitido, pausa e continua no próximo dia.</span></div>}
   {c.situacao==='agendada'&&c.inicio&&<div className="disparos-faixa disparos-tinta-roxo" style={{marginBottom:12}}><CalendarClock size={16} aria-hidden="true"/><span>Começa em {quando(c.inicio)}. O público é recalculado na hora: quem sair da lista ou fizer pedido até lá não recebe. Até começar, dá para editar data, hora, template, ritmo e lista.</span></div>}
   {c.situacao==='pausada'&&c.motivoPausa&&<div className="disparos-faixa disparos-tinta-aviso" role="status" style={{marginBottom:12}}><TriangleAlert size={16} aria-hidden="true"/><span>Pausou sozinha: {motivoPausaDisparo(c.motivoPausa)} Faltam {qtd(faltam)} contatos.</span></div>}
   {c.situacao==='rascunho'?<p className="muted">Rascunho: ainda não tem envio marcado. {qtd(c.naFila)} contatos guardados.{!envio&&' O envio ainda não está ligado no servidor.'}</p>:<div className="disparos-funil">
    {linhas.map(([rotulo,v])=><div key={rotulo} className="disparos-funil-linha"><span>{rotulo}</span><span className="disparos-funil-barra" aria-hidden="true"><i style={{width:largura(v)}}/></span><span>{qtd(v)} {rotulo!=='Público'&&<span className="muted">{porcentagemDisparo(v,base)}%</span>}</span></div>)}
    <div className="disparos-funil-linha dinheiro"><span>Fizeram pedido</span><span className="disparos-funil-barra" aria-hidden="true"><i style={{width:largura(n.pedidos)}}/></span><span>{qtd(n.pedidos)} · <span className="disparos-receita">{reais(n.receita)}</span></span></div>
   </div>}
   <div className="disparos-mini"><div><b>{qtd(n.descadastros)}</b><span>saíram da lista</span></div><div><b>{qtd(n.falharam)}</b><span>falharam</span></div><div><b>{n.enviados?reais((n.entregues*CUSTO_REFERENCIA_MENSAGEM).toFixed(2)):'—'}</b><span>custo estimado na Meta</span></div></div>
   <p className="muted" style={{fontSize:12,marginBottom:0}}>Respostas: {c.quemResponde==='donatella'?'a Donatella responde e chama a equipe quando precisa':'vão direto para o Comercial'}. Criada por {c.criadaPor}.</p>
  </section>
  <section className="panel">
   <h3 style={{margin:'0 0 8px'}}>Ficaram de fora</h3>
   {c.exclusoes.length?<table className="disparos-tabela"><tbody>{c.exclusoes.map(x=><tr key={x.motivo}><td>{MOTIVOS_EXCLUSAO[x.motivo]}</td><td className="num">{qtd(x.quantidade)}</td></tr>)}</tbody></table>:<p className="muted">Ninguém.</p>}
   <h3 style={{margin:'18px 0 8px'}}>Por que falharam</h3>
   {c.falhas.length?<table className="disparos-tabela"><tbody>{c.falhas.map(f=><tr key={f.codigo}><td>{falhaDisparo(f.codigo)}</td><td className="num">{qtd(f.quantidade)}</td></tr>)}</tbody></table>:<p className="muted">Nenhuma falha.</p>}
  </section>
 </div>;
}
