import {useCallback,useEffect,useState} from 'react';
import {Check,MessageCircleQuestion} from 'lucide-react';
import CampoTelefoneContato from './CampoTelefoneContato';
import {digitosTelefoneChamado,exibirTelefoneChamado,telefoneChamadoValido} from './PassagemHumano';
import './PassagemHumano.css';
import './DuvidasConsultor.css';
import {mensagemErroOperacao,type ClienteOperacao,type ConfiguracaoDuvidasOperacao,type DuvidasConsultorOperacao,type GrupoDiretoEquipeOperacao,type SessaoOperacao} from './operacao-api';

type Props={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void;alteracoes?:(id:string,ativo:boolean)=>void;bloqueado?:boolean};
type Rascunho={habilitado:boolean;telefone:string;modeloNome:string;esperaMin:number;diretoEquipe:GrupoDiretoEquipeOperacao[]};
export const GRUPOS_DIRETO:{id:GrupoDiretoEquipeOperacao;rotulo:string}[]=[
 {id:'revisao',rotulo:'Alergia, reembolso e desconto'},
 {id:'humano',rotulo:'Cliente pediu um atendente'},
 {id:'venda',rotulo:'Pedido corporativo, orçamento e quem não consegue pedir pelo site'},
 {id:'midia',rotulo:'Áudio ou imagem que ela não conseguiu ler'},
];
export const ESPERAS_DUVIDA=[5,10,15,20,30] as const;
const rascunhoDe=(c:ConfiguracaoDuvidasOperacao):Rascunho=>({...c,telefone:exibirTelefoneChamado(c.telefone),diretoEquipe:[...c.diretoEquipe]});
/** A ordem dos grupos segue a lista do servidor, para comparar com o salvo. */
const conteudoDe=(r:Rascunho):ConfiguracaoDuvidasOperacao=>({habilitado:r.habilitado,telefone:r.telefone?digitosTelefoneChamado(r.telefone):'',modeloNome:r.modeloNome,esperaMin:r.esperaMin,diretoEquipe:(['humano','venda','revisao','midia'] as const).filter(g=>r.diretoEquipe.includes(g))});
/** O que impede salvar, em português, para mostrar ao lado do botão. */
export function problemasDuvidasConsultor(r:Rascunho){
 const p:string[]=[];
 if(r.telefone&&!telefoneChamadoValido(r.telefone))p.push('Seu celular: número incompleto. Use DDD e número, com DDI se não for do Brasil.');
 else if(!r.telefone&&r.habilitado)p.push('Seu celular: obrigatório para ligar as perguntas.');
 if(r.habilitado&&!r.modeloNome)p.push('Escolha o template da pergunta para ligar.');
 return p;
}

export default function DuvidasConsultor({cliente,sessao,falhar,avisar,alteracoes,bloqueado}:Props){
 const pode=sessao.usuario.permissoes.includes('ia.editar');
 const [base,setBase]=useState<DuvidasConsultorOperacao|null>(null),[rascunho,setRascunho]=useState<Rascunho|null>(null),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 const carregar=useCallback(async()=>{const c=await cliente.duvidasConsultor();setBase(c);setRascunho(rascunhoDe(c.configuracao));},[cliente]);
 useEffect(()=>{let vivo=true;queueMicrotask(async()=>{if(!vivo)return;try{await carregar();}catch(e){if(vivo){setErro(mensagemErroOperacao(e));falhar(e);}}});return()=>{vivo=false;};},[carregar,falhar]);
 const dirty=!!base&&!!rascunho&&JSON.stringify(conteudoDe(rascunho))!==JSON.stringify(base.configuracao);
 useEffect(()=>{alteracoes?.('duvidas-consultor',dirty);return()=>alteracoes?.('duvidas-consultor',false);},[alteracoes,dirty]);
 const problemas=rascunho?problemasDuvidasConsultor(rascunho):[],travado=!pode||ocupado||!!bloqueado;
 const modelo=base?.modelos.find(m=>m.nome===rascunho?.modeloNome);
 async function salvar(){if(!base||!rascunho||travado||!dirty||problemas.length)return;setOcupado(true);setErro('');try{
  await cliente.configurarDuvidasConsultor({conteudo:conteudoDe(rascunho),versao:base.versao,idempotencia:crypto.randomUUID()});await carregar();
  avisar(rascunho.habilitado?'Pronto. Nas próximas dúvidas, a Donatella pergunta primeiro a você pelo WhatsApp.':'Salvo com as perguntas desligadas. As dúvidas vão direto para o plantão.');
 }catch(e){setErro(mensagemErroOperacao(e));falhar(e);}finally{setOcupado(false);}}
 const alternarGrupo=(g:GrupoDiretoEquipeOperacao,marcado:boolean)=>rascunho&&setRascunho({...rascunho,diretoEquipe:marcado?[...rascunho.diretoEquipe,g]:rascunho.diretoEquipe.filter(x=>x!==g)});
 return <section className="panel operacao-form passagem-humano duvidas-consultor" aria-label="Perguntar a mim antes da equipe">
  <div className="toolbar"><MessageCircleQuestion size={20}/><h2>Perguntar a mim antes da equipe</h2></div>
  <p className="muted">Quando a Donatella travar, ela pergunta primeiro a você pelo WhatsApp. Responda em cima da mensagem dela: ela continua o atendimento com a sua informação e depois pergunta se deve guardar para os próximos clientes (1 guarda, 2 não guarda, ou mande o texto corrigido). Se você não responder no prazo, o plantão da equipe é chamado.</p>
  <p className="muted">Responda <strong>equipe</strong> para chamar o plantão na hora, ou <strong>assumo</strong> para ela deixar a conversa esperando você no painel.</p>
  {!base||!rascunho?<p role="status">{erro||'Conferindo as perguntas ao consultor…'}</p>:<>
   {!base.ativo&&<p className="muted" role="status">As perguntas funcionam com a Donatella operando pelo painel. Neste servidor elas ainda não estão ativas.</p>}
   <dl className="agente-dados duvidas-consultor-dados"><div><dt>Esperando você</dt><dd>{base.abertas}</dd></div><div><dt>Respondidas em 7 dias</dt><dd>{base.respondidas7d}</dd></div><div><dt>Guardadas em 7 dias</dt><dd>{base.guardadas7d}</dd></div><div><dt>Foram para a equipe em 7 dias</dt><dd>{base.equipe7d}</dd></div></dl>
   {!base.pronto&&<div className="agente-pendencias" role="status"><strong>Para as perguntas funcionarem</strong><ul>{base.pendencias.map(p=><li key={p}>{p}</li>)}</ul></div>}
   <label className="operacao-check"><input type="checkbox" aria-label="Perguntar a mim antes de chamar a equipe" checked={rascunho.habilitado} disabled={travado} onChange={e=>setRascunho({...rascunho,habilitado:e.target.checked})}/>Perguntar a mim antes de chamar a equipe</label>
   <label>Seu celular<CampoTelefoneContato className="field" aria-label="Seu celular" value={rascunho.telefone} disabled={travado} placeholder="+55 (11) 91234-5678" alterar={v=>setRascunho({...rascunho,telefone:v})}/></label>
   <label>Template da pergunta<select className="field" aria-label="Template da pergunta" value={rascunho.modeloNome} disabled={travado} onChange={e=>setRascunho({...rascunho,modeloNome:e.target.value})}><option value="">Escolha um template aprovado</option>{base.modelos.map(m=><option key={m.nome} value={m.nome}>{m.nome} · {m.categoria==='UTILITY'?'Utilidade':m.categoria==='MARKETING'?'Marketing':'categoria não informada'} · {m.variaveis} variáveis</option>)}</select></label>
   <p className="muted">O template precisa ter 0 variáveis ou 3 (cliente, pergunta e o que faltou, nessa ordem).{modelo?.categoria==='MARKETING'&&' Este template é de Marketing: a Meta pode barrar a pergunta (código 131049). Prefira um de Utilidade.'}</p>
   <label>Esperar antes de chamar o plantão<select className="field" aria-label="Esperar antes de chamar o plantão" value={rascunho.esperaMin} disabled={travado} onChange={e=>setRascunho({...rascunho,esperaMin:Number(e.target.value)})}>{ESPERAS_DUVIDA.map(m=><option key={m} value={m}>{m} minutos</option>)}</select></label>
   <fieldset className="duvidas-consultor-direto" disabled={travado}><legend>Vão direto para a equipe, sem perguntar a você</legend>
    {GRUPOS_DIRETO.map(g=><label key={g.id} className="operacao-check"><input type="checkbox" aria-label={g.rotulo} checked={rascunho.diretoEquipe.includes(g.id)} onChange={e=>alternarGrupo(g.id,e.target.checked)}/>{g.rotulo}</label>)}
   </fieldset>
   <p className="muted">{base.respondeEmNomeDe===sessao.usuario.nome?'As respostas deste celular valem em seu nome, com as permissões do seu usuário no HUB. ':`${base.respondeEmNomeDe?`Hoje as respostas deste celular valem em nome de ${base.respondeEmNomeDe}. `:''}Ao salvar, elas passam a valer em seu nome, com as permissões do seu usuário no HUB. `}Frete, preço, agenda, estoque e pedido nunca viram regra fixa: valem só para a conversa.</p>
   {problemas.length>0&&<ul className="passagem-humano-problemas" role="alert">{problemas.map(p=><li key={p}>{p}</li>)}</ul>}
   {erro&&<p className="erro" role="alert">{erro}</p>}
   <div className="toolbar"><button className="btn" disabled={!dirty||ocupado} onClick={()=>setRascunho(rascunhoDe(base.configuracao))}>Descartar alterações</button><button className="btn primary" disabled={travado||!dirty||problemas.length>0} onClick={()=>void salvar()}><Check size={16}/>Salvar perguntas a mim</button></div>
  </>}
 </section>;
}
