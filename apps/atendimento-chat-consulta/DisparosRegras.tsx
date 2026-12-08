import {useRef,useState} from 'react';
import {Ban,Clock,MessageSquare,Save,ShieldCheck,ShoppingBag,Users,Zap} from 'lucide-react';
import {LIMITE_NUMEROS_EQUIPE_DISPARO,chaveTelefoneDisparo,formatarTelefoneDisparo,telefoneDisparo,type RegrasDisparo} from '../../src/lib/atendimento/operacao-disparos';
import {ErroOperacao,limparTextoOperacao,mensagemErroOperacao,type ClienteOperacao} from './operacao-api';

type Propriedades={cliente:ClienteOperacao;regras:RegrasDisparo;versao:number;pode:boolean;falhar:(e:unknown)=>void;avisar:(s:string)=>void;salvas:()=>void};
const HORAS=Array.from({length:18},(_,i)=>i+6);
const palavrasDoTexto=(t:string)=>[...new Set(t.split(',').map(p=>p.trim()).filter(Boolean))].slice(0,30);
/** Um número por linha. Devolve os válidos sem repetição e as linhas que não são telefone. */
function numerosDoTexto(t:string){
 const linhas=t.split(/[\n;]+/).map(l=>l.trim()).filter(Boolean),validos=new Map<string,string>(),invalidos:string[]=[];
 for(const l of linhas){const n=telefoneDisparo(l);if(!n)invalidos.push(l);else if(!validos.has(chaveTelefoneDisparo(n)))validos.set(chaveTelefoneDisparo(n),n);}
 return {numeros:[...validos.values()],invalidos};
}
const textoDosNumeros=(n:string[])=>n.map(formatarTelefoneDisparo).join('\n');

/** Regras que valem para toda campanha. Elas protegem o número, que é o mesmo do atendimento. */
export default function DisparosRegras({cliente,regras,versao,pode,falhar,avisar,salvas}:Propriedades){
 const [r,setR]=useState(regras),[palavras,setPalavras]=useState(regras.palavras.join(', ')),[equipe,setEquipe]=useState(textoDosNumeros(regras.numerosEquipe)),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 const idempotencia=useRef<string|null>(null);
 const numeros=numerosDoTexto(equipe),demais=numeros.numeros.length>LIMITE_NUMEROS_EQUIPE_DISPARO;
 const alterado=JSON.stringify({...r,palavras:palavrasDoTexto(palavras),numerosEquipe:numeros.numeros})!==JSON.stringify(regras);
 const mudar=(m:Partial<RegrasDisparo>)=>{setR(v=>({...v,...m}));idempotencia.current=null;};
 const horarioInvalido=r.fim<=r.inicio;
 async function salvar(){
  idempotencia.current??=crypto.randomUUID();setOcupado(true);setErro('');
  try{await cliente.salvarRegrasDisparo({regras:{...r,palavras:palavrasDoTexto(palavras),numerosEquipe:numeros.numeros},versao,idempotencia:idempotencia.current});idempotencia.current=null;avisar('Regras salvas.');salvas();}
  catch(e){if(e instanceof ErroOperacao&&e.codigo==='LOGIN')falhar(e);else setErro(e instanceof ErroOperacao&&e.codigo==='CONFLITO'?'Alguém mudou as regras enquanto você editava. Atualize a tela para ver a versão nova.':mensagemErroOperacao(e));}
  finally{setOcupado(false);}
 }
 const marcar=(campo:keyof RegrasDisparo,rotulo:string)=><label className="disparos-marcar"><input type="checkbox" checked={r[campo] as boolean} disabled={!pode} onChange={e=>mudar({[campo]:e.target.checked})}/>{rotulo}</label>;
 const numero=(campo:keyof RegrasDisparo,opcoes:number[],rotulo:(n:number)=>string,nome:string)=><select className="field" aria-label={nome} value={r[campo] as number} disabled={!pode} onChange={e=>mudar({[campo]:Number(e.target.value)})}>{opcoes.map(n=><option key={n} value={n}>{rotulo(n)}</option>)}</select>;
 return <>
  <div className="disparos-faixa disparos-tinta-roxo"><ShieldCheck size={17} aria-hidden="true"/><span>Estas regras valem para toda campanha. Se muita gente bloquear ou denunciar, a Meta baixa a qualidade do número e limita os envios, inclusive os do atendimento.</span></div>
  {!pode&&<div className="disparos-faixa disparos-tinta-aviso"><Ban size={17} aria-hidden="true"/><span>Alterar as regras segue Configurações gerais › Editar no HUB.</span></div>}
  {erro&&<div className="aviso" role="alert">{erro}</div>}
  <div className="disparos-regras">
   <section className="panel disparos-regra"><h3><ShieldCheck size={17} aria-hidden="true"/>Proteção do número</h3><p>Os disparos saem pelo número da Donatella.</p>
    {marcar('pausarQualidade','Pausar todas as campanhas se a qualidade cair para Média')}
    <div className="disparos-em-linha">Pausar a campanha se mais de {numero('pausarDescadastroPct',[1,2,3,5,10],n=>n+'%','Limite de descadastros')} saírem da lista ou bloquearem</div>
    <div className="disparos-em-linha">No começo, até {numero('limiteInicial',[100,300,500,1000,2000],n=>n.toLocaleString('pt-BR')+' contatos','Limite por campanha')} por campanha</div>
   </section>
   <section className="panel disparos-regra"><h3><Clock size={17} aria-hidden="true"/>Quando pode enviar</h3><p>Fora deste horário o disparo pausa e continua no próximo horário permitido.</p>
    <div className="disparos-em-linha"><select className="field" aria-label="Dias permitidos" value={r.dias} disabled={!pode} onChange={e=>mudar({dias:e.target.value as RegrasDisparo['dias']})}><option value="seg_sab">Segunda a sábado</option><option value="seg_sex">Segunda a sexta</option><option value="todos">Todos os dias</option></select></div>
    <div className="disparos-em-linha">das {numero('inicio',HORAS.slice(0,-1),n=>n+'h','Hora de início')} às {numero('fim',HORAS.slice(1),n=>n+'h','Hora de fim')}</div>
    {horarioInvalido&&<p className="disparos-falha" style={{margin:0}}>O fim precisa ser depois do início.</p>}
   </section>
   <section className="panel disparos-regra"><h3><Users size={17} aria-hidden="true"/>Quanto cada cliente recebe</h3><p>Evita cansar a base. Conta qualquer campanha.</p>
    <div className="disparos-em-linha">No máximo {numero('maxPorCliente',[1,2,3],n=>n===1?'1 disparo':n+' disparos','Disparos por cliente')} a cada {numero('intervaloDias',[3,5,7,14,30],n=>n+' dias','Intervalo entre disparos')}</div>
   </section>
   <section className="panel disparos-regra"><h3><Zap size={17} aria-hidden="true"/>Ritmo de envio</h3><p>Mais devagar dá tempo de a equipe e a Donatella darem conta das respostas.</p>
    <div className="disparos-em-linha">Padrão de {numero('ritmo',[10,20,30,40,50,60],n=>n+' por minuto','Ritmo padrão')}</div>
    <div className="disparos-em-linha">Pausar a campanha se mais de {numero('pausarFalhasPct',[5,10,20],n=>n+'%','Limite de falhas')} das mensagens falharem</div>
   </section>
   <section className="panel disparos-regra"><h3><Ban size={17} aria-hidden="true"/>Quem fica de fora sempre</h3><p>Cada campanha mostra quantos saíram por cada motivo.</p>
    <label className="disparos-marcar"><input type="checkbox" checked disabled/>Descadastrados (não dá para desligar)</label>
    {marcar('excluirPedidoAndamento','Pedido em andamento')}
    {marcar('excluirOrcamentoAberto','Orçamento aberto no Pipeline')}
    {marcar('excluirAtendimentoHumano','Conversa com humano ou chamado aberto')}
    {marcar('excluirEquipeInterna','Equipe interna e números de teste')}
    <label className="disparos-ajuda" htmlFor="disparos-equipe">Números da equipe e de teste, um por linha. Os do plantão de chamados já contam.</label>
    <textarea id="disparos-equipe" className="field" rows={3} aria-label="Números da equipe" placeholder={'(11) 98765-4321'} value={equipe} disabled={!pode||!r.excluirEquipeInterna} onChange={e=>{setEquipe(e.target.value.slice(0,2000));idempotencia.current=null;}}/>
    {numeros.invalidos.length>0&&<p className="disparos-falha" style={{margin:0}}>Não é telefone: {numeros.invalidos.slice(0,3).join(', ')}{numeros.invalidos.length>3?'…':''}</p>}
    {demais&&<p className="disparos-falha" style={{margin:0}}>No máximo {LIMITE_NUMEROS_EQUIPE_DISPARO} números.</p>}
   </section>
   <section className="panel disparos-regra"><h3><MessageSquare size={17} aria-hidden="true"/>Palavras que descadastram</h3><p>Além do botão “Parar promoções” do template. Separe por vírgula.</p>
    <textarea className="field" rows={3} aria-label="Palavras que descadastram" maxLength={1200} value={palavras} disabled={!pode} onChange={e=>{setPalavras(limparTextoOperacao(e.target.value,1200));idempotencia.current=null;}}/>
    {marcar('confirmarSaida','A Donatella confirma ao cliente que ele saiu da lista')}
   </section>
   <section className="panel disparos-regra"><h3><ShoppingBag size={17} aria-hidden="true"/>Pedido conta para a campanha</h3><p>Junta o telefone do pedido no site com o de quem recebeu.</p>
    <div className="disparos-em-linha">Se for feito até {numero('janelaPedidoDias',[1,3,7,14],n=>n===1?'1 dia':n+' dias','Janela do pedido')} depois da mensagem</div>
    {marcar('contarUtm','Também pela marcação do link do botão (utm_campaign)')}
   </section>
  </div>
  {pode&&<div className="disparos-rodape"><span className="flex-spacer"/>{alterado&&<span className="muted">Alterações não salvas</span>}<button type="button" className="btn" disabled={!alterado||ocupado} onClick={()=>{setR(regras);setPalavras(regras.palavras.join(', '));setEquipe(textoDosNumeros(regras.numerosEquipe));setErro('');}}>Desfazer</button><button type="button" className="btn primary" disabled={!alterado||ocupado||horarioInvalido||!palavrasDoTexto(palavras).length||numeros.invalidos.length>0||demais} onClick={()=>void salvar()}><Save size={15} aria-hidden="true"/>Salvar regras</button></div>}
 </>;
}
