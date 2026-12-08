import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,CalendarClock,Clock,FlaskConical,Link2,Reply,Save,Send,ShieldCheck,TriangleAlert} from 'lucide-react';
import {FILTROS_PUBLICO_PADRAO,MOTIVOS_EXCLUSAO,PRODUTOS_FILTRO_DISPARO,duracaoDisparo,marcacaoCampanhaDisparo,type ContagemPublicoDisparo,type FiltrosPublicoDisparo,type ModeloDisparo,type NovaCampanhaDisparo,type PainelDisparos,type QuemRespondeDisparo} from '../../src/lib/atendimento/operacao-disparos';
import {ErroOperacao,limparTextoOperacao,mensagemErroOperacao,type ClienteOperacao} from './operacao-api';
import {CUSTO_REFERENCIA_MENSAGEM} from './DisparosCampanhas';
import {qtd,quando,reais} from './disparos-ui';

type Propriedades={cliente:ClienteOperacao;painel:PainelDisparos;pode:boolean;falhar:(e:unknown)=>void;avisar:(s:string)=>void;criada:(id:string)=>void};
const ETAPAS=['Público','Mensagem','Envio','Revisar'] as const;
const RITMOS=[10,20,30,40,50,60];
const NOME_EXEMPLO='Marina';
const amanhaDezHoras=()=>{const d=new Date(Date.now()+86400000);d.setHours(10,0,0,0);return d;};
const doisDigitos=(n:number)=>String(n).padStart(2,'0');
const diaInput=(d:Date)=>`${d.getFullYear()}-${doisDigitos(d.getMonth()+1)}-${doisDigitos(d.getDate())}`;

/** Prévia como o cliente vê no WhatsApp, com a variável destacada. */
export function PreviaWhatsapp({modelo,variavel}:{modelo:ModeloDisparo;variavel:NovaCampanhaDisparo['variavel']}){
 const [antes,...resto]=modelo.corpo.split('{{1}}');
 return <div className="disparos-whats" aria-label="Prévia da mensagem no WhatsApp">
  <div className="disparos-whats-msg">{modelo.imagem&&<div className="disparos-whats-img">IMAGEM DO TEMPLATE</div>}{antes}{resto.length>0&&<><span className="disparos-variavel">{variavel==='primeiro_nome'?NOME_EXEMPLO:'tudo bem'}</span>{resto.join('{{1}}')}</>}<div className="disparos-whats-hora">10:00</div></div>
  {modelo.botoes.map(b=><div key={b.texto} className="disparos-whats-botao">{b.tipo==='url'?<Link2 size={14} aria-hidden="true"/>:<Reply size={14} aria-hidden="true"/>}{b.texto}</div>)}
 </div>;
}

export default function DisparosNova({cliente,painel,pode,falhar,avisar,criada}:Propriedades){
 const marketing=painel.modelos.filter(m=>m.categoria==='MARKETING');
 const [etapa,setEtapa]=useState(0),[nome,setNome]=useState('Nova campanha'),[filtros,setFiltros]=useState<FiltrosPublicoDisparo>(FILTROS_PUBLICO_PADRAO);
 const [contagem,setContagem]=useState<ContagemPublicoDisparo|null>(null),[contando,setContando]=useState(false);
 const [modeloId,setModeloId]=useState(marketing[0]?.id??''),[variavel,setVariavel]=useState<NovaCampanhaDisparo['variavel']>('primeiro_nome'),[quem,setQuem]=useState<QuemRespondeDisparo>('donatella');
 const [agendar,setAgendar]=useState(true),[dia,setDia]=useState(()=>diaInput(amanhaDezHoras())),[hora,setHora]=useState('10:00'),[ritmo,setRitmo]=useState(RITMOS.includes(painel.regras.ritmo)?painel.regras.ritmo:30);
 const [testeEm,setTesteEm]=useState<string|null>(null),[confirmacao,setConfirmacao]=useState(''),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 const id=useRef(crypto.randomUUID()),idempotencia=useRef(new Map<string,string>());
 // A contagem vem do servidor e espera os filtros pararem de mudar.
 useEffect(()=>{const c=new AbortController(),t=setTimeout(async()=>{setContando(true);try{const r=await cliente.publicoDisparo(filtros,c.signal);if(!c.signal.aborted)setContagem(r);}catch(e){if(!c.signal.aborted)falhar(e);}finally{if(!c.signal.aborted)setContando(false);}},250);return()=>{clearTimeout(t);c.abort();};},[cliente,filtros,falhar]);
 const modelo=marketing.find(m=>m.id===modeloId),recebem=contagem?.recebem??0;
 const inicio=agendar?new Date(`${dia}T${hora}:00`):null,inicioValido=!agendar||!!inicio&&Number.isFinite(inicio.getTime())&&inicio.getTime()>Date.now();
 const acimaDoInicial=recebem>painel.regras.limiteInicial;
 const livreHoje=painel.numero.limiteDia===null?null:Math.max(0,painel.numero.limiteDia-painel.numero.usadosHoje);
 const prontoPara=[recebem>0&&!acimaDoInicial,!!modelo,inicioValido&&!!testeEm];
 const podeConfirmar=pode&&prontoPara.every(Boolean)&&Number(confirmacao)===recebem&&!!nome.trim()&&!ocupado;
 const mudarFiltros=(m:Partial<FiltrosPublicoDisparo>)=>{setFiltros(f=>({...f,...m}));setConfirmacao('');};
 function chave(tipo:string){const k=tipo+JSON.stringify({nome,filtros,modeloId,variavel,quem,agendar,dia,hora,ritmo});let v=idempotencia.current.get(k);if(!v){v=crypto.randomUUID();idempotencia.current.set(k,v);}return v;}
 function erroDe(e:unknown){if(e instanceof ErroOperacao&&e.codigo==='LOGIN'){falhar(e);return;}setErro(mensagemErroOperacao(e));}
 async function testar(){if(!modelo)return;setOcupado(true);setErro('');try{const r=await cliente.testarDisparo({modeloId:modelo.id,variavel,idempotencia:chave('teste')});setTesteEm(r.enviadoEm);avisar('Teste enviado para o seu WhatsApp.');}catch(e){erroDe(e);}finally{setOcupado(false);}}
 async function salvar(enviar:boolean){
  if(!modelo||!pode)return;setOcupado(true);setErro('');
  const dados:NovaCampanhaDisparo={id:id.current,nome:nome.trim(),filtros,modeloId:modelo.id,variavel,quemResponde:quem,inicio:inicio?inicio.toISOString():null,ritmo,enviar,confirmacao:enviar?Number(confirmacao):0,idempotencia:chave(enviar?'enviar':'rascunho')};
  try{const r=await cliente.salvarCampanhaDisparo(dados);avisar(r.situacao==='rascunho'?'Rascunho salvo.':r.situacao==='agendada'?'Disparo agendado.':'Disparo começou.');criada(r.id);}
  catch(e){erroDe(e);}finally{setOcupado(false);}
 }
 const opcao=(nomeGrupo:string,valor:string,marcado:boolean,rotulo:string,ajuda:string,mudar:()=>void,tipo:'radio'|'checkbox'='radio',desligado=false)=><label key={valor} className="disparos-opcao"><input type={tipo} name={nomeGrupo} value={valor} checked={marcado} disabled={desligado||!pode} onChange={mudar}/><span>{rotulo}{ajuda&&<small>{ajuda}</small>}</span></label>;
 const contagemPainel=<aside className="disparos-contagem" aria-live="polite" aria-busy={contando}>
  <span className="apagado">Recebem esta campanha</span>
  <span className="grande">{contagem?`${qtd(recebem)} contatos`:'Contando…'}</span>
  {contagem&&<span className="apagado">de {qtd(contagem.total)} que batem com os filtros</span>}
  {contagem&&<ul>{contagem.exclusoes.map(x=><li key={x.motivo}><span>− {MOTIVOS_EXCLUSAO[x.motivo]}</span><b>{qtd(x.quantidade)}</b></li>)}</ul>}
  <span className="apagado" style={{marginTop:10,fontSize:12}}>A lista é recalculada na hora de enviar.</span>
 </aside>;
 const rodape=<div className="disparos-rodape">{etapa>0&&<button type="button" className="btn" onClick={()=>setEtapa(e=>e-1)}><ArrowLeft size={15} aria-hidden="true"/>Voltar</button>}<span className="flex-spacer"/>{etapa<3&&<button type="button" className="btn primary" onClick={()=>setEtapa(e=>e+1)}>Continuar<ArrowRight size={15} aria-hidden="true"/></button>}</div>;
 const previa=modelo&&<section className="panel"><div className="disparos-cabeca"><h3>Como o cliente vê</h3></div><PreviaWhatsapp modelo={modelo} variavel={variavel}/>{modelo.botoes.some(b=>b.tipo==='parar')&&<p className="disparos-ajuda" style={{marginTop:8}}>“Parar promoções” tira o contato da lista na hora, sem passar pela equipe.</p>}</section>;
 return <>
  <section className="panel disparos-nova-topo">
   <input id="disparos-nome" aria-label="Nome da campanha" className="field" maxLength={120} value={nome} disabled={!pode} onChange={e=>setNome(limparTextoOperacao(e.target.value,120))}/>
   <span className="flex-spacer" style={{flex:1}}/>
   <ol className="disparos-etapas" aria-label="Etapas">{ETAPAS.map((t,i)=><li key={t}><button type="button" className={'disparos-etapa'+(i<etapa?' feita':'')} aria-current={i===etapa?'step':undefined} onClick={()=>setEtapa(i)}><b>{i<etapa?'✓':i+1}</b>{t}</button></li>)}</ol>
  </section>
  {!pode&&<div className="disparos-faixa disparos-tinta-aviso"><TriangleAlert size={17} aria-hidden="true"/><span>Montar e enviar campanhas segue Configurações gerais › Editar no HUB. Você pode olhar, mas não salvar.</span></div>}
  {erro&&<div className="aviso" role="alert">{erro}</div>}

  {etapa===0&&<div className="disparos-colunas"><section className="panel disparos-form">
   <fieldset className="disparos-campo"><legend>Quem entra</legend><div className="disparos-opcoes">
    {opcao('base','clientes',filtros.base==='clientes','Clientes','já compraram no site',()=>mudarFiltros({base:'clientes'}))}
    {opcao('base','leads',filtros.base==='leads','Leads','conversaram e nunca compraram',()=>mudarFiltros({base:'leads'}))}
    {opcao('base','todos',filtros.base==='todos','Toda a base','clientes e leads',()=>mudarFiltros({base:'todos'}))}
   </div></fieldset>
   <fieldset className="disparos-campo"><legend>Última compra</legend><div className="disparos-opcoes">
    {opcao('ultima','qualquer',filtros.ultimaCompra==='qualquer','Qualquer data','',()=>mudarFiltros({ultimaCompra:'qualquer'}),'radio',filtros.base==='leads')}
    {opcao('ultima','natal_passado',filtros.ultimaCompra==='natal_passado','No Natal ou Réveillon passado','entrega entre 20/12 e 01/01',()=>mudarFiltros({ultimaCompra:'natal_passado'}),'radio',filtros.base==='leads')}
    {opcao('ultima','mais_90_dias',filtros.ultimaCompra==='mais_90_dias','Há mais de 90 dias','para reativar',()=>mudarFiltros({ultimaCompra:'mais_90_dias'}),'radio',filtros.base==='leads')}
    {opcao('ultima','ultimos_12_meses',filtros.ultimaCompra==='ultimos_12_meses','Nos últimos 12 meses','',()=>mudarFiltros({ultimaCompra:'ultimos_12_meses'}),'radio',filtros.base==='leads')}
   </div>{filtros.base==='leads'&&<p className="disparos-ajuda">Leads nunca compraram: este filtro não se aplica.</p>}</fieldset>
   <fieldset className="disparos-campo"><legend>Já comprou</legend><div className="disparos-opcoes">
    {PRODUTOS_FILTRO_DISPARO.map(p=>opcao('produto',p,filtros.produtos.includes(p),p,'',()=>mudarFiltros({produtos:filtros.produtos.includes(p)?filtros.produtos.filter(x=>x!==p):[...filtros.produtos,p]}),'checkbox',filtros.base==='leads'))}
   </div><p className="disparos-ajuda">Nenhum marcado: qualquer produto.</p></fieldset>
   <fieldset className="disparos-campo"><legend>Tipo de cliente</legend><div className="disparos-opcoes">
    {opcao('tipo','todos',filtros.tipo==='todos','Todos','',()=>mudarFiltros({tipo:'todos'}))}
    {opcao('tipo','pf',filtros.tipo==='pf','Pessoa física','',()=>mudarFiltros({tipo:'pf'}))}
    {opcao('tipo','pj',filtros.tipo==='pj','Empresas (CNPJ)','',()=>mudarFiltros({tipo:'pj'}))}
   </div></fieldset>
   {acimaDoInicial&&<div className="disparos-faixa disparos-tinta-aviso"><TriangleAlert size={16} aria-hidden="true"/><span>Regra da casa no começo: até {qtd(painel.regras.limiteInicial)} contatos por campanha. Este público tem {qtd(recebem)}. Restrinja os filtros ou divida em duas campanhas.</span></div>}
   {rodape}
  </section>{contagemPainel}</div>}

  {etapa===1&&<div className="disparos-colunas"><section className="panel disparos-form">
   <fieldset className="disparos-campo"><legend>Template de marketing aprovado</legend><div className="disparos-opcoes coluna">
    {painel.modelos.map(m=>{const util=m.categoria!=='MARKETING';return opcao('modelo',m.id,modeloId===m.id,m.nome,util?'Template de utilidade não pode levar promoção: a Meta pode bloquear o número.':m.corpo.slice(0,80)+'…',()=>{setModeloId(m.id);setTesteEm(null);},'radio',util);})}
   </div><p className="disparos-ajuda">Templates novos são criados em Templates e passam pela aprovação da Meta.</p></fieldset>
   {modelo&&modelo.variaveis>0&&<fieldset className="disparos-campo"><legend>Variável {'{{1}}'}</legend><div className="disparos-opcoes">
    {opcao('variavel','primeiro_nome',variavel==='primeiro_nome','Primeiro nome do contato','sem nome no cadastro, usa "tudo bem"',()=>{setVariavel('primeiro_nome');setTesteEm(null);})}
    {opcao('variavel','texto_fixo',variavel==='texto_fixo','Texto fixo: "tudo bem"','',()=>{setVariavel('texto_fixo');setTesteEm(null);})}
   </div></fieldset>}
   {modelo?.botoes.some(b=>b.tipo==='url')&&<div className="disparos-campo"><span className="rotulo">Marcação do link</span><code className="disparos-etiqueta" style={{overflowWrap:'anywhere'}}>{marcacaoCampanhaDisparo(nome)}</code><p className="disparos-ajuda">Entra sozinha no final variável do link do botão, para o pedido no site contar para esta campanha.</p></div>}
   <fieldset className="disparos-campo"><legend>Quando o cliente responder</legend><div className="disparos-opcoes">
    {opcao('quem','donatella',quem==='donatella','Donatella responde','sabe qual mensagem o cliente recebeu e chama a equipe quando precisa',()=>setQuem('donatella'))}
    {opcao('quem','comercial',quem==='comercial','Vai direto para o Comercial','fila humana, sem a Donatella',()=>setQuem('comercial'))}
   </div></fieldset>
   {modelo&&!modelo.botoes.some(b=>b.tipo==='parar')&&<div className="disparos-faixa disparos-tinta-aviso"><TriangleAlert size={16} aria-hidden="true"/><span>Este template não tem o botão “Parar promoções”. Sem ele, quem não quer mais receber tende a bloquear o número, o que derruba a qualidade.</span></div>}
   {rodape}
  </section>{previa}</div>}

  {etapa===2&&<div className="disparos-colunas"><section className="panel disparos-form">
   <fieldset className="disparos-campo"><legend>Quando</legend><div className="disparos-opcoes">
    {opcao('quando','agora',!agendar,'Enviar agora','começa assim que confirmar',()=>setAgendar(false))}
    {opcao('quando','agendar',agendar,'Agendar','',()=>setAgendar(true))}
   </div>{agendar&&<div className="disparos-em-linha"><input className="field" type="date" aria-label="Dia do envio" value={dia} disabled={!pode} onChange={e=>setDia(e.target.value)}/><input className="field" type="time" aria-label="Hora do envio" value={hora} disabled={!pode} onChange={e=>setHora(e.target.value)}/>{!inicioValido&&<span className="disparos-falha" style={{margin:0}}>Escolha um horário no futuro.</span>}</div>}</fieldset>
   <div className="disparos-campo"><label htmlFor="disparos-ritmo" className="rotulo">Ritmo: {ritmo} mensagens por minuto</label><input id="disparos-ritmo" className="disparos-ritmo" type="range" min={10} max={60} step={10} value={ritmo} disabled={!pode} onChange={e=>setRitmo(Number(e.target.value))}/><p className="disparos-ajuda">{qtd(recebem)} contatos levam cerca de {duracaoDisparo(recebem,ritmo)}. Mais devagar, as respostas chegam espalhadas e a equipe dá conta.</p></div>
   <div className="disparos-faixa disparos-tinta-roxo"><Clock size={16} aria-hidden="true"/><span>Regra da casa: {painel.regras.dias==='seg_sab'?'segunda a sábado':painel.regras.dias==='seg_sex'?'segunda a sexta':'todos os dias'}, das {painel.regras.inicio}h às {painel.regras.fim}h. Fora disso pausa e continua no próximo horário.</span></div>
   <div className={'disparos-faixa '+(livreHoje!==null&&recebem>livreHoje?'disparos-tinta-aviso':'disparos-tinta-ok')}><ShieldCheck size={16} aria-hidden="true"/><span>Sai pelo número da {painel.numero.nome}. {painel.numero.limiteDia===null?'A Meta não informou o limite do dia.':livreHoje!==null&&recebem>livreHoje?`Hoje ainda cabem ${qtd(livreHoje)} contatos; o resto vai amanhã.`:`Cabe no limite de hoje (${qtd(livreHoje??0)} livres).`} As respostas chegam no Chat como qualquer conversa.</span></div>
   <div className="disparos-campo"><span className="rotulo">Teste antes de enviar</span><div className="disparos-faixa-linha"><button type="button" className="btn" disabled={!pode||!modelo||ocupado} onClick={()=>void testar()}><FlaskConical size={15} aria-hidden="true"/>{testeEm?'Enviar de novo':'Enviar teste para o meu WhatsApp'}</button>{testeEm?<span className="disparos-situacao disparos-tinta-ok">Teste enviado às {quando(testeEm)}</span>:<span className="disparos-ajuda">Obrigatório antes de confirmar.</span>}</div></div>
   {rodape}
  </section>{previa}</div>}

  {etapa===3&&<section className="panel disparos-form">
   <div className="disparos-resumo">
    <div><span>Campanha</span><b>{nome.trim()||'Sem nome'}</b></div>
    <div><span>Recebem</span><b>{qtd(recebem)} contatos</b></div>
    <div><span>Template</span><b>{modelo?.nome??'Escolha um template'}</b></div>
    <div><span>Quando</span><b>{agendar?(inicio&&inicioValido?quando(inicio.toISOString()):'Horário inválido'):'Agora'}</b></div>
    <div><span>Ritmo</span><b>{ritmo} por minuto</b></div>
    <div><span>Respostas</span><b>{quem==='donatella'?'Donatella':'Comercial'}</b></div>
    <div><span>Custo estimado na Meta</span><b>{reais((recebem*CUSTO_REFERENCIA_MENSAGEM).toFixed(2))}</b></div>
    <div><span>Pedido conta se vier em até</span><b>{painel.regras.janelaPedidoDias} {painel.regras.janelaPedidoDias===1?'dia':'dias'}</b></div>
   </div>
   <div className="disparos-faixa disparos-tinta-aviso"><TriangleAlert size={16} aria-hidden="true"/><span>O custo é estimado (cerca de {CUSTO_REFERENCIA_MENSAGEM.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} por mensagem, valor de referência). A Meta cobra por mensagem de marketing entregue, pela tabela dela.</span></div>
   {!prontoPara[0]&&<div className="disparos-faixa disparos-tinta-perigo"><TriangleAlert size={16} aria-hidden="true"/><span>{recebem===0?'O público está vazio.':`O público passa do limite inicial de ${qtd(painel.regras.limiteInicial)} contatos.`}</span></div>}
   {!prontoPara[1]&&<div className="disparos-faixa disparos-tinta-perigo"><TriangleAlert size={16} aria-hidden="true"/><span>Falta escolher o template.</span></div>}
   {!testeEm&&<div className="disparos-faixa disparos-tinta-perigo"><FlaskConical size={16} aria-hidden="true"/><span>Falta enviar o teste para o seu WhatsApp (etapa Envio).</span></div>}
   <div className="disparos-campo"><label htmlFor="disparos-confirmacao" className="rotulo">Para confirmar, digite o número de contatos: {recebem}</label><input id="disparos-confirmacao" className="field" inputMode="numeric" style={{maxWidth:200}} value={confirmacao} disabled={!pode} onChange={e=>setConfirmacao(e.target.value.replace(/\D/g,'').slice(0,7))}/></div>
   <div className="disparos-rodape"><button type="button" className="btn" onClick={()=>setEtapa(2)}><ArrowLeft size={15} aria-hidden="true"/>Voltar</button><span className="flex-spacer"/><button type="button" className="btn" disabled={!pode||!modelo||ocupado} onClick={()=>void salvar(false)}><Save size={15} aria-hidden="true"/>Salvar rascunho</button><button type="button" className="btn primary" disabled={!podeConfirmar} onClick={()=>void salvar(true)}>{agendar?<CalendarClock size={15} aria-hidden="true"/>:<Send size={15} aria-hidden="true"/>}{agendar?'Agendar disparo':'Enviar agora'}</button></div>
  </section>}
 </>;
}
