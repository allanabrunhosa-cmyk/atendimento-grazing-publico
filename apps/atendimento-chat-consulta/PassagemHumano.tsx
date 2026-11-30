import {useCallback,useEffect,useState} from 'react';
import {Check,Hand} from 'lucide-react';
import CampoTelefoneContato from './CampoTelefoneContato';
import {formatarTelefoneContatoDigitado} from './telefone-contato-mascara';
import './PassagemHumano.css';
import {mensagemErroOperacao,type ChamadosOperacao,type ClienteOperacao,type ConfiguracaoChamadosOperacao,type SessaoOperacao} from './operacao-api';

type Props={cliente:ClienteOperacao;sessao:SessaoOperacao;falhar:(e:unknown)=>void;avisar:(s:string)=>void;alteracoes?:(id:string,ativo:boolean)=>void;bloqueado?:boolean};
type Rascunho={habilitado:boolean;modeloNome:string;comercial:string;suporte:string;gestor:string};
const CAMPOS_TELEFONE=[['comercial','Celular do plantão Comercial',true],['suporte','Celular do plantão Suporte',true],['gestor','Celular do gestor (escalada aos 30 min)',false]] as const;
/** Mostra o número salvo (só dígitos, com DDI) no formato do campo de telefone. */
export const exibirTelefoneChamado=(d:string)=>d?formatarTelefoneContatoDigitado('+'+d)??d:'';
/** Guarda só dígitos com DDI. Sem DDI, um número brasileiro (DDD + número) ganha 55. */
export function digitosTelefoneChamado(v:string){const d=v.replace(/\D/g,'');return !v.trim().startsWith('+')&&(d.length===10||d.length===11)?'55'+d:d;}
/** Brasil: DDD + celular com 9 dígitos (começa com 9) ou fixo com 8 (começa de 2 a 5). Outros países: 10 a 15 dígitos com DDI. */
export function telefoneChamadoValido(v:string){const d=digitosTelefoneChamado(v);if(d.startsWith('55')&&d.length<=13)return /^55[1-9]{2}(?:9\d{8}|[2-5]\d{7})$/.test(d);return /^\d{10,15}$/.test(d);}
const telefoneValido=telefoneChamadoValido;
const rascunhoDe=(c:ConfiguracaoChamadosOperacao):Rascunho=>({habilitado:c.habilitado,modeloNome:c.modeloNome,comercial:exibirTelefoneChamado(c.telefones.comercial),suporte:exibirTelefoneChamado(c.telefones.suporte),gestor:exibirTelefoneChamado(c.telefones.gestor)});
const conteudoDe=(r:Rascunho):ConfiguracaoChamadosOperacao=>({habilitado:r.habilitado,modeloNome:r.modeloNome,telefones:{comercial:r.comercial?digitosTelefoneChamado(r.comercial):'',suporte:r.suporte?digitosTelefoneChamado(r.suporte):'',gestor:r.gestor?digitosTelefoneChamado(r.gestor):''}});
/** O que impede salvar, em português, para mostrar ao lado do botão. */
export function problemasPassagemHumano(r:Rascunho){
 const p:string[]=[];
 for(const [campo,rotulo,obrigatorio] of CAMPOS_TELEFONE){const v=r[campo];if(v&&!telefoneValido(v))p.push(`${rotulo}: número incompleto. Use DDD e número, com DDI se não for do Brasil.`);else if(!v&&obrigatorio&&r.habilitado)p.push(`${rotulo}: obrigatório para ligar o aviso.`);}
 if(r.habilitado&&!r.modeloNome)p.push('Escolha o template do aviso para ligar.');
 return p;
}
const data=(s:string|null)=>s?new Date(s).toLocaleString('pt-BR'):'nenhum ainda';

export default function PassagemHumano({cliente,sessao,falhar,avisar,alteracoes,bloqueado}:Props){
 const pode=sessao.usuario.permissoes.includes('ia.editar');
 const [base,setBase]=useState<ChamadosOperacao|null>(null),[rascunho,setRascunho]=useState<Rascunho|null>(null),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 const carregar=useCallback(async()=>{const c=await cliente.chamadosConfig();setBase(c);setRascunho(rascunhoDe(c.configuracao));},[cliente]);
 useEffect(()=>{let vivo=true;queueMicrotask(async()=>{if(!vivo)return;try{await carregar();}catch(e){if(vivo){setErro(mensagemErroOperacao(e));falhar(e);}}});return()=>{vivo=false;};},[carregar,falhar]);
 const dirty=!!base&&!!rascunho&&JSON.stringify(conteudoDe(rascunho))!==JSON.stringify(base.configuracao);
 useEffect(()=>{alteracoes?.('passagem-humano',dirty);return()=>alteracoes?.('passagem-humano',false);},[alteracoes,dirty]);
 const problemas=rascunho?problemasPassagemHumano(rascunho):[],travado=!pode||ocupado||!!bloqueado;
 const modelo=base?.modelos.find(m=>m.nome===rascunho?.modeloNome);
 async function salvar(){if(!base||!rascunho||travado||!dirty||problemas.length)return;setOcupado(true);setErro('');try{
  await cliente.configurarChamados({conteudo:conteudoDe(rascunho),versao:base.versao,idempotencia:crypto.randomUUID()});await carregar();
  avisar(rascunho.habilitado?'Passagem para humano salva. O plantão passa a ser avisado por WhatsApp nos próximos chamados.':'Passagem para humano salva com o aviso por WhatsApp desligado.');
 }catch(e){setErro(mensagemErroOperacao(e));falhar(e);}finally{setOcupado(false);}}
 return <section className="panel operacao-form passagem-humano" aria-label="Passagem para humano">
  <div className="toolbar"><Hand size={20}/><h2>Passagem para humano</h2></div>
  <p className="muted">Quando a Donatella chama a equipe, o chamado vai para o Comercial (venda, orçamento, corporativo, dificuldade no site) ou para o Suporte (pedido, entrega, pagamento, reclamação, alergia). O plantão da equipe recebe um aviso por WhatsApp na hora, a qualquer horário. Se ninguém assumir, um novo aviso sai aos 15 minutos e o gestor é avisado aos 30. Assumir ou encerrar a conversa fecha o chamado.</p>
  {!base||!rascunho?<p role="status">{erro||'Conferindo a passagem para humano…'}</p>:<>
   {!base.ativo&&<p className="muted" role="status">Os chamados funcionam com a Donatella operando pelo painel. Neste servidor eles ainda não estão ativos.</p>}
   <dl className="agente-dados"><div><dt>Chamados aguardando</dt><dd>{base.abertos}</dd></div><div><dt>Avisos nas últimas 24 h</dt><dd>{base.avisos24h}</dd></div><div><dt>Último aviso</dt><dd>{data(base.ultimoAvisoEm)}</dd></div></dl>
   {!base.pronto&&<div className="agente-pendencias" role="status"><strong>Para o aviso por WhatsApp funcionar</strong><ul>{base.pendencias.map(p=><li key={p}>{p}</li>)}</ul></div>}
   <label className="operacao-check"><input type="checkbox" aria-label="Avisar o plantão por WhatsApp" checked={rascunho.habilitado} disabled={travado} onChange={e=>setRascunho({...rascunho,habilitado:e.target.checked})}/>Avisar o plantão por WhatsApp</label>
   <label>Template do aviso<select className="field" aria-label="Template do aviso" value={rascunho.modeloNome} disabled={travado} onChange={e=>setRascunho({...rascunho,modeloNome:e.target.value})}><option value="">Escolha um template aprovado</option>{base.modelos.map(m=><option key={m.nome} value={m.nome}>{m.nome} · {m.categoria==='UTILITY'?'Utilidade':m.categoria==='MARKETING'?'Marketing':'categoria não informada'} · {m.variaveis} variáveis</option>)}</select></label>
   <p className="muted">O template precisa ter 0 variáveis ou 3 (equipe, cliente e motivo, nessa ordem).{modelo?.categoria==='MARKETING'&&' Este template é de Marketing: a Meta pode barrar o aviso (código 131049). Prefira um de Utilidade.'}</p>
   {CAMPOS_TELEFONE.map(([campo,rotulo])=><label key={campo}>{rotulo}<CampoTelefoneContato className="field" aria-label={rotulo} value={rascunho[campo]} disabled={travado} placeholder="+55 (11) 91234-5678" alterar={v=>setRascunho({...rascunho,[campo]:v})}/></label>)}
   <p className="muted">Os celulares precisam ter WhatsApp e não podem ser o número da Grazing. Eles não recebem respostas da Donatella.</p>
   {problemas.length>0&&<ul className="passagem-humano-problemas" role="alert">{problemas.map(p=><li key={p}>{p}</li>)}</ul>}
   {erro&&<p className="erro" role="alert">{erro}</p>}
   <div className="toolbar"><button className="btn" disabled={!dirty||ocupado} onClick={()=>setRascunho(rascunhoDe(base.configuracao))}>Descartar alterações</button><button className="btn primary" disabled={travado||!dirty||problemas.length>0} onClick={()=>void salvar()}><Check size={16}/>Salvar passagem para humano</button></div>
  </>}
 </section>;
}
