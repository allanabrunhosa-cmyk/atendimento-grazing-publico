import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,CalendarClock,FileSpreadsheet,FlaskConical,Mail,Pencil,Save,Send,TriangleAlert,X} from 'lucide-react';
import {HORAS_TESTE_EMAIL,MODELOS_EMAIL,MOTIVOS_EXCLUSAO_EMAIL,assinaturaConteudoEmail,cabeNaCotaEmail,contatosEmail,pendenciasConteudoEmail,type CampanhaEmail,type ConferenciaEmail,type ConteudoEmail,type DiasEnvioEmail,type EntradaEmail,type ListaEmail,type PainelEmail,type TesteEmail} from '../../src/lib/atendimento/operacao-disparos-email';
import {ErroOperacao,limparTextoOperacao,mensagemErroOperacao,type ClienteOperacao} from './operacao-api';
import DisparosEmailEditor from './DisparosEmailEditor';
import DisparosEmailLista from './DisparosEmailLista';
import DisparosEmailPrevia from './DisparosEmailPrevia';
import {amanhaDezHoras,diaInput,qtd,quando} from './disparos-ui';

type Propriedades={cliente:ClienteOperacao;painel:PainelEmail;pode:boolean;falhar:(e:unknown)=>void;avisar:(s:string)=>void;salva:(id:string)=>void;campanha?:CampanhaEmail;sair?:()=>void};
const ETAPAS=['Público','E-mail','Envio','Revisar'] as const;
const VAZIO:ConteudoEmail={assunto:'',previa:'',modelo:'destaque',imagem:null,imagemDescricao:'',titulo:'',texto:'Oi, {{nome}}!\n\n',produtos:[],botaoTexto:'Ver no site',botaoLink:'https://grazingtable.com.br/'};
function inicioInicial(c?:CampanhaEmail){const d=c?.inicio&&Date.parse(c.inicio)>Date.now()?new Date(c.inicio):amanhaDezHoras();return {dia:diaInput(d),hora:`${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`};}

/** Monta uma campanha de e-mail; com `campanha`, edita um rascunho ou uma agendada. */
export default function DisparosEmailNova({cliente,painel,pode,falhar,avisar,salva,campanha,sair}:Propriedades){
 const [etapa,setEtapa]=useState(0),[nome,setNome]=useState(campanha?.nome??'Nova campanha'),[conteudo,setConteudo]=useState(campanha?.conteudo??VAZIO);
 const [entrada,setEntrada]=useState<EntradaEmail|null>(null),[conferencia,setConferencia]=useState<ConferenciaEmail|null>(null),[conferindo,setConferindo]=useState(false);
 const [agendar,setAgendar]=useState(true),[dia,setDia]=useState(()=>inicioInicial(campanha).dia),[hora,setHora]=useState(()=>inicioInicial(campanha).hora),[dias,setDias]=useState<DiasEnvioEmail>(campanha?.dias??3);
 const [testes,setTestes]=useState<TesteEmail[]>(painel.testes),[emailTeste,setEmailTeste]=useState(painel.regras.emailsEquipe[0]??''),[confirmacao,setConfirmacao]=useState(''),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 const id=useRef(campanha?.id??crypto.randomUUID()),chaves=useRef(new Map<string,string>());
 const leitura=useMemo(()=>entrada&&contatosEmail(entrada.linhas,entrada.colunas),[entrada]);
 const lista=useMemo<ListaEmail|null>(()=>entrada&&leitura?.contatos.length?{nome:entrada.nome,contatos:leitura.contatos,invalidos:leitura.invalidos.length,repetidos:leitura.repetidos}:null,[entrada,leitura]);
 useEffect(()=>{const c=new AbortController();queueMicrotask(()=>{if(c.signal.aborted)return;setConferencia(null);setConferindo(!!lista);if(!lista)return;cliente.conferirListaEmail(lista,c.signal).then(r=>{if(!c.signal.aborted)setConferencia(r);},e=>{if(!c.signal.aborted)falhar(e);}).finally(()=>{if(!c.signal.aborted)setConferindo(false);});});return()=>c.abort();},[cliente,lista,falhar]);
 const guardada=!!campanha&&!entrada,recebem=guardada?campanha.naFila:conferencia?.recebem??0,novos=guardada?0:conferencia?.novos??0;
 const livres=Math.max(0,painel.cota.limiteContatos-painel.cota.usados),cabe=cabeNaCotaEmail(painel.cota,novos);
 const pendencias=pendenciasConteudoEmail(conteudo),assinatura=useMemo(()=>assinaturaConteudoEmail(conteudo),[conteudo]);
 const mantido=useMemo(()=>campanha?.situacao==='agendada'&&assinaturaConteudoEmail(campanha.conteudo)===assinatura,[campanha,assinatura]);
 const teste=testes.find(t=>t.assinatura===assinatura&&Date.now()-Date.parse(t.em)<HORAS_TESTE_EMAIL*3600000),testado=!!teste||mantido;
 const inicio=agendar?new Date(`${dia}T${hora}:00`):null,inicioValido=!inicio||inicio.getTime()>Date.now()&&inicio.getTime()<=Date.now()+30*86400000;
 const temLista=guardada||!!lista,publicoPronto=recebem>0&&cabe&&(guardada||!!conferencia);
 const podeEnviar=pode&&painel.envio&&!!painel.regras.respostasPara&&publicoPronto&&!pendencias.length&&inicioValido&&testado&&!!nome.trim()&&Number(confirmacao)===recebem&&!ocupado;
 const mudarEntrada=(e:EntradaEmail|null)=>{setEntrada(e);setConfirmacao('');};
 function erroDe(e:unknown){if(e instanceof ErroOperacao&&e.codigo==='LOGIN')falhar(e);else setErro(mensagemErroOperacao(e));}
 function chave(dados:unknown){const k=JSON.stringify(dados);let v=chaves.current.get(k);if(!v){v=crypto.randomUUID();chaves.current.set(k,v);}return v;}
 async function testar(){setOcupado(true);setErro('');try{const t=await cliente.testarEmail({conteudo,campanha:nome.trim()||'Teste',email:emailTeste,idempotencia:crypto.randomUUID()});setTestes(v=>[t,...v]);avisar(`Teste enviado para ${t.email}.`);}catch(e){erroDe(e);}finally{setOcupado(false);}}
 async function salvar(enviar:boolean){
  setOcupado(true);setErro('');
  const dados={id:id.current,versao:campanha?.versao??null,nome:nome.trim(),conteudo,lista,inicio:inicio&&Number.isFinite(inicio.getTime())?inicio.toISOString():null,dias,enviar,confirmacao:enviar?Number(confirmacao):0};
  try{const r=await cliente.salvarCampanhaEmail({...dados,idempotencia:chave(dados)});avisar(r.situacao==='rascunho'?'Rascunho salvo.':r.situacao==='agendada'?'Campanha de e-mail agendada.':'O envio começou.');salva(r.id);}
  catch(e){erroDe(e);}finally{setOcupado(false);}
 }
 const rodape=<div className="disparos-rodape">{etapa>0&&<button type="button" className="btn" onClick={()=>setEtapa(e=>e-1)}><ArrowLeft size={15} aria-hidden="true"/>Voltar</button>}<span className="flex-spacer"/><button type="button" className="btn primary" onClick={()=>setEtapa(e=>e+1)}>Continuar<ArrowRight size={15} aria-hidden="true"/></button></div>;
 const falta=(t:string,onde:number)=><div key={t} className="disparos-faixa disparos-tinta-perigo"><TriangleAlert size={16} aria-hidden="true"/><span>{t}</span><span className="flex-spacer" style={{flex:1}}/><button type="button" className="btn" onClick={()=>setEtapa(onde)}>Ir para {ETAPAS[onde]}</button></div>;
 const previa=<DisparosEmailPrevia conteudo={conteudo} campanha={nome} remetente={painel.remetente}/>,exclusoes=guardada?campanha.exclusoes:conferencia?.exclusoes??[];
 const quandoTexto=!agendar?'Agora':inicioValido&&inicio?quando(inicio.toISOString()):'Horário inválido',porDia=Math.ceil(recebem/dias);
 return <>
  {campanha&&<div className="disparos-faixa disparos-tinta-roxo" role="status"><Pencil size={16} aria-hidden="true"/><span>Editando “{campanha.nome}”. Nada muda até você salvar.</span><span className="flex-spacer" style={{flex:1}}/>{sair&&<button type="button" className="btn" disabled={ocupado} onClick={sair}><X size={15} aria-hidden="true"/>Sair sem salvar</button>}</div>}
  <section className="panel disparos-nova-topo"><input aria-label="Nome da campanha" className="field" maxLength={120} value={nome} disabled={!pode} onChange={e=>setNome(limparTextoOperacao(e.target.value,120))}/><span style={{flex:1}}/><ol className="disparos-etapas" aria-label="Etapas">{ETAPAS.map((t,i)=><li key={t}><button type="button" className={'disparos-etapa'+(i<etapa?' feita':'')} aria-current={i===etapa?'step':undefined} onClick={()=>setEtapa(i)}><b>{i<etapa?'✓':i+1}</b>{t}</button></li>)}</ol></section>
  {!pode&&<div className="disparos-faixa disparos-tinta-aviso"><TriangleAlert size={17} aria-hidden="true"/><span>Montar e enviar campanhas segue Configurações gerais › Editar no HUB. Você pode olhar, mas não salvar.</span></div>}
  {erro&&<div className="aviso" role="alert">{erro}</div>}

  {etapa===0&&<div className="disparos-colunas"><section className="panel disparos-form">
   {campanha&&<div className={'disparos-faixa '+(guardada?'disparos-tinta-ok':'disparos-tinta-aviso')}><FileSpreadsheet size={16} aria-hidden="true"/><span>{guardada?`Fica a lista guardada${campanha.lista?` (${campanha.lista})`:''}. Para trocar, suba outra abaixo.`:`A lista nova substitui os ${qtd(campanha.naFila)} contatos guardados quando você salvar.`}</span></div>}
   <DisparosEmailLista entrada={entrada} mudar={mudarEntrada} leitura={leitura} conferencia={conferencia} pode={pode}/>
   {!cabe&&<div className="disparos-faixa disparos-tinta-aviso" role="alert"><TriangleAlert size={16} aria-hidden="true"/><span>No plano gratuito ainda cabem {qtd(livres)} contatos novos, e esta lista tem {qtd(novos)}. Tire {qtd(novos-livres)} para poder enviar.</span></div>}
   {rodape}
  </section><aside className="disparos-contagem" aria-live="polite" aria-busy={conferindo}><span className="apagado">Recebem esta campanha</span><span className="grande">{guardada||conferencia?`${qtd(recebem)} contatos`:lista?'Conferindo…':'—'}</span>{!temLista&&<span className="apagado">Suba a lista para contar.</span>}{exclusoes.length>0&&<ul>{exclusoes.map(x=><li key={x.motivo}><span>− {MOTIVOS_EXCLUSAO_EMAIL[x.motivo]}</span><b>{qtd(x.quantidade)}</b></li>)}</ul>}</aside></div>}

  {etapa===1&&<div className="disparos-colunas"><section className="panel disparos-form"><DisparosEmailEditor cliente={cliente} conteudo={conteudo} mudar={m=>setConteudo(c=>({...c,...m}))} produtos={painel.produtos} pode={pode}/>{rodape}</section>{previa}</div>}

  {etapa===2&&<div className="disparos-colunas"><section className="panel disparos-form">
   <fieldset className="disparos-campo"><legend>Quando</legend><div className="disparos-opcoes"><label className="disparos-opcao"><input type="radio" name="quando-email" checked={!agendar} disabled={!pode} onChange={()=>setAgendar(false)}/><span>Enviar agora<small>começa assim que confirmar</small></span></label><label className="disparos-opcao"><input type="radio" name="quando-email" checked={agendar} disabled={!pode} onChange={()=>setAgendar(true)}/><span>Agendar<small>até 30 dias à frente</small></span></label></div>
    {agendar&&<div className="disparos-em-linha"><input className="field" type="date" aria-label="Dia do envio" value={dia} disabled={!pode} onChange={e=>setDia(e.target.value)}/><input className="field" type="time" aria-label="Hora do envio" value={hora} disabled={!pode} onChange={e=>setHora(e.target.value)}/></div>}{!inicioValido&&<p className="disparos-falha" style={{margin:0}}>Escolha um horário no futuro, em até 30 dias.</p>}</fieldset>
   <fieldset className="disparos-campo"><legend>Dividir o envio</legend><div className="disparos-opcoes">{([1,2,3] as const).map(n=><label key={n} className="disparos-opcao"><input type="radio" name="dias-email" checked={dias===n} disabled={!pode} onChange={()=>setDias(n)}/><span>{n===1?'Tudo de uma vez':`Em ${n} dias`}<small>{recebem?`${n===1?'':'cerca de '}${qtd(Math.ceil(recebem/n))}${n===1?' contatos':' por dia'}`:'suba a lista para calcular'}</small></span></label>)}</div><p className="disparos-ajuda">Nas primeiras campanhas, prefira 3 dias: o Gmail desconfia de um endereço novo que envia muito de repente.</p></fieldset>
   <div className="disparos-campo"><span className="rotulo">Teste antes de enviar</span>{!painel.regras.emailsEquipe.length?<p className="disparos-ajuda">Cadastre o seu e-mail em Regras › E-mails da equipe. O teste só vai para esses endereços.</p>:<div className="disparos-faixa-linha">{painel.regras.emailsEquipe.length>1&&<select className="field" aria-label="E-mail que recebe o teste" style={{maxWidth:260}} value={emailTeste} disabled={!pode||ocupado} onChange={e=>setEmailTeste(e.target.value)}>{painel.regras.emailsEquipe.map(e=><option key={e}>{e}</option>)}</select>}<button type="button" className="btn" disabled={!pode||!painel.envio||ocupado||pendencias.length>0} onClick={()=>void testar()}><FlaskConical size={15} aria-hidden="true"/>{teste?'Enviar de novo':`Enviar teste${painel.regras.emailsEquipe.length===1?` para ${emailTeste}`:''}`}</button>{teste?<span className="disparos-situacao disparos-tinta-ok">Teste enviado {quando(teste.em)}</span>:<span className="disparos-ajuda">{pendencias.length?'Termine o e-mail para testar.':mantido?'O e-mail não mudou: o teste anterior vale.':'Obrigatório. Se mudar o e-mail, teste de novo.'}</span>}</div>}</div>
   <div className="disparos-faixa disparos-tinta-roxo"><Mail size={16} aria-hidden="true"/><span>{painel.remetente.endereco?`Sai de ${painel.remetente.endereco}.`:'O endereço de envio ainda não foi definido.'} {painel.regras.respostasPara?`As respostas chegam em ${painel.regras.respostasPara}, e não no Chat.`:'Falta escolher em Regras quem recebe as respostas.'}</span></div>
   {rodape}
  </section>{previa}</div>}

  {etapa===3&&<div className="disparos-colunas"><section className="panel disparos-form">
   <div className="disparos-resumo">{([['Campanha',nome.trim()||'Sem nome'],['Assunto',conteudo.assunto||'Falta escrever'],['Modelo',MODELOS_EMAIL[conteudo.modelo].nome],['Lista',guardada?campanha.lista??'Lista guardada':lista?.nome??'Falta subir a lista'],['Recebem',`${qtd(recebem)} contatos`],['Quando',quandoTexto],['Divisão',dias===1?'Tudo de uma vez':`${dias} dias, cerca de ${qtd(porDia)} por dia`],['Respostas para',painel.regras.respostasPara||'Falta escolher em Regras']] as const).map(([r,v])=><div key={r}><span>{r}</span><b>{v}</b></div>)}</div>
   {!temLista?falta('Falta subir a lista de contatos.',0):!cabe?falta('A lista passa dos contatos que cabem no plano gratuito.',0):!conferindo&&!recebem?falta('Ninguém da lista pode receber.',0):null}
   {pendencias.map(p=>falta(p,1))}
   {!inicioValido&&falta('O horário do envio já passou ou está longe demais.',2)}
   {!pendencias.length&&!testado&&falta('Falta enviar o teste deste e-mail para a equipe.',2)}
   <div className="disparos-campo"><label htmlFor="email-confirmacao" className="rotulo">Para confirmar, digite o número de contatos: {recebem}</label><input id="email-confirmacao" className="field" inputMode="numeric" style={{maxWidth:200}} value={confirmacao} disabled={!pode} onChange={e=>setConfirmacao(e.target.value.replace(/\D/g,'').slice(0,7))}/></div>
   <div className="disparos-rodape"><button type="button" className="btn" onClick={()=>setEtapa(2)}><ArrowLeft size={15} aria-hidden="true"/>Voltar</button><span className="flex-spacer"/><button type="button" className="btn" disabled={!pode||!temLista||!nome.trim()||ocupado} onClick={()=>void salvar(false)}><Save size={15} aria-hidden="true"/>{campanha?.situacao==='agendada'?'Tirar da agenda e salvar rascunho':'Salvar rascunho'}</button><button type="button" className="btn primary" disabled={!podeEnviar} onClick={()=>void salvar(true)}>{agendar?<CalendarClock size={15} aria-hidden="true"/>:<Send size={15} aria-hidden="true"/>}{agendar?'Agendar envio':'Enviar agora'}</button></div>
  </section>{previa}</div>}
 </>;
}
