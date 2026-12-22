import {useCallback,useEffect,useState,type KeyboardEvent} from 'react';
import {Ban,Inbox,Mail,MessageCircle,Plus,Radio,ShieldCheck,SlidersHorizontal,TriangleAlert} from 'lucide-react';
import {COMO_SAIU,QUALIDADES_NUMERO,porcentagemDisparo,type CampanhaDisparo,type NumeroDisparo,type PainelDisparos} from '../../src/lib/atendimento/operacao-disparos';
import type {PainelEmail} from '../../src/lib/atendimento/operacao-disparos-email';
import {ErroOperacao,type ClienteOperacao,type SessaoOperacao} from './operacao-api';
import DisparosEmail from './DisparosEmail';
import DisparosFeed from './DisparosFeed';
import DisparosCampanhas from './DisparosCampanhas';
import DisparosNova from './DisparosNova';
import DisparosRegras from './DisparosRegras';
import {qtd,quando} from './disparos-ui';
import './Disparos.css';

type Propriedades={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void;abrirConversa?:(id:string)=>void};
type Aba='feed'|'campanhas'|'nova'|'descadastrados'|'regras';
const ABAS:{id:Aba;nome:string;Icone:typeof Inbox}[]=[{id:'feed',nome:'Feed',Icone:Inbox},{id:'campanhas',nome:'Campanhas',Icone:Radio},{id:'nova',nome:'Nova campanha',Icone:Plus},{id:'descadastrados',nome:'Descadastrados',Icone:Ban},{id:'regras',nome:'Regras',Icone:SlidersHorizontal}];

/** Faixa do número de envio: é o mesmo da Donatella, então a qualidade dele protege o atendimento. */
export function NumeroEnvio({numero}:{numero:NumeroDisparo}){
 const uso=numero.limiteDia?porcentagemDisparo(numero.usadosHoje,numero.limiteDia):0;
 return <div className="disparos-numero" aria-label="Número de envio">
  <span className={'disparos-numero-ponto '+numero.qualidade} aria-hidden="true"/>
  <span><strong>Número da {numero.nome}</strong> <span className="muted">{numero.telefone} · API oficial da Meta</span></span>
  <span className="flex-spacer"/>
  <span>Qualidade <strong>{QUALIDADES_NUMERO[numero.qualidade]}</strong></span>
  {numero.limiteDia!==null?<><span>Limite de hoje <strong>{qtd(numero.usadosHoje)} de {qtd(numero.limiteDia)}</strong> contatos</span><span className="disparos-barra" role="img" aria-label={`${uso}% do limite de hoje`}><i style={{width:Math.min(100,uso)+'%'}}/></span></>:<span className="muted">Sem limite informado pela Meta</span>}
 </div>;
}

export default function Disparos({cliente,sessao,falhar,avisar,abrirConversa}:Propriedades){
 const [painel,setPainel]=useState<PainelDisparos|null>(null),[indisponivel,setIndisponivel]=useState(false),[aba,setAba]=useState<Aba>('feed'),[campanhaAberta,setCampanhaAberta]=useState<string|null>(null),[revisao,setRevisao]=useState(0);
 // Campanha em edição, como estava ao abrir: a versão dela vai junto para o servidor recusar se mudou.
 const [editando,setEditando]=useState<CampanhaDisparo|null>(null);
 // Sem o canal E-mail no servidor (404), a central continua só com o WhatsApp.
 const [canal,setCanal]=useState<'whatsapp'|'email'>('whatsapp'),[email,setEmail]=useState<PainelEmail|null>(null);
 const irPara=(a:Aba)=>{setAba(a);setEditando(null);};
 const pode=sessao.usuario.permissoes.includes('configurar');
 const carregar=useCallback(async(signal?:AbortSignal)=>{
  try{const p=await cliente.painelDisparos(signal);if(!signal?.aborted){setPainel(p);setIndisponivel(false);}}
  catch(e){if(signal?.aborted)return;if(e instanceof ErroOperacao&&e.status===404)setIndisponivel(true);else falhar(e);}
 },[cliente,falhar]);
 useEffect(()=>{const c=new AbortController();queueMicrotask(()=>{if(!c.signal.aborted)void carregar(c.signal);});return()=>c.abort();},[carregar,revisao]);
 useEffect(()=>{const c=new AbortController();queueMicrotask(()=>{if(c.signal.aborted)return;cliente.painelEmail(c.signal).then(p=>{if(!c.signal.aborted)setEmail(p);},e=>{if(!c.signal.aborted)falhar(e);});});return()=>c.abort();},[cliente,falhar,revisao]);
 const atualizar=useCallback(()=>setRevisao(v=>v+1),[]);
 function teclado(e:KeyboardEvent<HTMLDivElement>){let n=ABAS.findIndex(a=>a.id===aba);if(e.key==='ArrowRight')n=(n+1)%ABAS.length;else if(e.key==='ArrowLeft')n=(n+ABAS.length-1)%ABAS.length;else if(e.key==='Home')n=0;else if(e.key==='End')n=ABAS.length-1;else return;e.preventDefault();irPara(ABAS[n].id);e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')[n]?.focus();}
 if(indisponivel)return <section className="panel empty-state"><h2>Central de Disparos</h2><p>Esta central ainda não está ligada no servidor. Nenhuma mensagem é enviada por aqui.</p></section>;
 if(!painel)return <section className="panel"><p role="status">Carregando a central…</p></section>;
 const canais=email&&<div className="disparos-segmento disparos-canais" role="group" aria-label="Canal"><button type="button" aria-pressed={canal==='whatsapp'} onClick={()=>setCanal('whatsapp')}><MessageCircle size={15} aria-hidden="true"/>WhatsApp</button><button type="button" aria-pressed={canal==='email'} onClick={()=>{setEditando(null);setCanal('email');}}><Mail size={15} aria-hidden="true"/>E-mail</button></div>;
 if(email&&canal==='email')return <div className="disparos">{canais}<DisparosEmail cliente={cliente} sessao={sessao} painel={email} falhar={falhar} avisar={avisar} atualizar={atualizar} revisao={revisao}/></div>;
 return <div className="disparos">
  {canais}
  <NumeroEnvio numero={painel.numero}/>
  {!sessao.escritasReais&&<div className="disparos-faixa disparos-tinta-aviso" role="status"><TriangleAlert size={17} aria-hidden="true"/><span>Envios reais desarmados: nada desta tela sai para clientes.</span></div>}
  {painel.numero.qualidade==='media'||painel.numero.qualidade==='baixa'?<div className="disparos-faixa disparos-tinta-perigo" role="alert"><ShieldCheck size={17} aria-hidden="true"/><span>A qualidade do número caiu para {QUALIDADES_NUMERO[painel.numero.qualidade]}. {painel.regras.pausarQualidade?'As campanhas ficam pausadas até ela voltar a Alta.':'Considere pausar as campanhas.'}</span></div>:null}
  <div className="disparos-abas" role="tablist" aria-label="Áreas da Central de Disparos" onKeyDown={teclado}>
   {ABAS.map(({id,nome,Icone})=><button key={id} id={'aba-disparos-'+id} role="tab" aria-selected={aba===id} aria-controls={'painel-disparos-'+id} tabIndex={aba===id?0:-1} className={'disparos-aba'+(aba===id?' ativa':'')} onClick={()=>irPara(id)}><Icone size={17} aria-hidden="true"/>{nome}{id==='campanhas'&&<span className="disparos-contador">{painel.campanhas.length}</span>}{id==='descadastrados'&&<span className="disparos-contador">{qtd(painel.descadastros.total)}</span>}</button>)}
  </div>
  <div role="tabpanel" id={'painel-disparos-'+aba} aria-labelledby={'aba-disparos-'+aba} className="disparos">
   {aba==='feed'&&<DisparosFeed cliente={cliente} campanhas={painel.campanhas} falhar={falhar} abrirConversa={abrirConversa} revisao={revisao}/>}
   {aba==='campanhas'&&(editando?<DisparosNova key={editando.id+':'+editando.versao} cliente={cliente} painel={painel} pode={pode} falhar={falhar} avisar={avisar} campanha={editando} sair={()=>setEditando(null)} criada={id=>{setEditando(null);setCampanhaAberta(id);atualizar();}}/>
    :<DisparosCampanhas cliente={cliente} painel={painel} campanhas={painel.campanhas} selecionada={campanhaAberta} selecionar={setCampanhaAberta} pode={pode} falhar={falhar} avisar={avisar} atualizar={atualizar} novaCampanha={()=>irPara('nova')} editar={c=>{setCampanhaAberta(c.id);setEditando(c);}}/>)}
   {aba==='nova'&&<DisparosNova cliente={cliente} painel={painel} pode={pode} falhar={falhar} avisar={avisar} criada={id=>{setCampanhaAberta(id);setAba('campanhas');atualizar();}}/>}
   {aba==='descadastrados'&&<Descadastrados painel={painel}/>}
   {aba==='regras'&&<DisparosRegras key={painel.versaoRegras} cliente={cliente} regras={painel.regras} versao={painel.versaoRegras} pode={pode} falhar={falhar} avisar={avisar} salvas={atualizar}/>}
  </div>
 </div>;
}

function Descadastrados({painel}:{painel:PainelDisparos}){
 const {total,registros}=painel.descadastros;
 return <section className="panel">
  <div className="disparos-cabeca"><h2>Descadastrados</h2><span className="disparos-etiqueta">{qtd(total)} contatos</span></div>
  <p className="muted">Quem pediu para não receber promoções sai de toda campanha, sempre. A Donatella e a equipe continuam atendendo normalmente quando a pessoa chama.</p>
  {registros.length?<table className="disparos-tabela"><thead><tr><th>Contato</th><th>Como saiu</th><th>Campanha</th><th>Quando</th></tr></thead><tbody>{registros.map(r=><tr key={r.id}><td><strong>{r.nome}</strong><br/><span className="muted">{r.telefone}</span></td><td>{COMO_SAIU[r.como]}<br/><span className="muted">{r.detalhe}</span></td><td>{r.campanha??'—'}</td><td>{quando(r.em)}</td></tr>)}</tbody></table>:<p className="disparos-vazio">Ninguém saiu da lista até agora.</p>}
  {total>registros.length&&<p className="muted">Mostrando os {registros.length} mais recentes.</p>}
 </section>;
}
