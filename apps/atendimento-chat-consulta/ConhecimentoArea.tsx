import {useCallback,useEffect,useMemo,useState} from 'react';
import {Archive,Check,ChevronDown,FolderOpen,Inbox,Pencil,Plus,RefreshCw,TriangleAlert,X} from 'lucide-react';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogTitle} from '../../src/components/ui/dialog';
import {CampoBusca} from '../../src/components/campo-busca';
import type {CandidatoConhecimento,VersaoConhecimento} from '../../src/lib/atendimento/duvidas-aprendizagem';
import {limparTextoOperacao,mensagemErroOperacao,type ClienteOperacao,type SessaoOperacao,type SkillOperacao} from './operacao-api';
import {ImportarFontesConhecimento,NovaFonteConhecimento} from './EntradaConhecimento';
import {ASSUNTOS_CONHECIMENTO,ROTULO_ESCOPO,ROTULO_SITUACAO,bloqueioAprovacao,nomeAssunto,preferidoPelaSkill,primeiraMaiuscula,situacaoConhecimento,versaoAtual,type SituacaoConhecimento} from './area-donatella-dados';

type Props={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void;alteracoes?:(id:string,ativo:boolean)=>void;skills:SkillOperacao[]|null;aoMudar:()=>void;revisao?:number};
type Item={c:CandidatoConhecimento;v:VersaoConhecimento;situacao:SituacaoConhecimento};
const dia=(s:string)=>new Date(s).toLocaleDateString('pt-BR');
const paraLocal=(s:string)=>{const d=new Date(s);return Number.isFinite(d.getTime())?new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16):'';};
const emUmAno=()=>{const d=new Date();d.setFullYear(d.getFullYear()+1);return paraLocal(d.toISOString());};
const normalizarBusca=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLocaleLowerCase('pt-BR');
const ORDEM:Record<SituacaoConhecimento,number>={revisar:0,em_uso:1,futuro:2,vencido:3,substituido:4,recusado:5,arquivado:6};
/** De onde veio a versão, pelo registro de origem gravado no servidor. */
const origem=(v:VersaoConhecimento)=>v.fonteCasoId.startsWith('painel:')?'Escrito no painel':v.fonteCasoId.startsWith('documento:')?'Preparação inicial':'Veio de uma dúvida respondida';

export default function ConhecimentoArea({cliente,sessao,falhar,avisar,alteracoes,skills,aoMudar,revisao=0}:Props){
 const permissoes=sessao.usuario.permissoes,pode=permissoes.includes('conhecimento.editar'),podeExcluir=permissoes.includes('conhecimento.excluir'),podeAdicionar=permissoes.includes('conhecimento.adicionar');
 const [candidatos,setCandidatos]=useState<CandidatoConhecimento[]|null>(null),[ocupado,setOcupado]=useState(false),[busca,setBusca]=useState(''),[assunto,setAssunto]=useState<string|null>(null),[aberto,setAberto]=useState<string|null>(null),[adicionar,setAdicionar]=useState(false),[antigos,setAntigos]=useState(false);
 const [edicao,setEdicao]=useState<{id:string;resposta:string;vigenteAte:string}|null>(null),[arquivar,setArquivar]=useState<Item|null>(null),[motivo,setMotivo]=useState(''),[erroDialogo,setErroDialogo]=useState('');
 const [agora,setAgora]=useState(()=>Date.now());
 const atualizar=useCallback(async()=>{setOcupado(true);try{const lidos=await cliente.conhecimento();setAgora(Date.now());setCandidatos(lidos);}catch(e){falhar(e);}finally{setOcupado(false);}},[cliente,falhar]);
 useEffect(()=>{let vivo=true;queueMicrotask(()=>{if(vivo)void atualizar();});return()=>{vivo=false;};},[atualizar,revisao]);
 const editando=!!edicao&&(()=>{const c=candidatos?.find(x=>x.id===edicao.id),v=c&&versaoAtual(c);return !!v&&(edicao.resposta!==v.resposta||edicao.vigenteAte!==paraLocal(v.vigenteAte));})();
 useEffect(()=>{alteracoes?.('conhecimento',editando);return()=>alteracoes?.('conhecimento',false);},[alteracoes,editando]);
 const itens=useMemo(()=>(candidatos??[]).flatMap(c=>{const v=versaoAtual(c);return v?[{c,v,situacao:situacaoConhecimento(v,agora)}]:[];}),[candidatos,agora]);
 const revisar=itens.filter(i=>i.situacao==='revisar');
 const termo=normalizarBusca(busca.trim());
 const visiveis=itens.filter(i=>(!assunto||i.v.categoria===assunto)&&(antigos||termo||['em_uso','revisar','futuro','vencido'].includes(i.situacao))&&(!termo||normalizarBusca(i.v.pergunta+' '+i.v.resposta).includes(termo))).sort((a,b)=>ORDEM[a.situacao]-ORDEM[b.situacao]||a.v.pergunta.localeCompare(b.v.pergunta,'pt-BR'));
 const assuntos=ASSUNTOS_CONHECIMENTO.filter(a=>a.sempre||itens.some(i=>i.v.categoria===a.id));
 const ativas=skills?.filter(s=>s.habilitada&&s.ferramentas.includes('consultar_conhecimento'))??[];
 const preferidoPor=(id:string)=>ativas.filter(s=>s.escopo.includes(id)).map(s=>s.nome);
 async function executar(acao:()=>Promise<unknown>,mensagem:string){setOcupado(true);try{await acao();await atualizar();aoMudar();avisar(mensagem);return true;}catch(e){falhar(e);return false;}finally{setOcupado(false);}}
 const aprovar=(i:Item)=>executar(()=>cliente.revisarConhecimento({id:i.c.id,revisao:i.c.revisao,decisao:'aprovar',motivo:'Aprovado no painel da Donatella.',minimizacaoRevisada:true,conflitosResolvidos:true}),'Aprovado. A Donatella já pode usar este conhecimento.');
 const descartar=(i:Item)=>executar(()=>cliente.revisarConhecimento({id:i.c.id,revisao:i.c.revisao,decisao:'rejeitar',motivo:'Descartado no painel da Donatella.',minimizacaoRevisada:false,conflitosResolvidos:false}),'Descartado. A Donatella não vai usar esta resposta.');
 async function salvarEdicao(i:Item){if(!edicao)return;const fim=new Date(edicao.vigenteAte);if(!edicao.resposta.trim()||!Number.isFinite(fim.getTime())||fim.getTime()<=Date.now())return;if(await executar(()=>cliente.substituirConhecimento({id:i.c.id,revisao:i.c.revisao,resposta:edicao.resposta,motivo:'Resposta editada no painel da Donatella.',vigenteAte:fim.toISOString()}),'Nova versão salva em “Para revisar”. Aprove para a Donatella voltar a usar.'))setEdicao(null);}
 async function confirmarArquivar(){if(!arquivar||!motivo.trim())return;setOcupado(true);setErroDialogo('');try{await cliente.revogarConhecimento({id:arquivar.c.id,revisao:arquivar.c.revisao,motivo});await atualizar();aoMudar();setArquivar(null);setMotivo('');avisar('Arquivado. A Donatella deixou de usar; o histórico ficou guardado.');}catch(e){setErroDialogo(mensagemErroOperacao(e));falhar(e);}finally{setOcupado(false);}}

 const acoesRevisao=(i:Item)=>{const bloqueio=bloqueioAprovacao(i.v,agora);return <div className="toolbar donatella-acoes-item">{pode&&<button type="button" className="btn" disabled={ocupado} aria-label={'Descartar '+i.v.pergunta} onClick={()=>void descartar(i)}><X size={15} aria-hidden="true"/>Descartar</button>}{pode&&!bloqueio&&<button type="button" className="btn primary" disabled={ocupado} aria-label={'Aprovar '+i.v.pergunta} onClick={()=>void aprovar(i)}><Check size={15} aria-hidden="true"/>Aprovar</button>}{bloqueio&&<small className="donatella-aviso">{bloqueio}</small>}</div>;};

 if(candidatos===null)return <section className="panel"><p role="status">{ocupado?'Conferindo o conhecimento…':'Conhecimento ainda não consultado.'}</p><button type="button" className="btn" onClick={()=>void atualizar()}>Consultar de novo</button></section>;
 return <div className="donatella-conhecimento">
  <div className="donatella-conhecimento-topo">
   <CampoBusca aria-label="Buscar no conhecimento" placeholder="Buscar no que a Donatella sabe…" maxLength={120} value={busca} onChange={v=>setBusca(limparTextoOperacao(v,120).replace(/[\r\n\t]/g,''))}/>
   {podeAdicionar&&<button type="button" className={'btn'+(adicionar?'':' primary')} aria-expanded={adicionar} onClick={()=>setAdicionar(!adicionar)}><Plus size={16} aria-hidden="true"/>Adicionar conhecimento</button>}
   <button type="button" className="btn icon" aria-label="Atualizar conhecimento" disabled={ocupado} onClick={()=>void atualizar()}><RefreshCw size={17}/></button>
  </div>
  {podeAdicionar&&adicionar&&<section className="panel operacao-form donatella-adicionar" aria-label="Adicionar conhecimento"><h2>Adicionar conhecimento</h2><p className="muted">Tudo o que entra aqui fica em “Para revisar” até alguém aprovar. Sem telefone, e-mail ou CPF: o servidor recusa.</p><NovaFonteConhecimento cliente={cliente} sessao={sessao} falhar={falhar} avisar={avisar} atualizar={async()=>{await atualizar();aoMudar();}} alteracoes={alteracoes} aberto/><ImportarFontesConhecimento cliente={cliente} sessao={sessao} falhar={falhar} avisar={avisar} atualizar={async()=>{await atualizar();aoMudar();}} alteracoes={alteracoes}/></section>}

  {revisar.length>0&&!termo&&<section className="panel donatella-revisar" aria-label="Para revisar">
   <div className="donatella-secao-titulo"><Inbox size={18} aria-hidden="true"/><h2>Para revisar · {revisar.length}</h2></div>
   <p className="muted">Respostas que você deu nas dúvidas dela, ou que alguém escreveu aqui. Ao aprovar, você confirma que a resposta não tem dado pessoal e não contradiz o que já está em uso.</p>
   <ul>{revisar.map(i=><li key={i.c.id} className="donatella-revisar-item"><div><strong>{primeiraMaiuscula(i.v.pergunta)}</strong><p>{i.v.resposta}</p><small className="muted">{origem(i.v)} · {nomeAssunto(i.v.categoria)} · {ROTULO_ESCOPO[i.v.escopo]??i.v.escopo}</small>{i.v.conflitos.length>0&&<small className="donatella-aviso"><TriangleAlert size={14} aria-hidden="true"/>Pode contradizer: {i.v.conflitos.join('; ')}</small>}</div>{acoesRevisao(i)}</li>)}</ul>
  </section>}

  {!termo&&<section className="donatella-grupo" aria-label="Assuntos">
   <div className="donatella-grupo-titulo"><h2>Assuntos</h2><span className="muted">Clique para ver só os itens de um assunto.</span></div>
   <div className="donatella-grade">{assuntos.map(a=>{const doAssunto=itens.filter(i=>i.v.categoria===a.id),uso=doAssunto.filter(i=>i.situacao==='em_uso').length,rev=doAssunto.filter(i=>i.situacao==='revisar').length,quem=preferidoPor(a.id);return <button type="button" key={a.id} className={'donatella-cartao donatella-assunto'+(assunto===a.id?' selecionado':'')} aria-pressed={assunto===a.id} onClick={()=>{setAssunto(assunto===a.id?null:a.id);setAberto(null);}}><FolderOpen size={18} aria-hidden="true"/><strong>{a.nome}</strong><span>{a.descricao}</span><small>{uso} em uso{rev?` · ${rev} para revisar`:''}</small><small>{quem.length?'Preferido por: '+quem.join(', '):'Usado quando a pergunta combina'}</small></button>;})}</div>
  </section>}

  <section className="panel donatella-lista" aria-label="Itens do conhecimento">
   <div className="toolbar"><h2>{termo?`Resultado da busca · ${visiveis.length}`:assunto?nomeAssunto(assunto):'Todo o conhecimento'}</h2><span className="flex-spacer"/>{assunto&&!termo&&<button type="button" className="btn" onClick={()=>setAssunto(null)}>Ver todos os assuntos</button>}<label className="operacao-check"><input type="checkbox" checked={antigos} onChange={e=>setAntigos(e.target.checked)}/>Mostrar arquivados e descartados</label></div>
   {!visiveis.length?<p className="empty-state">{termo?'Nada encontrado com essa busca.':itens.length?'Nenhum item neste assunto ainda.':'A Donatella ainda não tem conhecimento cadastrado. Adicione o primeiro, ou responda às dúvidas dela: as respostas chegam aqui para revisar.'}</p>:
   <ul>{visiveis.map(i=>{const abertoAgora=aberto===i.c.id,quem=ativas.filter(s=>preferidoPelaSkill(s,i.v)).map(s=>s.nome);return <li key={i.c.id} className={'donatella-item'+(abertoAgora?' aberto':'')}>
    <button type="button" className="donatella-item-cabeca" aria-expanded={abertoAgora} onClick={()=>{setAberto(abertoAgora?null:i.c.id);setEdicao(null);}}><span><strong>{primeiraMaiuscula(i.v.pergunta)}</strong>{!abertoAgora&&<small className="muted">{i.v.resposta}</small>}</span><span className="donatella-situacao" data-situacao={i.situacao}>{ROTULO_SITUACAO[i.situacao]}</span><ChevronDown size={17} aria-hidden="true"/></button>
    {abertoAgora&&<div className="donatella-item-corpo">
     {edicao?.id===i.c.id?<div className="operacao-form"><label>Nova resposta<textarea className="field" rows={6} maxLength={6000} value={edicao.resposta} onChange={e=>setEdicao({...edicao,resposta:limparTextoOperacao(e.target.value,6000)})}/></label><label>Vale até<input className="field" type="datetime-local" value={edicao.vigenteAte} onChange={e=>setEdicao({...edicao,vigenteAte:e.target.value})}/></label><p className="muted">Ao salvar, a resposta atual sai de uso e a nova vai para “Para revisar”. A Donatella volta a usar quando você aprovar.</p><div className="toolbar"><button type="button" className="btn" onClick={()=>setEdicao(null)}>Cancelar</button><button type="button" className="btn primary" disabled={ocupado||!edicao.resposta.trim()||edicao.resposta===i.v.resposta&&edicao.vigenteAte===paraLocal(i.v.vigenteAte)} onClick={()=>void salvarEdicao(i)}>Salvar nova versão</button></div></div>:<>
      <p className="conhecimento-texto">{i.v.resposta}</p>
      <dl className="donatella-item-dados"><div><dt>Assunto</dt><dd>{nomeAssunto(i.v.categoria)}</dd></div><div><dt>Vale para</dt><dd>{ROTULO_ESCOPO[i.v.escopo]??i.v.escopo}</dd></div><div><dt>Vale até</dt><dd>{dia(i.v.vigenteAte)}</dd></div><div><dt>Origem</dt><dd>{origem(i.v)}</dd></div>{i.v.condicoes&&<div className="largo"><dt>Condições</dt><dd>{i.v.condicoes}</dd></div>}{quem.length>0&&<div className="largo"><dt>Preferido por</dt><dd>{quem.join(', ')}</dd></div>}</dl>
      {i.situacao==='revisar'?acoesRevisao(i):<div className="toolbar donatella-acoes-item">{pode&&['em_uso','futuro','vencido'].includes(i.situacao)&&<button type="button" className="btn" disabled={ocupado} onClick={()=>setEdicao({id:i.c.id,resposta:i.v.resposta,vigenteAte:i.situacao==='vencido'?emUmAno():paraLocal(i.v.vigenteAte)})}><Pencil size={15} aria-hidden="true"/>Editar resposta</button>}{podeExcluir&&i.situacao!=='arquivado'&&<button type="button" className="btn" disabled={ocupado} onClick={()=>{setErroDialogo('');setMotivo('');setArquivar(i);}}><Archive size={15} aria-hidden="true"/>Arquivar</button>}</div>}
      {i.c.versoes.length>1&&<details><summary>Histórico · {i.c.versoes.length} versões</summary>{[...i.c.versoes].reverse().map(v=><article className="operacao-nota" key={v.versao}><strong>Versão {v.versao} · {v.estado==='aprovado'?'aprovada':v.estado==='pendente'?'para revisar':v.estado==='rejeitado'?'descartada':v.estado==='substituido'?'substituída':'arquivada'}</strong><p>{v.resposta}</p><small>{dia(v.criadaEm)}{v.motivoRevisao?' · '+v.motivoRevisao:''}</small></article>)}</details>}
     </>}
    </div>}
   </li>;})}</ul>}
  </section>

  {arquivar&&<Dialog open onOpenChange={v=>!v&&!ocupado&&setArquivar(null)}><DialogContent className="modal donatella-dialogo" showCloseButton={false}><div className="donatella-dialogo-topo"><DialogTitle>Arquivar este conhecimento?</DialogTitle><DialogClose className="close-icon" aria-label="Fechar confirmação" disabled={ocupado}><X size={18}/></DialogClose></div><DialogDescription>A Donatella deixa de usar “{arquivar.v.pergunta}”. O texto, as versões e o motivo ficam guardados.</DialogDescription><label>Por que arquivar?<textarea className="field" maxLength={1000} placeholder="A regra mudou." value={motivo} onChange={e=>setMotivo(limparTextoOperacao(e.target.value,1000))}/></label>{erroDialogo&&<p role="alert">{erroDialogo}</p>}<div className="toolbar"><DialogClose data-acao="cancelar" className="btn" disabled={ocupado}>Cancelar</DialogClose><button type="button" className="btn primary" disabled={ocupado||!podeExcluir||!motivo.trim()} onClick={()=>void confirmarArquivar()}>Confirmar arquivamento</button></div></DialogContent></Dialog>}
 </div>;
}
