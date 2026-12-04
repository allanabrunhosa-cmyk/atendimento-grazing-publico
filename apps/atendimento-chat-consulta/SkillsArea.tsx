import {useCallback,useEffect,useState,type ReactNode} from 'react';
import {ArrowLeft,Lock,Plus,RotateCcw,X} from 'lucide-react';
import {BotaoRemoverItem} from '../../src/components/remover-item';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogTitle} from '../../src/components/ui/dialog';
import {SKILL_CONSULTORA_VENDAS} from '../../src/lib/atendimento/skill-consultora-vendas';
import {limparTextoOperacao,type ClienteOperacao,type PromptCentralOperacao,type RegrasGrazingOperacao,type SessaoOperacao,type SkillOperacao,type SkillsOperacao,type TomOperacao} from './operacao-api';
import PromptCentralDonatella from './PromptCentral';
import RegrasGrazingDonatella from './RegrasGrazing';
import CondicoesEntregaDonatella from './CondicoesEntrega';
import DuvidasConsultor from './DuvidasConsultor';
import PassagemHumano from './PassagemHumano';
import {TomDonatella} from './TomDonatella';
import type {ResumoDonatella} from './AreaDonatella';
import {FERRAMENTAS_SKILL,TEMAS_SKILL,contarRegras,etiquetaSkill,preferidoPelaSkill,resumoSkill,rotuloFerramenta,rotuloTema,situacaoConhecimento,skillDeEscalacao,versaoAtual} from './area-donatella-dados';

type Props={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void;alteracoes?:(id:string,ativo:boolean)=>void;resumo:ResumoDonatella;recarregar:()=>void;detalhe:string|null;abrirDetalhe:(d:string|null)=>void;temAlteracoes:(exceto:string[])=>boolean;verConhecimento:()=>void};
type Conteudo=SkillsOperacao['conteudo'];
type Tom='persona'|'skill'|'escalacao'|'regra';
const iguais=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const linha=(s:string,max:number)=>limparTextoOperacao(s,max).replace(/[\r\n\t]/g,'');
const NOME_FORMALIDADE={informal:'Informal',equilibrada:'Equilibrada',formal:'Formal'};
/** Cartões de outras áreas que abrem aqui dentro, com o próprio salvar. */
const DETALHES_EMBUTIDOS=['regras-grazing','persona','tom','perguntar','equipe'];

export default function SkillsArea(p:Props){
 const {cliente,sessao,falhar,avisar,alteracoes,resumo,recarregar,detalhe,abrirDetalhe,temAlteracoes,verConhecimento}=p;
 const permissoes=sessao.usuario.permissoes,pode=(x:string)=>permissoes.includes(x as never);
 const verSkills=pode('skills.visualizar'),verIA=pode('ia.visualizar'),verTom=pode('tom.visualizar');
 const podeAdicionar=pode('skills.adicionar'),podeEditar=pode('skills.editar'),podeExcluir=pode('skills.excluir');
 const [base,setBase]=useState<SkillsOperacao|null>(null),[draft,setDraft]=useState<Conteudo|null>(null),[ocupado,setOcupado]=useState(false),[remover,setRemover]=useState<string|null>(null),[sair,setSair]=useState<string|null|undefined>(undefined);
 const [prompt,setPrompt]=useState<PromptCentralOperacao|null>(null),[tom,setTom]=useState<TomOperacao|null>(null),[regras,setRegras]=useState<RegrasGrazingOperacao|null>(null);
 const carregarSkills=useCallback(async()=>{if(!verSkills)return;setOcupado(true);try{const a=await cliente.skills();setBase(a);setDraft(a.conteudo);}catch(e){falhar(e);}finally{setOcupado(false);}},[cliente,falhar,verSkills]);
 const carregarResumos=useCallback(async()=>{
  if(verIA)void cliente.promptCentral().then(setPrompt).catch(()=>undefined);
  if(verIA)void cliente.regrasGrazing().then(setRegras).catch(()=>undefined);
  if(verTom)void cliente.tom().then(setTom).catch(()=>undefined);
 },[cliente,verIA,verTom]);
 useEffect(()=>{let vivo=true;queueMicrotask(()=>{if(!vivo)return;void carregarSkills();void carregarResumos();});return()=>{vivo=false;};},[carregarSkills,carregarResumos]);
 const dirty=!!base&&!!draft&&!iguais(base.conteudo,draft);
 const adicionou=!!draft?.skills.some(a=>!base?.conteudo.skills.some(b=>b.id===a.id)),excluiu=!!base?.conteudo.skills.some(a=>!draft?.skills.some(b=>b.id===a.id)),editou=!!draft?.skills.some(a=>{const b=base?.conteudo.skills.find(b=>b.id===a.id);return b&&!iguais(a,b);});
 const podeSalvar=(!adicionou||podeAdicionar)&&(!excluiu||podeExcluir)&&(!editou||podeEditar);
 const problemas=draft?.skills.flatMap(a=>!a.nome.trim()?[`Dê um nome à skill.`]:!a.finalidade.trim()?[`Escreva as instruções de ${a.nome}.`]:!a.escopo.length?[`Escolha ao menos um assunto para ${a.nome}.`]:[])??[];
 const alteradas=draft?draft.skills.filter(a=>{const b=base?.conteudo.skills.find(b=>b.id===a.id);return !b||!iguais(a,b);}).length+(base?.conteudo.skills.filter(a=>!draft.skills.some(b=>b.id===a.id)).length??0):0;
 useEffect(()=>{alteracoes?.('skills',dirty);return()=>alteracoes?.('skills',false);},[alteracoes,dirty]);
 // Abrir ou fechar um cartão começa do topo da área, como uma página nova.
 useEffect(()=>{document.querySelector('.area-donatella')?.scrollIntoView?.({block:'start'});},[detalhe]);
 async function salvar(){if(!base||!draft||!podeSalvar||problemas.length)return;setOcupado(true);try{await cliente.configurarSkills({conteudo:draft,versao:base.versao,idempotencia:crypto.randomUUID()});await carregarSkills();recarregar();avisar('Skills salvas. As próximas respostas da Donatella já seguem estas skills.');}catch(e){falhar(e);}finally{setOcupado(false);}}
 const editavel=(s:SkillOperacao)=>!base?.conteudo.skills.some(b=>b.id===s.id)?podeAdicionar:podeEditar;
 const removivel=(s:SkillOperacao)=>!base?.conteudo.skills.some(b=>b.id===s.id)?podeAdicionar:podeExcluir;
 const mudar=(id:string,f:(s:SkillOperacao)=>SkillOperacao)=>draft&&setDraft({...draft,skills:draft.skills.map(s=>s.id===id?f(s):s)});
 function adicionar(){if(!draft||!podeAdicionar||draft.skills.length>=20)return;const id='skill_'+crypto.randomUUID().replaceAll('-','');setDraft({...draft,skills:[...draft.skills,{id,nome:'Nova habilidade',finalidade:'Consultar o conhecimento aprovado sobre este assunto e responder com base nele.',escopo:['procedimento'],habilitada:false,ferramentas:['consultar_conhecimento'],versao:1,responsavelId:sessao.usuario.id}]});abrirDetalhe('skill:'+id);}
 const semVendas=!!draft&&!draft.skills.some(a=>a.id===SKILL_CONSULTORA_VENDAS.id);
 function adicionarVendas(){if(!draft||!podeAdicionar||!semVendas||draft.skills.length>=20)return;setDraft({...draft,skills:[...draft.skills,{...SKILL_CONSULTORA_VENDAS,escopo:[...SKILL_CONSULTORA_VENDAS.escopo],ferramentas:[...SKILL_CONSULTORA_VENDAS.ferramentas],responsavelId:sessao.usuario.id}]});abrirDetalhe('skill:'+SKILL_CONSULTORA_VENDAS.id);}
 /** Fechar um cartão com edição de outra área perderia o texto: pergunta antes. */
 function ir(destino:string|null){if(detalhe&&DETALHES_EMBUTIDOS.includes(detalhe)&&temAlteracoes(['skills'])){setSair(destino);return;}abrirDetalhe(destino);if(!destino){recarregar();void carregarResumos();}}
 const skill=detalhe?.startsWith('skill:')?draft?.skills.find(s=>'skill:'+s.id===detalhe):undefined;
 const comuns={cliente,sessao,falhar,avisar,alteracoes};
 const barra=dirty&&<div className="donatella-barra-salvar" role="region" aria-label="Alterações nas skills"><span>{alteradas===1?'1 skill alterada':`${alteradas} skills alteradas`}, ainda sem salvar.{problemas[0]&&<strong> {problemas[0]}</strong>}</span><button type="button" className="btn" disabled={ocupado} onClick={()=>base&&setDraft(base.conteudo)}>Descartar skills</button><button type="button" className="btn primary" disabled={ocupado||!podeSalvar||!!problemas.length} onClick={()=>void salvar()}>Salvar skills</button></div>;
 const confirmacoes=<>
  {remover&&draft&&<Dialog open onOpenChange={v=>!v&&!ocupado&&setRemover(null)}><DialogContent className="modal donatella-dialogo" showCloseButton={false}><div className="donatella-dialogo-topo"><DialogTitle>Remover esta skill?</DialogTitle><DialogClose className="close-icon" aria-label="Fechar confirmação de remoção"><X size={18}/></DialogClose></div><DialogDescription>Ela sai do rascunho. Salve as skills para confirmar no servidor. O histórico das configurações fica guardado.</DialogDescription><div className="toolbar"><DialogClose data-acao="cancelar" className="btn">Cancelar</DialogClose><BotaoRemoverItem nome="Confirmar remoção da habilidade" disabled={ocupado} onClick={()=>{setDraft({...draft,skills:draft.skills.filter(a=>a.id!==remover)});setRemover(null);abrirDetalhe(null);}}/></div></DialogContent></Dialog>}
  {sair!==undefined&&<Dialog open onOpenChange={v=>!v&&setSair(undefined)}><DialogContent className="modal donatella-dialogo" showCloseButton={false}><DialogTitle>Há alterações sem salvar</DialogTitle><DialogDescription>Se você sair deste cartão agora, o que foi digitado e ainda não foi salvo se perde.</DialogDescription><div className="toolbar"><button type="button" className="btn" onClick={()=>setSair(undefined)}>Continuar editando</button><button type="button" className="btn primary" onClick={()=>{const d=sair;setSair(undefined);abrirDetalhe(d);if(!d){recarregar();void carregarResumos();}}}>Descartar e sair</button></div></DialogContent></Dialog>}
 </>;

 if(detalhe){
  const voltar=<button type="button" className="btn donatella-voltar" onClick={()=>ir(null)}><ArrowLeft size={16} aria-hidden="true"/>Skills</button>;
  let corpo:ReactNode=null;
  if(skill)corpo=<DetalheSkill skill={skill} salva={base?.conteudo.skills.find(b=>b.id===skill.id)} voltar={voltar} editavel={editavel(skill)&&!ocupado} removivel={removivel(skill)} mudar={f=>mudar(skill.id,f)} remover={()=>setRemover(skill.id)} resumo={resumo} verConhecimento={verConhecimento} entrega={skill.ferramentas.includes('delivery_conditions')&&verIA?<CondicoesEntregaDonatella {...comuns}/>:null}/>;
  else if(detalhe==='regras-grazing'&&verIA)corpo=<Embutido voltar={voltar} titulo="Regras da Grazing" etiqueta="Regra fixa" tom="regra"><RegrasGrazingDonatella {...comuns}/></Embutido>;
  else if(detalhe==='persona'&&verIA)corpo=<Embutido voltar={voltar} titulo="Quem é a Donatella" etiqueta="Persona" tom="persona"><PromptCentralDonatella {...comuns}/></Embutido>;
  else if(detalhe==='tom'&&verTom)corpo=<Embutido voltar={voltar} titulo="Tom de voz" etiqueta="Persona" tom="persona"><TomDonatella {...comuns}/></Embutido>;
  else if(detalhe==='perguntar'&&verIA)corpo=<Embutido voltar={voltar} titulo="Perguntar a você primeiro" etiqueta="Escalação" tom="escalacao"><DuvidasConsultor {...comuns} bloqueado={false}/></Embutido>;
  else if(detalhe==='equipe'&&verIA)corpo=<Embutido voltar={voltar} titulo="Passar para a equipe" etiqueta="Escalação" tom="escalacao"><PassagemHumano {...comuns} bloqueado={false}/></Embutido>;
  else if(detalhe==='regras')corpo=<Embutido voltar={voltar} titulo="Regras do sistema" etiqueta="Regra fixa" tom="regra"><RegrasFixas/></Embutido>;
  else if(detalhe==='sempre-equipe')corpo=<Embutido voltar={voltar} titulo="Nunca com a Donatella" etiqueta="Regra fixa" tom="regra"><SempreEquipe abrirPerguntar={verIA?()=>ir('perguntar'):undefined}/></Embutido>;
  else if(detalhe.startsWith('skill:')&&!draft&&verSkills)corpo=<p role="status">Conferindo skills…</p>;
  else corpo=<section className="panel empty-state"><p>Este cartão não está disponível para a sua conta.</p>{voltar}</section>;
  return <div className="donatella-skills">{corpo}{barra}{confirmacoes}</div>;
 }

 const skillsVisiveis=draft?.skills??[],fazer=skillsVisiveis.filter(s=>!skillDeEscalacao(s)),chamar=skillsVisiveis.filter(skillDeEscalacao);
 const emUso=resumo.conhecimento?.filter(c=>{const v=versaoAtual(c);return v&&situacaoConhecimento(v,resumo.lidoEm)==='em_uso';}).map(c=>versaoAtual(c)!)??null;
 const metaSkill=(s:SkillOperacao)=>{const assuntos=s.escopo.slice(0,3).map(rotuloTema).join(', ')+(s.escopo.length>3?'…':''),usa=s.ferramentas.filter(f=>f!=='solicitar_apoio');const conhecimento=usa.includes('consultar_conhecimento')&&emUso?emUso.filter(v=>preferidoPelaSkill(s,v)).length:null;return `Entra em: ${assuntos}${usa.length?' · usa '+usa.filter(f=>f!=='consultar_conhecimento').map(rotuloFerramenta).map(t=>t.toLocaleLowerCase('pt-BR')).concat(conhecimento!==null?[`${conhecimento} ${conhecimento===1?'conhecimento':'conhecimentos'}`]:usa.includes('consultar_conhecimento')?['conhecimento']:[]).join(' + '):''}`;};
 const avisoSkill=(s:SkillOperacao)=>s.ferramentas.includes('delivery_conditions')&&resumo.entrega&&!resumo.entrega.aprovada?'Falta aprovar as condições de entrega':!base?.conteudo.skills.some(b=>b.id===s.id)?'Nova: salve para criar':'';
 const interruptor=(s:SkillOperacao)=><Interruptor rotulo={'Habilitar '+s.nome} ligado={s.habilitada} disabled={ocupado||!editavel(s)} mudar={v=>mudar(s.id,a=>({...a,habilitada:v}))}/>;
 return <div className="donatella-skills">
  <p className="muted donatella-intro">Cada cartão é uma parte do que a Donatella é ou sabe fazer. Clique para abrir e editar. Ligar e desligar uma skill entra no rascunho; ela muda de verdade quando você salva.</p>
  {(verIA||verTom)&&<Grupo titulo="Quem ela é" descricao="Valem para toda resposta.">
   {verIA&&<Cartao tom="persona" etiqueta="Persona" titulo="Quem é a Donatella" descricao="Identidade, jeito de atender e de vender." meta={prompt?prompt.texto.trim()?`Prompt central · ${prompt.texto.length.toLocaleString('pt-BR')} caracteres · versão ${prompt.versao}`:'Prompt central ainda vazio':'Conferindo…'} estado="Sempre ativa" abrir={()=>ir('persona')}/>}
   {verTom&&<Cartao tom="persona" etiqueta="Persona" titulo="Tom de voz" descricao="Formalidade, emojis e as palavras certas e proibidas." meta={tom?`${NOME_FORMALIDADE[tom.conteudo.formalidade]} · ${tom.conteudo.emojis==='nenhum'?'sem emojis':'emojis moderados'} · ${tom.conteudo.termosPreferidos.length+tom.conteudo.termosProibidos.length} termos`:'Conferindo…'} estado="Sempre ativo" abrir={()=>ir('tom')}/>}
   <Cartao tom="regra" etiqueta="Regra fixa" titulo="Regras do sistema" descricao="Preço, link e prazo só das fontes; nada de dado pessoal." meta="Não mudam por esta tela" fixo abrir={()=>ir('regras')}/>
   {verIA&&<Cartao tom="regra" etiqueta="Regra fixa" titulo="Regras da Grazing" descricao="Vetos da equipe que valem por cima de tudo." meta={regras?`${regras.padrao?'Lista padrão':`Versão ${regras.versao}`} · ${contarRegras(regras.texto)} regras numeradas`:'Conferindo…'} estado="Sempre ativas" abrir={()=>ir('regras-grazing')}/>}
  </Grupo>}
  {verSkills&&<Grupo titulo="O que ela sabe fazer" descricao="Entram só quando a mensagem é do assunto da skill.">
   {!draft?<p role="status">Conferindo skills…</p>:<>
    {fazer.map(s=><Cartao key={s.id} tom="skill" etiqueta={etiquetaSkill(s)} titulo={s.nome||'Sem nome'} descricao={resumoSkill(s.finalidade)} meta={metaSkill(s)} aviso={avisoSkill(s)} controle={interruptor(s)} desligado={!s.habilitada} abrir={()=>ir('skill:'+s.id)}/>)}
    {podeAdicionar&&semVendas&&<button type="button" className="donatella-cartao donatella-cartao-novo" aria-label="Adicionar Consultora de vendas" disabled={ocupado||skillsVisiveis.length>=20} onClick={adicionarVendas}><Plus size={18} aria-hidden="true"/><strong>Adicionar Consultora de vendas</strong><small>Skill pronta: qualifica e sugere produtos com preço e link.</small></button>}
    {podeAdicionar&&<button type="button" className="donatella-cartao donatella-cartao-novo" aria-label="Adicionar habilidade" disabled={ocupado||skillsVisiveis.length>=20} onClick={adicionar}><Plus size={18} aria-hidden="true"/><strong>Adicionar habilidade</strong><small>Uma skill nova começa desligada.</small></button>}
   </>}
  </Grupo>}
  {(verIA||verSkills)&&<Grupo titulo="Quando chamar alguém" descricao="O que ela faz quando não sabe ou não pode responder.">
   {verIA&&<Cartao tom="escalacao" etiqueta="Escalação" titulo="Perguntar a você primeiro" descricao="Manda a dúvida no seu WhatsApp e espera sua resposta." meta={resumo.duvidas?resumo.duvidas.ativo?`Espera ${resumo.duvidas.configuracao.esperaMin} min · depois chama a equipe`:'Desligado: a conversa vai direto para a equipe':'Conferindo…'} estado={resumo.duvidas?resumo.duvidas.ativo?'Ligado':'Desligado':undefined} abrir={()=>ir('perguntar')}/>}
   {verIA&&<Cartao tom="escalacao" etiqueta="Escalação" titulo="Passar para a equipe" descricao="Abre chamado para o Comercial ou o Suporte e avisa no celular." meta={resumo.chamados?resumo.chamados.ativo?'Aviso no celular ligado':'Aviso no celular desligado: o chamado aparece só no painel':'Conferindo…'} estado={resumo.chamados?resumo.chamados.ativo?'Ligado':'Desligado':undefined} abrir={()=>ir('equipe')}/>}
   {chamar.map(s=><Cartao key={s.id} tom="escalacao" etiqueta="Escalação" titulo={s.nome||'Sem nome'} descricao={resumoSkill(s.finalidade)} meta="Quando falta fonte, ela encaminha em vez de inventar" aviso={avisoSkill(s)} controle={interruptor(s)} desligado={!s.habilitada} abrir={()=>ir('skill:'+s.id)}/>)}
   <Cartao tom="regra" etiqueta="Regra fixa" titulo="Nunca com a Donatella" descricao="Alergia, reembolso e desconto: ela não responde e passa adiante." meta={resumo.duvidas?resumo.duvidas.configuracao.diretoEquipe.includes('revisao')?'Vão direto para a equipe':'Passam por você antes da equipe':'Ela sempre passa adiante'} fixo abrir={()=>ir('sempre-equipe')}/>
  </Grupo>}
  {barra}{confirmacoes}
 </div>;
}

function Grupo({titulo,descricao,children}:{titulo:string;descricao:string;children:ReactNode}){
 return <section className="donatella-grupo" aria-label={titulo}><div className="donatella-grupo-titulo"><h2>{titulo}</h2><span className="muted">{descricao}</span></div><div className="donatella-grade">{children}</div></section>;
}

function Interruptor({rotulo,ligado,disabled,mudar}:{rotulo:string;ligado:boolean;disabled:boolean;mudar:(v:boolean)=>void}){
 return <label className="donatella-interruptor" title={ligado?'Ligada':'Desligada'}><input type="checkbox" aria-label={rotulo} checked={ligado} disabled={disabled} onChange={e=>mudar(e.target.checked)}/><span aria-hidden="true"/></label>;
}

function Cartao({tom,etiqueta,titulo,descricao,meta,aviso,estado,controle,fixo,desligado,abrir}:{tom:Tom;etiqueta:string;titulo:string;descricao:string;meta:string;aviso?:string;estado?:string;controle?:ReactNode;fixo?:boolean;desligado?:boolean;abrir:()=>void}){
 return <article className={'donatella-cartao'+(desligado?' desligado':'')} data-tom={tom}>
  <div className="donatella-cartao-topo"><span className="donatella-etiqueta">{etiqueta}</span>{controle??(fixo?<Lock size={15} className="muted" aria-label="Regra fixa"/>:estado&&<span className="donatella-estado">{estado}</span>)}</div>
  <button type="button" className="donatella-cartao-abrir" aria-label={'Abrir '+titulo} onClick={abrir}><strong>{titulo}</strong><span>{descricao}</span>{aviso?<small className="donatella-aviso">{aviso}</small>:<small>{meta}</small>}</button>
 </article>;
}

function Embutido({voltar,titulo,etiqueta,tom,children}:{voltar:ReactNode;titulo:string;etiqueta:string;tom:Tom;children:ReactNode}){
 return <div className="donatella-detalhe" data-tom={tom}><div className="donatella-detalhe-topo">{voltar}<h2>{titulo}</h2><span className="donatella-etiqueta">{etiqueta}</span></div>{children}</div>;
}

function DetalheSkill({skill,salva,voltar,editavel,removivel,mudar,remover,resumo,verConhecimento,entrega}:{skill:SkillOperacao;salva?:SkillOperacao;voltar:ReactNode;editavel:boolean;removivel:boolean;mudar:(f:(s:SkillOperacao)=>SkillOperacao)=>void;remover:()=>void;resumo:ResumoDonatella;verConhecimento:()=>void;entrega:ReactNode}){
 const alternar=(lista:string[],v:string)=>lista.includes(v)?lista.filter(x=>x!==v):[...lista,v];
 const emUso=resumo.conhecimento?.map(c=>versaoAtual(c)).filter((v):v is NonNullable<typeof v>=>!!v&&situacaoConhecimento(v,resumo.lidoEm)==='em_uso')??null;
 const preferidos=emUso?.filter(v=>preferidoPelaSkill(skill,v))??[],vendas=skill.id===SKILL_CONSULTORA_VENDAS.id;
 const padrao=vendas&&(skill.nome!==SKILL_CONSULTORA_VENDAS.nome||skill.finalidade!==SKILL_CONSULTORA_VENDAS.finalidade||!iguais([...skill.escopo].sort(),[...SKILL_CONSULTORA_VENDAS.escopo].sort())||!iguais([...skill.ferramentas].sort(),[...SKILL_CONSULTORA_VENDAS.ferramentas].sort()));
 return <section className="donatella-detalhe" data-tom={skillDeEscalacao(skill)?'escalacao':'skill'} aria-label={'Skill '+skill.nome}>
  <div className="donatella-detalhe-topo">{voltar}<h2>{skill.nome||'Sem nome'}</h2><span className="donatella-etiqueta">{etiquetaSkill(skill)}</span><span className="flex-spacer"/><Interruptor rotulo={'Habilitar '+skill.nome} ligado={skill.habilitada} disabled={!editavel} mudar={v=>mudar(a=>({...a,habilitada:v}))}/><span className="muted">{skill.habilitada?'Ligada':'Desligada'}</span></div>
  <div className="donatella-detalhe-grade">
   <div className="panel operacao-form">
    <label>Nome da skill<input className="field" maxLength={80} disabled={!editavel} value={skill.nome} onChange={e=>mudar(a=>({...a,nome:linha(e.target.value,80)}))}/></label>
    <label>Instruções<textarea className="field" rows={11} maxLength={1000} disabled={!editavel} value={skill.finalidade} onChange={e=>mudar(a=>({...a,finalidade:limparTextoOperacao(e.target.value,1000)}))}/></label>
    <small className="muted">{skill.finalidade.length.toLocaleString('pt-BR')} de 1.000 caracteres. Sem telefone, e-mail ou CPF. {salva?`Versão ${salva.versao} salva.`:'Ainda não salva.'}</small>
    <div className="toolbar donatella-detalhe-acoes">{removivel&&<BotaoRemoverItem nome={'Remover habilidade '+skill.nome} onClick={remover}/>}<span className="flex-spacer"/>{padrao&&editavel&&<button type="button" className="btn" onClick={()=>mudar(a=>({...a,nome:SKILL_CONSULTORA_VENDAS.nome,finalidade:SKILL_CONSULTORA_VENDAS.finalidade,escopo:[...SKILL_CONSULTORA_VENDAS.escopo],ferramentas:[...SKILL_CONSULTORA_VENDAS.ferramentas]}))}><RotateCcw size={15} aria-hidden="true"/>Restaurar padrão</button>}</div>
   </div>
   <div className="donatella-detalhe-lado">
    <fieldset className="panel donatella-escolhas"><legend>Entra quando o cliente fala de</legend><div>{TEMAS_SKILL.map(t=><button type="button" key={t.id} className="donatella-escolha" aria-pressed={skill.escopo.includes(t.id)} disabled={!editavel||skill.escopo.length===1&&skill.escopo[0]===t.id} onClick={()=>mudar(a=>({...a,escopo:alternar(a.escopo,t.id)}))}>{t.rotulo}</button>)}</div><small className="muted">O servidor identifica o assunto de cada mensagem e liga só as skills daquele assunto.</small></fieldset>
    <fieldset className="panel donatella-escolhas"><legend>Pode consultar</legend><div>{FERRAMENTAS_SKILL.map(f=><button type="button" key={f.id} className="donatella-escolha" aria-pressed={skill.ferramentas.includes(f.id)} disabled={!editavel||!skill.ferramentas.includes(f.id)&&skill.ferramentas.length>=6} onClick={()=>mudar(a=>({...a,ferramentas:alternar(a.ferramentas,f.id)}))}>{f.rotulo}</button>)}</div></fieldset>
    {skill.ferramentas.includes('consultar_conhecimento')&&<section className="panel donatella-conhecimento-skill" aria-label="Conhecimento desta skill"><h3>Conhecimento</h3>{emUso===null?<p className="muted">Sua conta não vê a base de conhecimento.</p>:<><p>Pode usar toda a base aprovada ({emUso.length} em uso). Dá preferência {preferidos.length===1?'a 1 item que fala':`a ${preferidos.length} itens que falam`} dos assuntos desta skill.</p>{preferidos.length>0&&<ul>{preferidos.slice(0,5).map(v=><li key={v.pergunta}>{v.pergunta}</li>)}</ul>}{preferidos.length>5&&<p className="muted">E mais {preferidos.length-5}.</p>}<button type="button" className="btn" onClick={verConhecimento}>Ver o conhecimento</button></>}</section>}
   </div>
  </div>
  {entrega}
 </section>;
}

function RegrasFixas(){
 return <section className="panel operacao-form donatella-texto-fixo"><p>Estas regras vêm do sistema e valem por cima de tudo o que está nos outros cartões. Elas não mudam por esta tela.</p><ul>
  <li>Preço, link, prazo e disponibilidade só saem das fontes: catálogo do site, conhecimento aprovado e condições de entrega. Um preço escrito no prompt central não chega ao cliente se não estiver no catálogo.</li>
  <li>Telefone, e-mail e CPF não entram em prompt, skill nem conhecimento.</li>
  <li>Quando falta fonte ou a resposta não tem base, ela chama alguém em vez de inventar.</li>
  <li>Quando duas fontes se contradizem, vale o site, depois a resposta da equipe a esta conversa e, por último, o conhecimento aprovado. Contradição no mesmo nível vai para a equipe.</li>
  <li>O formato da resposta e o tamanho máximo são conferidos antes do envio.</li>
 </ul><p className="muted">Os vetos escritos pela equipe ficam no cartão “Regras da Grazing”, que dá para editar. Ordem de cada resposta: regras fixas, quem ela é (prompt central), skills do assunto, tom de voz e, por fim, as fontes da pergunta.</p></section>;
}

function SempreEquipe({abrirPerguntar}:{abrirPerguntar?:()=>void}){
 return <section className="panel operacao-form donatella-texto-fixo"><p>Quando a mensagem fala de alergia, reembolso ou desconto, a Donatella não responde: a conversa passa para uma pessoa. É uma regra do servidor e não muda por esta tela.</p><p className="muted">Se essa pessoa é você antes da equipe ou a equipe direto, quem decide é o cartão “Perguntar a você primeiro”, em “Vão direto para a equipe, sem perguntar a você”.</p>{abrirPerguntar&&<button type="button" className="btn" onClick={abrirPerguntar}>Abrir “Perguntar a você primeiro”</button>}</section>;
}
