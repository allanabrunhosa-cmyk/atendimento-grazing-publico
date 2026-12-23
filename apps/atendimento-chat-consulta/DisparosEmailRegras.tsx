import {useState} from 'react';
import {FlaskConical,Mail,Save,ShieldCheck,ShoppingBag} from 'lucide-react';
import {LIMITE_EMAILS_EQUIPE,emailDisparo,type PainelEmail} from '../../src/lib/atendimento/operacao-disparos-email';
import {ErroOperacao,mensagemErroOperacao,type ClienteOperacao} from './operacao-api';

export default function DisparosEmailRegras({cliente,painel,pode,falhar,avisar,salvas}:{cliente:ClienteOperacao;painel:PainelEmail;pode:boolean;falhar:(e:unknown)=>void;avisar:(s:string)=>void;salvas:()=>void}){
 const [r,setR]=useState(painel.regras),[equipe,setEquipe]=useState(painel.regras.emailsEquipe.join('\n')),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 const linhas=equipe.split(/[\n;,]+/).map(v=>v.trim()).filter(Boolean),invalidos=linhas.filter(v=>!emailDisparo(v)),emails=[...new Set(linhas.map(v=>emailDisparo(v)).filter((v):v is string=>!!v))];
 const respostas=emailDisparo(r.respostasPara),nova={...r,respostasPara:respostas??r.respostasPara,emailsEquipe:emails},alterado=JSON.stringify(nova)!==JSON.stringify(painel.regras);
 async function salvar(){setOcupado(true);setErro('');try{await cliente.salvarRegrasEmail({regras:nova,versao:painel.versaoRegras,idempotencia:crypto.randomUUID()});avisar('Regras do e-mail salvas.');salvas();}catch(e){if(e instanceof ErroOperacao&&e.codigo==='LOGIN')falhar(e);else setErro(mensagemErroOperacao(e));}finally{setOcupado(false);}}
 const numero=(campo:'intervaloDias'|'pausarFalhasPct'|'janelaPedidoDias',opcoes:number[],rotulo:(n:number)=>string,nome:string)=><select className="field" aria-label={nome} value={r[campo]} disabled={!pode} onChange={e=>setR(v=>({...v,[campo]:Number(e.target.value)}))}>{opcoes.map(n=><option key={n} value={n}>{rotulo(n)}</option>)}</select>;
 return <>
  {erro&&<div className="aviso" role="alert">{erro}</div>}
  <div className="disparos-regras">
   <section className="panel disparos-regra"><h3><Mail size={17} aria-hidden="true"/>Remetente e respostas</h3><p>Os e-mails saem como {painel.remetente.nome}, {painel.remetente.endereco?`de ${painel.remetente.endereco}`:'de um endereço ainda a definir'}.</p><label className="disparos-ajuda" htmlFor="email-respostas">Quem responder escreve para</label><input id="email-respostas" className="field" type="email" value={r.respostasPara} disabled={!pode} onChange={e=>setR(v=>({...v,respostasPara:e.target.value.trim().slice(0,254)}))}/>{!respostas&&r.respostasPara&&<p className="disparos-falha" style={{margin:0}}>Este e-mail não é válido.</p>}</section>
   <section className="panel disparos-regra"><h3><FlaskConical size={17} aria-hidden="true"/>E-mails da equipe</h3><p>Só eles recebem o teste. Um por linha.</p><textarea className="field" rows={3} aria-label="E-mails da equipe" value={equipe} disabled={!pode} onChange={e=>setEquipe(e.target.value.slice(0,3000))}/>{invalidos.length>0&&<p className="disparos-falha" style={{margin:0}}>Não é e-mail: {invalidos.slice(0,3).join(', ')}</p>}{emails.length>LIMITE_EMAILS_EQUIPE&&<p className="disparos-falha" style={{margin:0}}>No máximo {LIMITE_EMAILS_EQUIPE} e-mails.</p>}</section>
   <section className="panel disparos-regra"><h3><ShieldCheck size={17} aria-hidden="true"/>Proteção</h3><p>Quem se descadastrou, marcou como spam ou tem e-mail inexistente fica sempre de fora.</p><div className="disparos-em-linha">Cada cliente recebe no máximo 1 e-mail a cada {numero('intervaloDias',[7,14,21,30],n=>n+' dias','Intervalo entre e-mails')}</div><div className="disparos-em-linha">Pausar se mais de {numero('pausarFalhasPct',[2,5,10],n=>n+'%','Limite de falhas')} não chegarem</div></section>
   <section className="panel disparos-regra"><h3><ShoppingBag size={17} aria-hidden="true"/>Pedido conta para a campanha</h3><p>Pelo link do e-mail ou pelo e-mail usado no pedido.</p><div className="disparos-em-linha">Se for feito até {numero('janelaPedidoDias',[3,7,14,30],n=>n+' dias','Janela do pedido')} depois</div></section>
  </div>
  {pode&&<div className="disparos-rodape"><span className="flex-spacer"/>{alterado&&<span className="muted">Alterações não salvas</span>}<button type="button" className="btn primary" disabled={!alterado||ocupado||!respostas||invalidos.length>0||emails.length>LIMITE_EMAILS_EQUIPE} onClick={()=>void salvar()}><Save size={15} aria-hidden="true"/>Salvar regras</button></div>}
 </>;
}
