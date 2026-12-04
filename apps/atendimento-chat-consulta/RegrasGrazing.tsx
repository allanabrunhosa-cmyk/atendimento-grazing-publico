import {useCallback,useEffect,useState} from 'react';
import {Check,ShieldCheck} from 'lucide-react';
import type {ClienteOperacao,RegrasGrazingOperacao,SessaoOperacao} from './operacao-api';
import {LIMITE_REGRAS_GRAZING,limparTextoOperacao} from './operacao-api';

type Props={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void;alteracoes?:(id:string,ativo:boolean)=>void};
/** Mesmo filtro do servidor: telefone, e-mail ou CPF não entram nas regras. */
const DADOS_PESSOAIS=/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:\+?55\s*)?\(?\d{2}\)?[\s.-]*\d{4,5}[\s.-]*\d{4}|\d{3}\.?\d{3}\.?\d{3}-?\d{2}/;

/** Vetos da Grazing, escritos pela equipe. Valem por cima do prompt central, das
 * skills, do tom e das fontes. As regras do sistema continuam no código. */
export default function RegrasGrazingDonatella({cliente,sessao,falhar,avisar,alteracoes}:Props){
 const podeEditar=sessao.usuario.permissoes.includes('ia.editar');
 const [base,setBase]=useState<RegrasGrazingOperacao|null>(null),[texto,setTexto]=useState(''),[ocupado,setOcupado]=useState(false),[falhou,setFalhou]=useState(false);
 const carregar=useCallback(async()=>{await Promise.resolve();setOcupado(true);setFalhou(false);try{const r=await cliente.regrasGrazing();setBase(r);setTexto(r.texto);}catch(e){setFalhou(true);falhar(e);}finally{setOcupado(false);}},[cliente,falhar]);
 useEffect(()=>{let vivo=true;queueMicrotask(()=>{if(vivo)void carregar();});return()=>{vivo=false;};},[carregar]);
 const dirty=!!base&&texto.trim()!==base.texto.trim(),vazio=!texto.trim(),dadosPessoais=DADOS_PESSOAIS.test(texto),valido=!vazio&&texto.length<=LIMITE_REGRAS_GRAZING&&!dadosPessoais;
 useEffect(()=>{alteracoes?.('regras-grazing',dirty);return()=>alteracoes?.('regras-grazing',false);},[alteracoes,dirty]);
 async function salvar(){
  if(!base||!dirty||!valido||!podeEditar)return;setOcupado(true);
  try{const r=await cliente.configurarRegrasGrazing({texto,versao:base.versao,idempotencia:crypto.randomUUID()}) as {versao?:number};avisar(`Regras da Grazing salvas${r?.versao?` (versão ${r.versao})`:''}. As próximas respostas da Donatella já seguem esta lista; respostas pendentes feitas com a versão anterior não serão enviadas.`);await carregar();}
  catch(e){falhar(e);}finally{setOcupado(false);}
 }
 return <section className="panel operacao-form agente-regras" aria-label="Regras da Grazing">
  <div className="toolbar"><ShieldCheck size={21}/><h2>Regras da Grazing</h2></div>
  <p className="muted">Vetos que valem por cima de tudo: do prompt central, das skills, do tom de voz e das fontes. Se algo pedir o contrário, vale esta lista. Quando não dá para responder sem quebrar uma regra, a Donatella chama a equipe.</p>
  <details><summary>Ordem de força de cada resposta</summary>
   <ol>
    <li><strong>Regras fixas:</strong> as do sistema e esta lista.</li>
    <li><strong>Site:</strong> catálogo, pedido do cliente e condições de entrega.</li>
    <li><strong>Resposta da equipe</strong> a uma dúvida desta conversa.</li>
    <li><strong>Conhecimento aprovado.</strong></li>
   </ol>
   <p className="muted">Quando duas fontes se contradizem, vale a de cima. Se a contradição for entre fontes do mesmo nível, ela chama a equipe. O prompt central, as skills e o tom de voz definem o jeito de falar; não trazem fatos.</p>
  </details>
  {base?<>
   <label>Texto das regras<textarea className="field" rows={22} maxLength={LIMITE_REGRAS_GRAZING} value={texto} disabled={ocupado||!podeEditar} onChange={e=>setTexto(limparTextoOperacao(e.target.value,LIMITE_REGRAS_GRAZING))}/></label>
   <p className="muted">{texto.length.toLocaleString('pt-BR')} de {LIMITE_REGRAS_GRAZING.toLocaleString('pt-BR')} caracteres. Sem telefone, e-mail ou CPF. {base.padrao?'Lista padrão do sistema, ainda não salva. Ela já vale para as respostas.':`Versão ${base.versao} salva.`}</p>
   {dadosPessoais&&<p role="status">Tire do texto o telefone, e-mail ou CPF antes de salvar. A Donatella repetiria esse dado a clientes.</p>}
   {vazio&&<p role="status">As regras não podem ficar vazias.</p>}
   <div className="toolbar"><button className="btn" disabled={ocupado||!dirty} onClick={()=>setTexto(base.texto)}>Descartar alterações</button><button className="btn primary" disabled={ocupado||!dirty||!valido||!podeEditar} onClick={()=>void salvar()}><Check size={16}/>Salvar regras</button></div>
   {!podeEditar&&<p className="muted">Editar exige a permissão de editar a IA no HUB.</p>}
  </>:falhou&&!ocupado?<div className="toolbar"><p role="status">Não foi possível ler as regras agora.</p><button className="btn" onClick={()=>void carregar()}>Tentar novamente</button></div>:<p role="status">{ocupado?'Conferindo as regras…':'Regras ainda não consultadas.'}</p>}
 </section>;
}
