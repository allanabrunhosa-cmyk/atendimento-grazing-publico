import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {BookOpen,ChevronDown,CircleCheck,ExternalLink,Info,MessageCircleQuestion,RefreshCw,TriangleAlert} from 'lucide-react';
import type {CandidatoConhecimento} from '../../src/lib/atendimento/duvidas-aprendizagem';
import {limparTextoOperacao,mensagemErroOperacao,type CasoDuvidaPainel as CasoDuvida,type ClienteOperacao,type MensagemOperacao,type SessaoOperacao} from './operacao-api';
import {ROTULO_SITUACAO,VALIDADE_PADRAO_MS,categoriaDaDuvida,esperaResposta,grupoDuvida,propostaDaEquipe,guardadoDaDuvida,parecidoNoConhecimento,perguntaLimpa,primeiraMaiuscula,respostaLimpa,respostaTrivial,situacaoConhecimento,temDadosPessoais,temaDaDuvida,validadeSugerida,versaoAtual,type GrupoDuvida} from './area-donatella-dados';

type Props={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void;alteracoes?:(id:string,ativo:boolean)=>void;conhecimento:CandidatoConhecimento[]|null;aoMudar:()=>void;abrirConversa?:(conversaId:string)=>void};
type Comum=Omit<Props,'conhecimento'|'aoMudar'>&{candidatos:CandidatoConhecimento[];agora:number;concluir:(mensagem:string)=>Promise<void>;recarregar:()=>void};

const paraDia=(d:Date)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
/** "Vale até 31/12" inclui o dia todo: a vigência termina no começo do dia seguinte. */
const fimDoDia=(s:string)=>{const m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/);return m?new Date(Number(m[1]),Number(m[2])-1,Number(m[3])+1):null;};
const diaBR=(d:Date)=>d.toLocaleDateString('pt-BR');
function quando(iso:string,agora:number){
 const ms=agora-Date.parse(iso);if(!Number.isFinite(ms))return '';
 const min=Math.round(ms/60000);if(min<1)return 'agora';if(min<60)return `há ${min} min`;
 const h=Math.round(min/60);if(h<24)return `há ${h} h`;
 const d=new Date(iso);return `${d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})} às ${d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}`;
}

/** Dúvidas da Donatella: responder e ensinar no mesmo lugar. Escopo, assunto e
 * validade do que fica guardado são decididos pela tela (area-donatella-dados). */
export default function DuvidasArea({conhecimento,aoMudar,...p}:Props){
 const {cliente,falhar}=p;
 const [feito,setFeito]=useState(''),feitoRef=useRef<HTMLParagraphElement>(null);
 const [casos,setCasos]=useState<CasoDuvida[]|null>(null),[esperam,setEsperam]=useState<Set<string>|null>(null),[agora,setAgora]=useState(()=>Date.now()),[aberta,setAberta]=useState<string|null>(null),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 const atualizar=useCallback(async()=>{setOcupado(true);setErro('');try{
  // A faixa do Chat diz quais conversas a Donatella está segurando à espera de uma resposta.
  const [lista,faixa]=await Promise.all([cliente.duvidas(),cliente.chamados().catch(()=>null)]);
  setAgora(Date.now());setCasos(lista);setEsperam(faixa?new Set(faixa.duvidas.map(d=>d.conversaId)):null);
 }catch(e){setErro(mensagemErroOperacao(e));falhar(e);}finally{setOcupado(false);}},[cliente,falhar]);
 useEffect(()=>{let vivo=true;queueMicrotask(()=>{if(vivo)void atualizar();});return()=>{vivo=false;};},[atualizar]);
 const grupos=useMemo(()=>{
  const g:Record<GrupoDuvida,CasoDuvida[]>={esperando:[],respondida:[],antiga:[],fechada:[]};
  for(const c of casos??[])g[grupoDuvida(c,agora)].push(c);
  const t=(s:string|undefined)=>Date.parse(s??'')||0;
  g.esperando.sort((a,b)=>t(a.criadaEm)-t(b.criadaEm));g.antiga.sort((a,b)=>t(b.criadaEm)-t(a.criadaEm));
  // A equipe já respondeu o cliente: o painel propõe guardar a resposta dela, antes do resto.
  const paraGuardar=[...g.esperando,...g.antiga].filter(c=>propostaDaEquipe(c,agora,esperam)).sort((a,b)=>t(b.criadaEm)-t(a.criadaEm));
  const proposta=new Set(paraGuardar.map(c=>c.id));g.antiga=g.antiga.filter(c=>!proposta.has(c.id));
  // Com a equipe já na conversa, a dúvida não espera ninguém: sai do topo e fica para ensinar.
  const comEquipe=g.esperando.filter(c=>!esperaResposta(c,agora,esperam)&&!proposta.has(c.id));g.esperando=g.esperando.filter(c=>esperaResposta(c,agora,esperam));
  g.respondida.sort((a,b)=>t(b.resposta?.recebidaEm??b.criadaEm)-t(a.resposta?.recebidaEm??a.criadaEm));
  return {...g,comEquipe,paraGuardar};
 },[casos,agora,esperam]);
 const candidatos=useMemo(()=>conhecimento??[],[conhecimento]);
 const semGuardar=grupos.respondida.filter(c=>!guardadoDaDuvida(c,candidatos)).length;
 // O aviso fica dentro da aba, perto da lista: o aviso geral do topo some quando a lista está rolada.
 async function concluir(mensagem:string){setAberta(null);setFeito(mensagem);await atualizar();aoMudar();}
 useEffect(()=>{if(feito)feitoRef.current?.scrollIntoView?.({block:'nearest',behavior:'smooth'});},[feito]);
 const comum:Comum={...p,candidatos,agora,concluir,recarregar:()=>{void atualizar();aoMudar();}};
 const lista=(itens:CasoDuvida[],grupo?:GrupoDuvida)=><ul className="donatella-duvidas-lista">{itens.map(c=><ItemDuvida key={c.id} {...comum} caso={c} grupo={grupo??grupoDuvida(c,agora)} esperando={!!esperam?.has(c.conversaId)} aberta={aberta===c.id} alternar={()=>{setFeito('');setAberta(aberta===c.id?null:c.id);}}/>)}</ul>;

 if(casos===null)return <section className="panel"><p role={erro?'alert':'status'}>{erro?'Não deu para carregar as dúvidas: '+erro:ocupado?'Conferindo as dúvidas…':'Dúvidas ainda não consultadas.'}</p><button type="button" className="btn" onClick={()=>void atualizar()}>Consultar de novo</button></section>;
 return <div className="donatella-duvidas">
  <div className="donatella-duvidas-topo"><p className="donatella-intro">Quando a Donatella não sabe responder, ela pergunta aqui. Passe a informação do seu jeito: ela responde o cliente com as palavras dela e guarda para usar com os próximos.</p><button type="button" className="btn icon" aria-label="Atualizar dúvidas" disabled={ocupado} onClick={()=>void atualizar()}><RefreshCw size={17}/></button></div>
  {feito&&<p ref={feitoRef} className="donatella-tudo-certo donatella-feito" role="status"><CircleCheck size={18} aria-hidden="true"/>{feito}</p>}
  <section className="panel donatella-duvidas-esperando" aria-label="Esperando você">
   <div className="donatella-secao-titulo"><MessageCircleQuestion size={18} aria-hidden="true"/><h2>Esperando você · {grupos.esperando.length}</h2></div>
   {grupos.esperando.length?lista(grupos.esperando,'esperando'):<p className="donatella-tudo-certo"><CircleCheck size={18} aria-hidden="true"/>Nenhuma dúvida esperando agora.</p>}
  </section>
  {grupos.paraGuardar.length>0&&<section className="panel donatella-duvidas-guardar" aria-label="A equipe já respondeu">
   <div className="donatella-secao-titulo"><BookOpen size={18} aria-hidden="true"/><h2>A equipe já respondeu · {grupos.paraGuardar.length}</h2></div>
   <p className="muted">A resposta da equipe já vem preenchida. Confira, tire o que for só daquele cliente e guarde: a Donatella aprende para os próximos.</p>
   {lista(grupos.paraGuardar)}
  </section>}
  {grupos.comEquipe.length>0&&<details className="panel donatella-duvidas-grupo"><summary><span><strong>Com a equipe · {grupos.comEquipe.length}</strong><small className="muted">A equipe já está na conversa com o cliente. Responda só se quiser ensinar a Donatella.</small></span><ChevronDown size={17} aria-hidden="true"/></summary>{lista(grupos.comEquipe,'esperando')}</details>}
  {grupos.respondida.length>0&&<details className="panel donatella-duvidas-grupo"><summary><span><strong>Respondidas · {grupos.respondida.length}</strong><small className="muted">{semGuardar?`${semGuardar} ainda sem guardar. Abra para ensinar a Donatella.`:'Todas já viraram conhecimento.'}</small></span><ChevronDown size={17} aria-hidden="true"/></summary>{lista(grupos.respondida,'respondida')}</details>}
  {grupos.antiga.length>0&&<details className="panel donatella-duvidas-grupo"><summary><span><strong>Mais antigas · {grupos.antiga.length}</strong><small className="muted">Mais de 24 h sem resposta: o cliente não recebe nada por aqui. Responda só para ensinar a Donatella.</small></span><ChevronDown size={17} aria-hidden="true"/></summary>{lista(grupos.antiga,'antiga')}</details>}
 </div>;
}

function ItemDuvida(props:Comum&{caso:CasoDuvida;grupo:GrupoDuvida;esperando:boolean;aberta:boolean;alternar:()=>void}){
 const {caso,grupo,esperando,aberta,alternar,agora,candidatos}=props;
 const guardado=guardadoDaDuvida(caso,candidatos),v=guardado&&versaoAtual(guardado),situ=v?situacaoConhecimento(v,agora):null;
 const equipeRespondeu=!!caso.respostaEquipe&&!caso.resposta&&!esperando&&grupo!=='respondida';
 const [rotulo,tipo]=equipeRespondeu?['Equipe respondeu','equipe_respondeu']:grupo==='esperando'?(esperando?['Cliente esperando','espera']:['Com a equipe','equipe']):grupo==='antiga'?['Mais de 24 h','antiga']:situ?[ROTULO_SITUACAO[situ]==='Em uso'?'Guardado':ROTULO_SITUACAO[situ],situ]:['Não guardado','nao_guardado'];
 return <li className={'donatella-item donatella-duvida'+(aberta?' aberto':'')}>
  <button type="button" className="donatella-item-cabeca" aria-expanded={aberta} onClick={alternar}><span><strong>“{caso.pergunta}”</strong><small className="muted">{quando(caso.criadaEm,agora)} · {caso.codigo}</small></span><span className="donatella-situacao" data-situacao={tipo}>{rotulo}</span><ChevronDown size={17} aria-hidden="true"/></button>
  {aberta&&<div className="donatella-item-corpo"><ResponderDuvida {...props}/></div>}
 </li>;
}

function ResponderDuvida({caso,grupo,esperando,cliente,sessao,falhar,alteracoes,candidatos,agora,concluir,recarregar,abrirConversa}:Comum&{caso:CasoDuvida;grupo:GrupoDuvida;esperando:boolean}){
 const permissoes=sessao.usuario.permissoes,podeResponder=permissoes.includes('duvidas.adicionar'),podeDescartar=permissoes.includes('duvidas.editar'),podeGuardar=permissoes.includes('conhecimento.adicionar'),podeAprovar=permissoes.includes('conhecimento.editar');
 const respondida=!!caso.resposta,guardadoAntes=guardadoDaDuvida(caso,candidatos),versaoGuardada=guardadoAntes&&versaoAtual(guardadoAntes);
 // A equipe já respondeu o cliente na conversa: a resposta dela vem preenchida para guardar.
 const proposta=!respondida&&!esperando&&grupo!=='respondida'?caso.respostaEquipe:undefined;
 const inicial=useMemo(()=>proposta?respostaLimpa(proposta.texto).slice(0,4000):'',[proposta]);
 // Só a dúvida que o cliente ainda espera deixa escolher não guardar: nas outras, guardar é o motivo de abrir.
 const escolheGuardar=grupo==='esperando'&&!respondida&&!proposta;
 const sugestao=useMemo(()=>validadeSugerida(caso.pergunta,agora),[caso.pergunta,agora]);
 const [resposta,setResposta]=useState(inicial),[guardarEscolhido,setGuardar]=useState(true),[pergunta,setPergunta]=useState(()=>perguntaLimpa(caso.pergunta)),[editado,setEditado]=useState<string|null>(null);
 const [validade,setValidade]=useState<'padrao'|'data'>(sugestao.data?'data':'padrao'),[ateDia,setAteDia]=useState(()=>paraDia(sugestao.data??new Date(agora+VALIDADE_PADRAO_MS)));
 const [substituir,setSubstituir]=useState(false),[descartando,setDescartando]=useState(false),[ocupado,setOcupado]=useState(false),[contexto,setContexto]=useState<{nome:string;mensagens:MensagemOperacao[]}|null>(null);
 const guardar=podeGuardar&&!versaoGuardada&&(escolheGuardar?guardarEscolhido:true);
 // O que fica guardado é informação para consulta, não um texto pronto: ela redige cada resposta.
 // Sem resposta, é o que você escreve agora; já respondida, dá para ajustar antes de guardar.
 const textoGuardado=respondida?editado??respostaLimpa(caso.resposta!.texto):respostaLimpa(resposta);
 const editaGuardado=respondida&&podeGuardar&&!versaoGuardada;
 const parecido=useMemo(()=>guardar?parecidoNoConhecimento(pergunta,candidatos,agora):null,[guardar,pergunta,candidatos,agora]);
 const vigenteAte=validade==='data'?fimDoDia(ateDia):new Date(agora+VALIDADE_PADRAO_MS);
 const problema=!guardar||!textoGuardado.trim()?'':respostaTrivial(textoGuardado)?'Escreva a informação completa para guardar: “sim” ou “ok” sozinhos não ensinam a Donatella.':temDadosPessoais(pergunta+' '+textoGuardado)?'Tire telefone, e-mail ou CPF do que vai ser guardado: o servidor recusa.':!vigenteAte||vigenteAte.getTime()<=Date.now()?'Escolha um dia que ainda não passou.':'';
 const sujo=!respondida&&!!resposta.trim()&&resposta!==inicial;
 useEffect(()=>{alteracoes?.('duvida:'+caso.id,sujo);return()=>alteracoes?.('duvida:'+caso.id,false);},[alteracoes,caso.id,sujo]);
 useEffect(()=>{const c=new AbortController();void cliente.historico(caso.conversaId,null,c.signal).then(h=>{
  const mensagens=h.registros.filter(m=>!m.evento&&m.conteudo?.trim()).sort((a,b)=>Date.parse(a.criadaEm)-Date.parse(b.criadaEm)).slice(-4);
  setContexto({nome:h.conversa.nome,mensagens});
 },()=>{});return()=>c.abort();},[cliente,caso.conversaId]);

 const acao=respondida||grupo==='antiga'||proposta?'Guardar para os próximos':guardar?'Responder e guardar':'Responder';
 const pronto=!ocupado&&(respondida||(podeResponder&&!!resposta.trim()))&&(!guardar||(!!pergunta.trim()&&!!textoGuardado.trim()&&!problema))&&(respondida||grupo==='esperando'||guardar);
 async function enviar(){
  if(!pronto)return;setOcupado(true);
  try{
   let resultado='';
   if(!respondida){const r=await cliente.responderDuvida({casoId:caso.id,revisao:caso.revisao,mensagemId:crypto.randomUUID(),texto:resposta.trim()}) as {resultado?:unknown};resultado=typeof r?.resultado==='string'?r.resultado:'';}
   let estado:'aprovado'|'pendente'|null=null;
   if(guardar&&vigenteAte){
    const motivo=`Aprovado ao responder a dúvida ${caso.codigo} no painel.`;
    if(substituir&&parecido&&podeAprovar){
     const c=await cliente.substituirConhecimento({id:parecido.c.id,revisao:parecido.c.revisao,resposta:textoGuardado.trim(),motivo:`Atualizado pela dúvida ${caso.codigo}.`,vigenteAte:vigenteAte.toISOString()}) as unknown as CandidatoConhecimento;
     await cliente.revisarConhecimento({id:c.id,revisao:c.revisao,decisao:'aprovar',motivo,minimizacaoRevisada:true,conflitosResolvidos:true});estado='aprovado';
    }else{
     const c=await cliente.sugerirConhecimento({casoId:caso.id,pergunta:pergunta.trim(),resposta:textoGuardado.trim(),categoria:categoriaDaDuvida(temaDaDuvida(caso)),escopo:'oficial',condicoes:'',vigenteDe:new Date().toISOString(),vigenteAte:vigenteAte.toISOString(),conflitos:[],responsavelId:sessao.usuario.id}) as unknown as CandidatoConhecimento;
     const v=c?.versoes?.at(-1);
     if(v?.estado==='pendente'&&podeAprovar){await cliente.revisarConhecimento({id:c.id,revisao:c.revisao,decisao:'aprovar',motivo,minimizacaoRevisada:true,conflitosResolvidos:true});estado='aprovado';}
     else estado=v?.estado==='aprovado'?'aprovado':'pendente';
    }
   }
   const paraCliente=respondida||grupo==='antiga'||proposta?'':esperando&&resultado==='reservada'?'A Donatella vai responder o cliente com a sua informação. ':'Resposta registrada. Se o cliente ainda espera, responda também pela conversa. ';
   const aprendeu=estado==='aprovado'?'Ela já sabe responder isso para os próximos.':estado==='pendente'?'O que ela vai aprender ficou em “Para revisar” até alguém aprovar.':'';
   await concluir((paraCliente+aprendeu).trim()||'Pronto.');
  }catch(e){falhar(e);recarregar();}finally{setOcupado(false);}
 }
 async function descartar(){setOcupado(true);try{await cliente.encerrarDuvida({casoId:caso.id,revisao:caso.revisao});await concluir('Dúvida descartada. O cliente não recebeu nada por aqui.');}catch(e){falhar(e);}finally{setOcupado(false);}}

 const aviso=respondida?null:proposta?'A equipe já respondeu o cliente na conversa. Guardar aqui só ensina a Donatella: o cliente não recebe nada por esta tela.':grupo==='antiga'?'Faz mais de 24 h. O cliente não recebe nada por aqui: responda para ensinar a Donatella.':esperando?'A Donatella está segurando a conversa. Escreva só a informação, do seu jeito: ela escreve a mensagem para o cliente.':'A conversa já está com a equipe. Sua resposta fica registrada aqui; o cliente não recebe nada por esta tela.';
 return <div className="donatella-responder">
  <div className="donatella-duvida-contexto">
   <div className="donatella-duvida-cliente"><span>{contexto?<>Cliente: <strong>{contexto.nome}</strong></>:'Conversa do cliente'}</span>{abrirConversa&&<button type="button" className="btn" onClick={()=>abrirConversa(caso.conversaId)}><ExternalLink size={15} aria-hidden="true"/>Abrir conversa</button>}</div>
   {contexto&&contexto.mensagens.length>0&&<ol className="donatella-duvida-mensagens" aria-label="Últimas mensagens da conversa">{contexto.mensagens.map(m=><li key={m.id} data-autor={m.autor==='cliente'?'cliente':'atendimento'}><small>{m.autor==='cliente'?contexto.nome.split(' ')[0]:m.autor==='ia'?'Donatella':m.autorNome??'Equipe'}</small><span>{m.conteudo}</span></li>)}</ol>}
  </div>
  {aviso&&<p className="donatella-duvida-aviso"><Info size={15} aria-hidden="true"/>{aviso}</p>}
  {editaGuardado?<div className="donatella-campo-grupo"><label className="donatella-campo">O que ela fica sabendo<textarea className="field" rows={3} maxLength={6000} value={textoGuardado} onChange={e=>setEditado(limparTextoOperacao(e.target.value,6000))}/></label><small className="muted">Você respondeu isso {quando(caso.resposta!.recebidaEm,agora)}. Ajuste se quiser: ela usa como informação, não copia o texto.</small></div>
  :respondida?<div className="donatella-resposta-dada"><small>Resposta dada {quando(caso.resposta!.recebidaEm,agora)}</small><p>{caso.resposta!.texto}</p></div>
  :<div className="donatella-campo-grupo"><label className="donatella-campo">Sua resposta<textarea className="field" rows={4} maxLength={4000} disabled={!podeResponder} placeholder="Só a informação, do seu jeito. Ex.: 31/12 entregamos das 8h às 14h, pedidos até 29/12." value={resposta} onChange={e=>setResposta(limparTextoOperacao(e.target.value,4000))}/></label>{proposta&&<small className="muted">Preenchido com o que {proposta.autorNome?.split(' ')[0]||'a equipe'} respondeu na conversa {quando(proposta.em,agora)}. Ajuste para valer para qualquer cliente: tire nome, data e o que for só deste pedido.</small>}</div>}

  {versaoGuardada?<p className="donatella-tudo-certo"><CircleCheck size={17} aria-hidden="true"/>Guardado: “{primeiraMaiuscula(versaoGuardada.pergunta)}” · {ROTULO_SITUACAO[situacaoConhecimento(versaoGuardada,agora)]}</p>
  :podeGuardar?<div className="donatella-ensinar" data-ligado={guardar}>
   {escolheGuardar?<label className="donatella-ensinar-chave"><span className="donatella-interruptor"><input type="checkbox" role="switch" checked={guardarEscolhido} onChange={e=>setGuardar(e.target.checked)}/><span/></span><span><strong>Guardar no conhecimento dela</strong><small>Ela consulta esta informação para responder os próximos clientes. Desligue se vale só para este cliente: um pedido dele, um horário combinado, um desconto.</small></span></label>
   :<div className="donatella-ensinar-chave"><span><strong>Guardar no conhecimento dela</strong><small>Ela consulta esta informação para responder os próximos clientes, com as palavras dela.</small></span></div>}
   {guardar&&<div className="donatella-ensinar-campos">
    <label className="donatella-campo">Pergunta<input className="field" maxLength={2000} value={pergunta} onChange={e=>setPergunta(limparTextoOperacao(e.target.value,2000).replace(/[\r\n]/g,' '))}/></label>
    <fieldset className="donatella-escolhas"><legend>Vale</legend><div>
     <button type="button" className="donatella-escolha" aria-pressed={validade==='padrao'} onClick={()=>setValidade('padrao')}>Por 6 meses</button>
     <button type="button" className="donatella-escolha" aria-pressed={validade==='data'} onClick={()=>setValidade('data')}>Até um dia</button>
     {validade==='data'&&<input className="field donatella-dia" type="date" aria-label="Vale até o dia" min={paraDia(new Date())} value={ateDia} onChange={e=>setAteDia(e.target.value)}/>}
    </div></fieldset>
    {sugestao.data&&validade==='data'&&ateDia===paraDia(sugestao.data)&&<small className="muted">A pergunta fala de {diaBR(sugestao.data)}: depois desse dia a Donatella para de usar esta informação.</small>}
    {parecido&&<div className="donatella-parecido"><span>Ela já sabe algo parecido: <strong>“{primeiraMaiuscula(parecido.v.pergunta)}”</strong> — {parecido.v.resposta}</span>{podeAprovar&&<label className="operacao-check"><input type="checkbox" checked={substituir} onChange={e=>setSubstituir(e.target.checked)}/>Trocar pela informação nova</label>}</div>}
    {problema&&<small className="donatella-aviso"><TriangleAlert size={14} aria-hidden="true"/>{problema}</small>}
    {!podeAprovar&&<small className="muted">Vai para “Para revisar” até alguém com permissão aprovar.</small>}
   </div>}
  </div>:null}

  <div className="toolbar donatella-responder-acoes">
   {descartando?<><span className="donatella-confirmar">Descartar esta dúvida? Ela sai da lista e o cliente não recebe nada.</span><button type="button" className="btn" disabled={ocupado} onClick={()=>setDescartando(false)}>Voltar</button><button type="button" className="btn primary" disabled={ocupado} onClick={()=>void descartar()}>Descartar</button></>
   :<>{podeDescartar&&!respondida&&<button type="button" className="btn" disabled={ocupado} onClick={()=>setDescartando(true)}>Não precisa de resposta</button>}<span className="flex-spacer"/>{(!versaoGuardada||!respondida)&&(respondida?guardar:true)&&<button type="button" className="btn primary" disabled={!pronto} onClick={()=>void enviar()}>{acao}</button>}</>}
  </div>
 </div>;
}
