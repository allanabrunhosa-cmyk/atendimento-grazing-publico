import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,CalendarClock,Clock,FileSpreadsheet,FlaskConical,Link2,Pencil,Reply,Save,Send,ShieldCheck,TriangleAlert,X} from 'lucide-react';
import {MOTIVOS_EXCLUSAO,capacidadeHojeDisparo,contatosListaDisparo,duracaoDisparo,marcacaoCampanhaDisparo,mesmaMensagemDisparo,type CampanhaDisparo,type ConferenciaListaDisparo,type ListaDisparo,type ModeloDisparo,type NovaCampanhaDisparo,type PainelDisparos,type QuemRespondeDisparo} from '../../src/lib/atendimento/operacao-disparos';
import {ErroOperacao,limparTextoOperacao,mensagemErroOperacao,type ClienteOperacao} from './operacao-api';
import DisparosLista,{type EntradaListaDisparo} from './DisparosLista';
import DisparosTeste,{testeDoModelo} from './DisparosTeste';
import {CUSTO_REFERENCIA_MENSAGEM,amanhaDezHoras,diaInput,qtd,quando,reais} from './disparos-ui';

/** Com campanha, edita um rascunho ou uma campanha agendada; sem, monta uma nova. */
type Propriedades={cliente:ClienteOperacao;painel:PainelDisparos;pode:boolean;falhar:(e:unknown)=>void;avisar:(s:string)=>void;criada:(id:string)=>void;campanha?:CampanhaDisparo;sair?:()=>void};
const ETAPAS=['Público','Mensagem','Envio','Revisar'] as const;
const RITMOS=[10,20,30,40,50,60];
const NOME_EXEMPLO='Marina';
/** Resumo curto da lista para a chave de idempotência, sem guardar a lista inteira como chave. */
function assinaturaLista(l:ListaDisparo|null){if(!l)return '';let h=2166136261;for(const c of l.contatos)for(const ch of c.telefone+c.nome+'|'){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return `${l.nome}:${l.contatos.length}:${l.invalidos}:${l.repetidos}:${(h>>>0).toString(36)}`;}

/** Prévia como o cliente vê no WhatsApp, com a variável destacada. */
export function PreviaWhatsapp({modelo,variavel}:{modelo:ModeloDisparo;variavel:NovaCampanhaDisparo['variavel']}){
 const [antes,...resto]=modelo.corpo.split('{{1}}');
 return <div className="disparos-whats" aria-label="Prévia da mensagem no WhatsApp">
  <div className="disparos-whats-msg">{modelo.imagem&&<div className="disparos-whats-img">IMAGEM DO TEMPLATE</div>}{antes}{resto.length>0&&<><span className="disparos-variavel">{variavel==='primeiro_nome'?NOME_EXEMPLO:'tudo bem'}</span>{resto.join('{{1}}')}</>}<div className="disparos-whats-hora">10:00</div></div>
  {modelo.botoes.map(b=><div key={b.texto} className="disparos-whats-botao">{b.tipo==='url'?<Link2 size={14} aria-hidden="true"/>:<Reply size={14} aria-hidden="true"/>}{b.texto}</div>)}
 </div>;
}

/** Dia e hora em que a campanha editada vai começar; sem horário futuro, amanhã às 10h. */
function inicioInicial(c:CampanhaDisparo|undefined){
 const d=c?.inicio&&Date.parse(c.inicio)>Date.now()?new Date(c.inicio):amanhaDezHoras();
 return {dia:diaInput(d),hora:`${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`};
}

export default function DisparosNova({cliente,painel,pode,falhar,avisar,criada,campanha,sair}:Propriedades){
 const marketing=painel.modelos.filter(m=>m.categoria==='MARKETING');
 const [etapa,setEtapa]=useState(0),[nome,setNome]=useState(campanha?.nome??'Nova campanha'),[entrada,setEntrada]=useState<EntradaListaDisparo|null>(null);
 const [conferencia,setConferencia]=useState<ConferenciaListaDisparo|null>(null),[conferindo,setConferindo]=useState(false);
 const [modeloId,setModeloId]=useState(()=>marketing.find(m=>m.id===campanha?.modeloId)?.id??marketing[0]?.id??''),[variavel,setVariavel]=useState<NovaCampanhaDisparo['variavel']>(campanha?.variavel??'primeiro_nome'),[quem,setQuem]=useState<QuemRespondeDisparo>(campanha?.quemResponde??'donatella');
 const [agendar,setAgendar]=useState(true),[dia,setDia]=useState(()=>inicioInicial(campanha).dia),[hora,setHora]=useState(()=>inicioInicial(campanha).hora),[ritmo,setRitmo]=useState(campanha&&RITMOS.includes(campanha.ritmo)?campanha.ritmo:RITMOS.includes(painel.regras.ritmo)?painel.regras.ritmo:30);
 const [testeLocal,setTesteEm]=useState<string|null>(null),[confirmacao,setConfirmacao]=useState(''),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 const id=useRef(campanha?.id??crypto.randomUUID()),idempotencia=useRef(new Map<string,string>());
 // Na edição, sem lista nova ficam os contatos já conferidos e guardados na campanha.
 const guardada=!!campanha&&!entrada;
 const leitura=useMemo(()=>entrada&&contatosListaDisparo(entrada.linhas,entrada.colunas),[entrada]);
 const lista=useMemo<ListaDisparo|null>(()=>entrada&&leitura&&leitura.contatos.length?{nome:entrada.nome,contatos:leitura.contatos,invalidos:leitura.invalidos.length,repetidos:leitura.repetidos}:null,[entrada,leitura]);
 const assinatura=useMemo(()=>assinaturaLista(lista),[lista]);
 // O servidor confere a lista (descadastros, pedidos, orçamentos) cada vez que ela muda.
 useEffect(()=>{const c=new AbortController();queueMicrotask(()=>{if(c.signal.aborted)return;setConferencia(null);if(!lista)return;setConferindo(true);cliente.conferirListaDisparo(lista,c.signal).then(r=>{if(!c.signal.aborted)setConferencia(r);},e=>{if(!c.signal.aborted)falhar(e);}).finally(()=>{if(!c.signal.aborted)setConferindo(false);});});return()=>c.abort();},[cliente,lista,falhar]);
 const modelo=marketing.find(m=>m.id===modeloId),recebem=guardada?campanha.naFila:conferencia?.recebem??0,testeEm=testeDoModelo(painel,modelo?.id,testeLocal);
 // Agendada que manteve template e variável: o teste feito ao agendar continua valendo.
 const testeMantido=!!campanha&&!!modelo&&mesmaMensagemDisparo(campanha,modelo.id,variavel),testado=!!testeEm||testeMantido;
 const inicio=agendar?new Date(`${dia}T${hora}:00`):null,inicioValido=!agendar||!!inicio&&Number.isFinite(inicio.getTime())&&inicio.getTime()>Date.now();
 const acimaDoInicial=recebem>painel.regras.limiteInicial;
 const livreHoje=Math.max(0,capacidadeHojeDisparo(painel.numero.limiteDia)-painel.numero.usadosHoje);
 const temLista=guardada||!!lista,prontoPara=[(guardada||!!conferencia)&&recebem>0&&!acimaDoInicial,!!modelo,inicioValido&&testado];
 const podeConfirmar=pode&&prontoPara.every(Boolean)&&Number(confirmacao)===recebem&&!!nome.trim()&&!ocupado;
 const mudarEntrada=(e:EntradaListaDisparo|null)=>{setEntrada(e);setConfirmacao('');};
 function chave(tipo:string){const k=tipo+JSON.stringify({nome,assinatura,modeloId,variavel,quem,agendar,dia,hora,ritmo});let v=idempotencia.current.get(k);if(!v){v=crypto.randomUUID();idempotencia.current.set(k,v);}return v;}
 function erroDe(e:unknown){if(e instanceof ErroOperacao&&e.codigo==='LOGIN'){falhar(e);return;}setErro(mensagemErroOperacao(e));}
 async function salvar(enviar:boolean){
  if(!modelo||!pode||!temLista)return;setOcupado(true);setErro('');
  const base={id:id.current,nome:nome.trim(),modeloId:modelo.id,variavel,quemResponde:quem,inicio:inicio?inicio.toISOString():null,ritmo,enviar,confirmacao:enviar?Number(confirmacao):0,idempotencia:chave(enviar?'enviar':'rascunho')};
  try{
   const r=campanha?await cliente.editarCampanhaDisparo({...base,versao:campanha.versao,lista}):lista?await cliente.salvarCampanhaDisparo({...base,lista}):null;if(!r)return;
   avisar(r.situacao==='rascunho'?(campanha?.situacao==='agendada'?'A campanha saiu da agenda e voltou a rascunho.':'Rascunho salvo.'):r.situacao==='agendada'?(campanha?'Campanha alterada e agendada.':'Disparo agendado.'):'Disparo começou.');criada(r.id);
  }
  catch(e){erroDe(e);}finally{setOcupado(false);}
 }
 const opcao=(nomeGrupo:string,valor:string,marcado:boolean,rotulo:string,ajuda:string,mudar:()=>void,tipo:'radio'|'checkbox'='radio',desligado=false)=><label key={valor} className="disparos-opcao"><input type={tipo} name={nomeGrupo} value={valor} checked={marcado} disabled={desligado||!pode} onChange={mudar}/><span>{rotulo}{ajuda&&<small>{ajuda}</small>}</span></label>;
 const contagemPainel=<aside className="disparos-contagem" aria-live="polite" aria-busy={conferindo}>
  <span className="apagado">Recebem esta campanha</span>
  <span className="grande">{guardada||conferencia?`${qtd(recebem)} contatos`:lista?'Conferindo…':'—'}</span>
  {guardada?<span className="apagado">lista guardada na campanha</span>:conferencia?<span className="apagado">de {qtd(conferencia.linhas)} {conferencia.linhas===1?'linha':'linhas'} da lista</span>:!lista&&<span className="apagado">Suba a lista para contar.</span>}
  {(()=>{const exclusoes=guardada?campanha.exclusoes:conferencia?.exclusoes??[];return exclusoes.length>0&&<ul>{exclusoes.map(x=><li key={x.motivo}><span>− {MOTIVOS_EXCLUSAO[x.motivo]}</span><b>{qtd(x.quantidade)}</b></li>)}</ul>;})()}
  <span className="apagado" style={{marginTop:10,fontSize:12}}>As regras da casa são conferidas de novo na hora de enviar.</span>
 </aside>;
 const rodape=<div className="disparos-rodape">{etapa>0&&<button type="button" className="btn" onClick={()=>setEtapa(e=>e-1)}><ArrowLeft size={15} aria-hidden="true"/>Voltar</button>}<span className="flex-spacer"/>{etapa<3&&<button type="button" className="btn primary" onClick={()=>setEtapa(e=>e+1)}>Continuar<ArrowRight size={15} aria-hidden="true"/></button>}</div>;
 const previa=modelo&&<section className="panel"><div className="disparos-cabeca"><h3>Como o cliente vê</h3></div><PreviaWhatsapp modelo={modelo} variavel={variavel}/>{modelo.botoes.some(b=>b.tipo==='parar')&&<p className="disparos-ajuda" style={{marginTop:8}}>“Parar promoções” tira o contato da lista na hora, sem passar pela equipe.</p>}</section>;
 return <>
  {campanha&&<div className="disparos-faixa disparos-tinta-roxo" role="status"><Pencil size={16} aria-hidden="true"/><span>Editando {campanha.situacao==='agendada'?'a campanha agendada':'o rascunho'} “{campanha.nome}”. Nada muda até você salvar{campanha.situacao==='agendada'&&campanha.inicio?`, e ela continua marcada para ${quando(campanha.inicio)} enquanto isso`:''}.</span><span className="flex-spacer"/>{sair&&<button type="button" className="btn" disabled={ocupado} onClick={sair}><X size={15} aria-hidden="true"/>Sair sem salvar</button>}</div>}
  <section className="panel disparos-nova-topo">
   <input id="disparos-nome" aria-label="Nome da campanha" className="field" maxLength={120} value={nome} disabled={!pode} onChange={e=>setNome(limparTextoOperacao(e.target.value,120))}/>
   <span className="flex-spacer" style={{flex:1}}/>
   <ol className="disparos-etapas" aria-label="Etapas">{ETAPAS.map((t,i)=><li key={t}><button type="button" className={'disparos-etapa'+(i<etapa?' feita':'')} aria-current={i===etapa?'step':undefined} onClick={()=>setEtapa(i)}><b>{i<etapa?'✓':i+1}</b>{t}</button></li>)}</ol>
  </section>
  {!pode&&<div className="disparos-faixa disparos-tinta-aviso"><TriangleAlert size={17} aria-hidden="true"/><span>Montar e enviar campanhas segue Configurações gerais › Editar no HUB. Você pode olhar, mas não salvar.</span></div>}
  {erro&&<div className="aviso" role="alert">{erro}</div>}

  {etapa===0&&<div className="disparos-colunas"><section className="panel disparos-form">
   {campanha&&(guardada?<div className="disparos-faixa disparos-tinta-ok"><FileSpreadsheet size={16} aria-hidden="true"/><span>Fica a lista guardada{campanha.lista?` (${campanha.lista})`:''}: {qtd(campanha.naFila)} contatos já conferidos. Para trocar, suba outra lista abaixo.</span></div>
    :<div className="disparos-faixa disparos-tinta-aviso"><FileSpreadsheet size={16} aria-hidden="true"/><span>A lista nova substitui os {qtd(campanha.naFila)} contatos guardados quando você salvar.</span><span className="flex-spacer"/><button type="button" className="btn" disabled={!pode} onClick={()=>mudarEntrada(null)}>Manter a lista guardada</button></div>)}
   <DisparosLista entrada={entrada} mudar={mudarEntrada} leitura={leitura} conferencia={conferencia} pode={pode}/>
   {acimaDoInicial&&<div className="disparos-faixa disparos-tinta-aviso"><TriangleAlert size={16} aria-hidden="true"/><span>Regra da casa no começo: até {qtd(painel.regras.limiteInicial)} contatos por campanha. Esta lista tem {qtd(recebem)}. Divida em duas campanhas.</span></div>}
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
    {opcao('quem','comercial',quem==='comercial','Vai direto para o Comercial','ainda não disponível: por enquanto a Donatella responde e chama a equipe',()=>setQuem('comercial'),'radio',true)}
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
   <div className={'disparos-faixa '+(recebem>livreHoje?'disparos-tinta-aviso':'disparos-tinta-ok')}><ShieldCheck size={16} aria-hidden="true"/><span>Sai pelo número da {painel.numero.nome}. {recebem>livreHoje?`Hoje ainda cabem ${qtd(livreHoje)} contatos; o resto vai no próximo dia.`:`Cabe no limite de hoje (${qtd(livreHoje)} livres).`}{painel.numero.limiteDia===null?` Sem o limite informado pela Meta, o envio usa no máximo ${qtd(capacidadeHojeDisparo(null))} por dia.`:''} As respostas chegam no Chat como qualquer conversa.</span></div>
   {testeMantido&&!testeEm&&<div className="disparos-faixa disparos-tinta-ok"><FlaskConical size={16} aria-hidden="true"/><span>O template e a variável não mudaram: o teste feito ao agendar continua valendo. Se trocar o template, o teste é pedido de novo.</span></div>}
   <DisparosTeste cliente={cliente} painel={painel} modeloId={modelo?.id??null} variavel={variavel} pode={pode} testeEm={testeEm} testado={setTesteEm} falhar={erroDe} avisar={avisar} opcional={testeMantido}/>
   {rodape}
  </section>{previa}</div>}

  {etapa===3&&<section className="panel disparos-form">
   <div className="disparos-resumo">
    <div><span>Campanha</span><b>{nome.trim()||'Sem nome'}</b></div>
    <div><span>Lista</span><b>{guardada?`${campanha.lista??'Lista guardada'} (mantida)`:lista?.nome??'Falta subir a lista'}</b></div>
    <div><span>Recebem</span><b>{qtd(recebem)} contatos</b></div>
    <div><span>Template</span><b>{modelo?.nome??'Escolha um template'}</b></div>
    <div><span>Quando</span><b>{agendar?(inicio&&inicioValido?quando(inicio.toISOString()):'Horário inválido'):'Agora'}</b></div>
    <div><span>Ritmo</span><b>{ritmo} por minuto</b></div>
    <div><span>Respostas</span><b>{quem==='donatella'?'Donatella':'Comercial'}</b></div>
    <div><span>Custo estimado na Meta</span><b>{reais((recebem*CUSTO_REFERENCIA_MENSAGEM).toFixed(2))}</b></div>
    <div><span>Pedido conta se vier em até</span><b>{painel.regras.janelaPedidoDias} {painel.regras.janelaPedidoDias===1?'dia':'dias'}</b></div>
   </div>
   <div className="disparos-faixa disparos-tinta-aviso"><TriangleAlert size={16} aria-hidden="true"/><span>O custo é estimado (cerca de {CUSTO_REFERENCIA_MENSAGEM.toLocaleString('pt-BR',{style:'currency',currency:'BRL'})} por mensagem, valor de referência). A Meta cobra por mensagem de marketing entregue, pela tabela dela.</span></div>
   {!prontoPara[0]&&<div className="disparos-faixa disparos-tinta-perigo"><TriangleAlert size={16} aria-hidden="true"/><span>{!temLista?'Falta subir a lista de contatos (etapa Público).':recebem===0?'Ninguém da lista pode receber.':`A lista passa do limite inicial de ${qtd(painel.regras.limiteInicial)} contatos.`}</span></div>}
   {!prontoPara[1]&&<div className="disparos-faixa disparos-tinta-perigo"><TriangleAlert size={16} aria-hidden="true"/><span>Falta escolher o template.</span></div>}
   {painel.envio?<>
    {!testado&&<div className="disparos-faixa disparos-tinta-perigo"><FlaskConical size={16} aria-hidden="true"/><span>{campanha?.situacao==='agendada'?'Você trocou o template ou a variável: envie o teste de novo para um número da equipe (etapa Envio).':'Falta enviar o teste para um número da equipe (etapa Envio).'}</span></div>}
    <div className="disparos-campo"><label htmlFor="disparos-confirmacao" className="rotulo">Para confirmar, digite o número de contatos: {recebem}</label><input id="disparos-confirmacao" className="field" inputMode="numeric" style={{maxWidth:200}} value={confirmacao} disabled={!pode} onChange={e=>setConfirmacao(e.target.value.replace(/\D/g,'').slice(0,7))}/></div>
   </>:<div className="disparos-faixa disparos-tinta-roxo"><Save size={16} aria-hidden="true"/><span>O envio ainda não está ligado. Salve como rascunho: a lista conferida e as escolhas ficam guardadas para quando o envio entrar.</span></div>}
   <div className="disparos-rodape"><button type="button" className="btn" onClick={()=>setEtapa(2)}><ArrowLeft size={15} aria-hidden="true"/>Voltar</button><span className="flex-spacer"/><button type="button" className="btn" disabled={!pode||!modelo||!temLista||ocupado} title={campanha?.situacao==='agendada'?'Tira a campanha da agenda e guarda as alterações como rascunho.':undefined} onClick={()=>void salvar(false)}><Save size={15} aria-hidden="true"/>{campanha?.situacao==='agendada'?'Tirar da agenda e salvar rascunho':'Salvar rascunho'}</button>{painel.envio&&<button type="button" className="btn primary" disabled={!podeConfirmar} onClick={()=>void salvar(true)}>{agendar?<CalendarClock size={15} aria-hidden="true"/>:<Send size={15} aria-hidden="true"/>}{agendar?(campanha?.situacao==='agendada'?'Salvar e manter agendada':'Agendar disparo'):'Enviar agora'}</button>}</div>
  </section>}
 </>;
}
