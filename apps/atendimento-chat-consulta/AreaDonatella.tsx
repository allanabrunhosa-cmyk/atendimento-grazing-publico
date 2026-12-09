import {useCallback,useEffect,useRef,useState,type KeyboardEvent} from 'react';
import {ArrowRight,BookOpen,CircleCheck,FlaskConical,Lock,MessageCircleQuestion,RefreshCw,SlidersHorizontal,Sparkles,TriangleAlert,LayoutDashboard} from 'lucide-react';
import type {CandidatoConhecimento} from '../../src/lib/atendimento/duvidas-aprendizagem';
import {NOME_ESFORCO,perfilModeloIA} from '../../src/lib/atendimento/ia-modelos';
import type {CasoDuvidaPainel,ChamadosOperacao,ClienteOperacao,DuvidasConsultorOperacao,EntregaOperacao,EstadoAgenteOperacao,FaixaChamadosOperacao,SessaoOperacao,SkillsOperacao} from './operacao-api';
import PainelAgenteDonatella from './AgenteDonatella';
import {StatusComercialOperacao} from './ComercialConversa';
import {nomeModelo} from './SeletorModeloAgente';
import SkillsArea from './SkillsArea';
import ConhecimentoArea from './ConhecimentoArea';
import DuvidasArea from './DuvidasArea';
import {ABAS_DONATELLA,esperaResposta,propostaDaEquipe,numerosDuvidas7d,rotuloMotivo,situacaoConhecimento,versaoAtual,type AbaDonatella} from './area-donatella-dados';
import './AreaDonatella.css';

type Props={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void;alteracoes?:(id:string,ativo:boolean)=>void;aba:AbaDonatella;mudarAba:(a:AbaDonatella)=>void;detalhe:string|null;abrirDetalhe:(d:string|null)=>void;abrirConversa?:(conversaId:string)=>void};
/** `lidoEm` é o instante da última leitura: vigência e contagens usam esse relógio. */
export type ResumoDonatella={lidoEm:number;agente:EstadoAgenteOperacao|null;skills:SkillsOperacao|null;conhecimento:CandidatoConhecimento[]|null;duvidas:DuvidasConsultorOperacao|null;chamados:ChamadosOperacao|null;entrega:EntregaOperacao|null;casos:CasoDuvidaPainel[]|null;faixa:FaixaChamadosOperacao|null};
const VAZIO:ResumoDonatella={lidoEm:0,agente:null,skills:null,conhecimento:null,duvidas:null,chamados:null,entrega:null,casos:null,faixa:null};
const usd=(centavos:number)=>new Intl.NumberFormat('pt-BR',{style:'currency',currency:'USD'}).format(centavos/100);
const plural=(n:number,um:string,varios:string)=>`${n} ${n===1?um:varios}`;
const ICONES={visao:LayoutDashboard,duvidas:MessageCircleQuestion,skills:Sparkles,conhecimento:BookOpen,ajustes:SlidersHorizontal};

/** Leitura única que alimenta o cabeçalho, a Visão geral e os contadores das
 * abas. Cada parte só é consultada com a permissão de visualizar dela; uma
 * falha isolada deixa aquela parte em branco sem derrubar as outras. */
function useResumoDonatella(cliente:ClienteOperacao,sessao:SessaoOperacao,falhar:(e:unknown)=>void){
 const [resumo,setResumo]=useState<ResumoDonatella>(VAZIO),[carregando,setCarregando]=useState(true);
 const permissoes=sessao.usuario.permissoes;
 const carregar=useCallback(async()=>{
  const pode=(p:string)=>permissoes.includes(p as never);
  const partes:[keyof ResumoDonatella,()=>Promise<unknown>][]=[];
  if(pode('ia.visualizar'))partes.push(['agente',()=>cliente.agente()],['entrega',()=>cliente.entrega()],['duvidas',()=>cliente.duvidasConsultor()],['chamados',()=>cliente.chamadosConfig()]);
  if(pode('skills.visualizar'))partes.push(['skills',()=>cliente.skills()]);
  if(pode('conhecimento.visualizar'))partes.push(['conhecimento',()=>cliente.conhecimento()]);
  if(pode('duvidas.visualizar'))partes.push(['casos',()=>cliente.duvidas()],['faixa',()=>cliente.chamados()]);
  setCarregando(true);
  await Promise.all(partes.map(async([chave,ler])=>{try{const valor=await ler();setResumo(r=>({...r,lidoEm:Date.now(),[chave]:valor}));}catch(e){if(e instanceof Error&&e.message==='LOGIN')falhar(e);}}));
  setCarregando(false);
 },[cliente,permissoes,falhar]);
 useEffect(()=>{let vivo=true;queueMicrotask(()=>{if(vivo)void carregar();});return()=>{vivo=false;};},[carregar]);
 return {resumo,carregando,carregar};
}

/** Dúvidas que o cliente ainda espera (últimas 24 h, sem resposta, conversa com a Donatella). */
const esperamDoResumo=(r:ResumoDonatella)=>r.faixa?new Set(r.faixa.duvidas.map(d=>d.conversaId)):null;
const esperandoVoce=(r:ResumoDonatella,agora:number)=>{const esperam=esperamDoResumo(r);return r.casos?.filter(c=>esperaResposta(c,agora,esperam)).length??0;};
/** Respostas que a equipe já deu ao cliente e que ainda não viraram conhecimento. */
const respostasParaGuardar=(r:ResumoDonatella,agora:number)=>{const esperam=esperamDoResumo(r);return r.casos?.filter(c=>propostaDaEquipe(c,agora,esperam)).length??0;};

/** O que está esperando uma ação de alguém, com o atalho para resolver. */
function pendenciasDonatella(r:ResumoDonatella,agora:number){
 const itens:{id:string;texto:string;aba?:AbaDonatella;detalhe?:string}[]=[];
 const esperando=esperandoVoce(r,agora);
 if(esperando)itens.push({id:'duvidas',texto:plural(esperando,'dúvida esperando sua resposta','dúvidas esperando sua resposta'),aba:'duvidas'});
 const guardar=respostasParaGuardar(r,agora);
 if(guardar)itens.push({id:'guardar',texto:plural(guardar,'resposta da equipe para guardar no conhecimento','respostas da equipe para guardar no conhecimento'),aba:'duvidas'});
 const revisar=r.conhecimento?.filter(c=>{const v=versaoAtual(c);return v&&situacaoConhecimento(v,agora)==='revisar';}).length??0;
 if(revisar)itens.push({id:'revisar',texto:plural(revisar,'conhecimento para revisar','conhecimentos para revisar'),aba:'conhecimento'});
 const entrega=r.skills?.conteudo.skills.find(s=>s.ferramentas.includes('delivery_conditions'));
 if(entrega?.habilitada&&r.entrega&&!r.entrega.aprovada)itens.push({id:'entrega',texto:`${entrega.nome} está ligada, mas as condições de entrega não foram aprovadas`,aba:'skills',detalhe:'skill:'+entrega.id});
 if(r.agente?.estadoEfetivo==='bloqueada')itens.push({id:'bloqueada',texto:'A Donatella está bloqueada. Confira o motivo em Ajustes',aba:'ajustes'});
 else if(r.agente&&r.agente.estadoEfetivo!=='ligada'&&r.agente.pendencias.length)itens.push({id:'ligar',texto:plural(r.agente.pendencias.length,'pendência para ligar','pendências para ligar'),aba:'ajustes'});
 return itens;
}

export default function AreaDonatella({cliente,sessao,falhar,avisar,alteracoes,aba,mudarAba,detalhe,abrirDetalhe,abrirConversa}:Props){
 const permite=(p:string)=>sessao.usuario.permissoes.includes(p as never);
 const {resumo,carregar}=useResumoDonatella(cliente,sessao,falhar);
 const agora=resumo.lidoEm;
 // Cada aba é montada na primeira visita e fica montada: trocar de aba não perde o que foi digitado.
 const [visitadas,setVisitadas]=useState<Set<AbaDonatella>>(()=>new Set([aba]));
 useEffect(()=>{queueMicrotask(()=>setVisitadas(v=>v.has(aba)?v:new Set([...v,aba])));},[aba]);
 // Alterações sem salvar dentro da área, para avisar antes de fechar um cartão aberto.
 const locais=useRef<Record<string,boolean>>({});
 const registrar=useCallback((id:string,ativo:boolean)=>{locais.current[id]=ativo;alteracoes?.(id,ativo);},[alteracoes]);
 const temAlteracoes=useCallback((exceto:string[])=>Object.entries(locais.current).some(([id,ativo])=>ativo&&!exceto.includes(id)),[]);
 const testePendente=useRef(false);
 // Respostas guardadas pela aba Dúvidas aparecem no Conhecimento sem trocar de página.
 const [revConhecimento,setRevConhecimento]=useState(0);
 const abas=ABAS_DONATELLA.filter(a=>a.id==='duvidas'?permite('duvidas.visualizar'):a.id==='conhecimento'?permite('conhecimento.visualizar'):a.id==='skills'?permite('skills.visualizar')||permite('ia.visualizar')||permite('tom.visualizar'):permite('ia.visualizar'));
 const atual=abas.some(a=>a.id===aba)?aba:abas[0]?.id;
 const revisar=resumo.conhecimento?.filter(c=>{const v=versaoAtual(c);return v&&situacaoConhecimento(v,agora)==='revisar';}).length??0;
 const pendencias=pendenciasDonatella(resumo,agora),esperando=esperandoVoce(resumo,agora);
 useEffect(()=>{if(atual!=='ajustes'||!testePendente.current)return;let tentativas=0;const t=setInterval(()=>{const alvo=document.querySelector<HTMLElement>('[aria-label="Teste da Donatella"]');if(alvo||++tentativas>50){clearInterval(t);testePendente.current=false;if(alvo){alvo.scrollIntoView({behavior:'smooth',block:'start'});alvo.querySelector<HTMLTextAreaElement>('textarea')?.focus({preventScroll:true});}}},100);return()=>clearInterval(t);},[atual]);
 function irPara(a:AbaDonatella,d?:string){if(d)abrirDetalhe(d);mudarAba(a);}
 function testar(){testePendente.current=true;if(atual==='ajustes'){const alvo=document.querySelector<HTMLElement>('[aria-label="Teste da Donatella"]');if(alvo){testePendente.current=false;alvo.scrollIntoView({behavior:'smooth',block:'start'});alvo.querySelector<HTMLTextAreaElement>('textarea')?.focus({preventScroll:true});}}else mudarAba('ajustes');}
 function teclado(e:KeyboardEvent<HTMLDivElement>){let n=abas.findIndex(a=>a.id===atual);if(e.key==='ArrowRight')n=(n+1)%abas.length;else if(e.key==='ArrowLeft')n=(n+abas.length-1)%abas.length;else if(e.key==='Home')n=0;else if(e.key==='End')n=abas.length-1;else return;e.preventDefault();mudarAba(abas[n].id);e.currentTarget.querySelectorAll<HTMLButtonElement>('[role=tab]')[n]?.focus();}
 if(!abas.length||!atual)return <section className="panel empty-state"><h2>Acesso à Donatella</h2><p>Sua conta precisa da permissão de visualizar a IA, as skills, o tom de voz ou o conhecimento no HUB.</p></section>;
 const props={cliente,sessao,falhar,avisar,alteracoes:registrar};
 return <div className="area-donatella">
  {permite('ia.visualizar')&&<CabecalhoDonatella agente={resumo.agente} testar={testar} ajustar={()=>mudarAba('ajustes')}/>}
  <div className="donatella-abas" role="tablist" aria-label="Áreas da Donatella" onKeyDown={teclado}>
   {abas.map(a=>{const Icone=ICONES[a.id];return <button key={a.id} id={'aba-donatella-'+a.id} role="tab" aria-selected={atual===a.id} aria-controls={'painel-donatella-'+a.id} tabIndex={atual===a.id?0:-1} className={'donatella-aba'+(atual===a.id?' ativa':'')} onClick={()=>mudarAba(a.id)}><Icone size={17} aria-hidden="true"/>{a.nome}{a.id==='duvidas'&&esperando>0&&<span className="donatella-contador" aria-label={plural(esperando,'esperando você','esperando você')}>{esperando}</span>}{a.id==='conhecimento'&&revisar>0&&<span className="donatella-contador" aria-label={plural(revisar,'para revisar','para revisar')}>{revisar}</span>}</button>;})}
  </div>
  {pendencias.length>0&&atual!=='visao'&&<div className="donatella-faixa" role="status"><TriangleAlert size={17} aria-hidden="true"/><span><strong>Precisa de você:</strong> {pendencias.map((p,i)=><span key={p.id}>{i>0&&' · '}{p.aba?<button type="button" className="donatella-link" onClick={()=>irPara(p.aba!,p.detalhe)}>{p.texto}</button>:p.texto}</span>)}</span></div>}
  {abas.map(a=>visitadas.has(a.id)||a.id===atual?<div key={a.id} role="tabpanel" id={'painel-donatella-'+a.id} aria-labelledby={'aba-donatella-'+a.id} hidden={a.id!==atual} className="donatella-painel">
   {a.id==='visao'?<VisaoGeral resumo={resumo} pendencias={pendencias} irPara={irPara} atualizar={()=>void carregar()} permite={permite}/>
   :a.id==='duvidas'?<DuvidasArea {...props} conhecimento={resumo.conhecimento} aoMudar={()=>{void carregar();setRevConhecimento(r=>r+1);}} abrirConversa={abrirConversa}/>
   :a.id==='skills'?<SkillsArea {...props} resumo={resumo} recarregar={()=>void carregar()} detalhe={detalhe} abrirDetalhe={abrirDetalhe} temAlteracoes={temAlteracoes} verConhecimento={()=>mudarAba('conhecimento')}/>
   :a.id==='conhecimento'?<ConhecimentoArea {...props} skills={resumo.skills?.conteudo.skills??null} aoMudar={()=>void carregar()} revisao={revConhecimento}/>
   :<div className="operacao-paineis configuracao-donatella donatella-ajustes"><StatusComercialOperacao cliente={cliente} podeConsultar={permite('consultar')}/><PainelAgenteDonatella {...props} semEscalacao/></div>}
  </div>:null)}
 </div>;
}

function CabecalhoDonatella({agente,testar,ajustar}:{agente:EstadoAgenteOperacao|null;testar:()=>void;ajustar:()=>void}){
 const estado=agente?.estadoEfetivo,perfil=agente?perfilModeloIA(agente.provedor,agente.modelo):undefined,esforco=agente&&perfil?agente.esforco??perfil.esforcoPadrao:undefined;
 return <section className="panel donatella-cabecalho" aria-label="Estado da Donatella">
  <div className="donatella-identidade"><span className="donatella-avatar" aria-hidden="true">D</span><div>
   <div className="donatella-nome"><h2>Donatella</h2><span className={'chip '+(estado==='ligada'?'donatella-ligada':estado==='bloqueada'?'donatella-bloqueada':'estado-pausado')}>{!agente?'Conferindo…':estado==='ligada'?'Ligada':estado==='bloqueada'?'Bloqueada':'Desligada'}</span></div>
   <span className="muted">{agente?<>{agente.modelo?nomeModelo(agente.modelo):'Modelo não definido'}{esforco&&` · esforço ${NOME_ESFORCO[esforco].toLocaleLowerCase('pt-BR')}`}{agente.consumo&&` · hoje ${usd(agente.consumo.reservaDiaCentavos)} de ${usd(agente.consumo.limiteDiaCentavos)}`}</>:'Conferindo o estado no servidor…'}</span>
  </div></div>
  <div className="toolbar donatella-acoes"><button type="button" className="btn" onClick={testar}><FlaskConical size={16} aria-hidden="true"/>Testar conversa</button><button type="button" className="btn" onClick={ajustar}><SlidersHorizontal size={16} aria-hidden="true"/>{estado==='ligada'?'Pausar ou ajustar':'Ligar ou ajustar'}</button></div>
 </section>;
}

const PASSOS=[
 {titulo:'Regras fixas',texto:'As do sistema e as da Grazing. Valem por cima de tudo.',aba:'skills' as const,detalhe:'regras-grazing',fixo:true},
 {titulo:'Quem ela é',texto:'O prompt central: identidade e jeito de vender.',aba:'skills' as const,detalhe:'persona'},
 {titulo:'Skills do assunto',texto:'Só as ligadas para o assunto da mensagem.',aba:'skills' as const},
 {titulo:'Tom de voz',texto:'Formalidade, emojis e palavras.',aba:'skills' as const,detalhe:'tom'},
 {titulo:'Fontes',texto:'Primeiro o site; depois a equipe e o conhecimento.',aba:'conhecimento' as const},
];

function VisaoGeral({resumo,pendencias,irPara,atualizar,permite}:{resumo:ResumoDonatella;pendencias:ReturnType<typeof pendenciasDonatella>;irPara:(a:AbaDonatella,d?:string)=>void;atualizar:()=>void;permite:(p:string)=>boolean}){
 const a=resumo.agente,o=a?.observacao,d=resumo.duvidas,n=resumo.casos?numerosDuvidas7d(resumo.casos,resumo.conhecimento??[],resumo.lidoEm||Date.now()):d&&{respondidas:d.respondidas7d,guardadas:d.guardadas7d},motivos=o?.motivos.slice(0,6)??[],maior=Math.max(1,...motivos.map(m=>m.total));
 return <div className="donatella-visao">
  <section className="panel donatella-bloco" aria-label="Precisa de você">
   <div className="toolbar"><h2>Precisa de você</h2><span className="flex-spacer"/><button type="button" className="btn icon" aria-label="Atualizar visão geral" onClick={atualizar}><RefreshCw size={17}/></button></div>
   {pendencias.length?<ul className="donatella-pendencias">{pendencias.map(p=><li key={p.id}><TriangleAlert size={16} aria-hidden="true"/><span>{p.texto}</span>{p.aba&&<button type="button" className="btn" onClick={()=>irPara(p.aba!,p.detalhe)}>Resolver<ArrowRight size={15} aria-hidden="true"/></button>}</li>)}</ul>:<p className="donatella-tudo-certo"><CircleCheck size={18} aria-hidden="true"/>Nada esperando por você agora.</p>}
  </section>
  {permite('ia.visualizar')&&<section className="panel donatella-bloco" aria-label="Números da Donatella">
   <h2>Como ela está indo</h2>
   {a?<div className="donatella-numeros">
    <div><span>Gasto reservado hoje</span><strong>{a.consumo?usd(a.consumo.reservaDiaCentavos):'—'}</strong><small>{a.consumo?`limite de ${usd(a.consumo.limiteDiaCentavos)}`:'consumo não conferido'}</small></div>
    <div><span>Esperando a equipe</span><strong>{o?.apoio??'—'}</strong><small>conversas passadas para pessoas</small></div>
    <div><span>Na fila</span><strong>{o?.pendentes??'—'}</strong><small>mensagens ainda sem decisão</small></div>
    <div><span>Falhas</span><strong>{o?.falhas??'—'}</strong><small>limite do dia ou IA indisponível</small></div>
   </div>:<p className="muted" role="status">Conferindo os números…</p>}
   {a&&!o&&<p className="muted">O servidor ainda não registrou atendimentos da Donatella.</p>}
   {n&&<p className="muted">Nos últimos 7 dias você respondeu {plural(n.respondidas,'dúvida','dúvidas')} dela; {plural(n.guardadas,'virou','viraram')} conhecimento{d?<> e {d.equipe7d} {d.equipe7d===1?'foi':'foram'} para a equipe</>:null}.</p>}
  </section>}
  <section className="panel donatella-bloco donatella-montagem" aria-label="Como cada resposta é montada">
   <h2>Como cada resposta é montada</h2>
   <p className="muted">Nesta ordem. Se algo pedir o contrário das regras fixas, valem as regras fixas. Entre as fontes, o site vale mais que o conhecimento.</p>
   <ol>{PASSOS.map((p,i)=><li key={p.titulo}><button type="button" onClick={()=>irPara(p.aba,p.detalhe)}><span className="donatella-passo">{p.fixo?<Lock size={14} aria-hidden="true"/>:i+1}</span><strong>{p.titulo}</strong><small>{p.texto}</small></button></li>)}</ol>
  </section>
  {motivos.length>0&&<section className="panel donatella-bloco" aria-label="Por que ela passou para a equipe">
   <h2>Por que ela passou para a equipe</h2>
   <p className="muted">Conversas que ainda esperam alguém, por motivo.</p>
   <ul className="donatella-motivos">{motivos.map(m=><li key={m.motivo}><span>{rotuloMotivo(m.motivo)}</span><span className="donatella-barra" aria-hidden="true"><span style={{width:`${Math.round(m.total/maior*100)}%`}}/></span><strong>{m.total}</strong></li>)}</ul>
   {motivos.some(m=>m.motivo==='FONTE_INSUFICIENTE'||m.motivo==='SEM_FONTE_VIGENTE')&&permite('conhecimento.visualizar')&&<button type="button" className="btn" onClick={()=>irPara('conhecimento')}><BookOpen size={16} aria-hidden="true"/>Completar o conhecimento</button>}
  </section>}
 </div>;
}
