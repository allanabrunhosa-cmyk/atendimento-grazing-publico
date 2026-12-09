import {useRef,useState} from 'react';
import {CalendarClock,Clock,Send,ShieldCheck,TriangleAlert} from 'lucide-react';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogHeader,DialogTitle} from '../../src/components/ui/dialog';
import {capacidadeHojeDisparo,duracaoDisparo,type CampanhaDisparo,type PainelDisparos} from '../../src/lib/atendimento/operacao-disparos';
import {ErroOperacao,mensagemErroOperacao,type ClienteOperacao} from './operacao-api';
import DisparosTeste,{testeDoModelo} from './DisparosTeste';
import {amanhaDezHoras,diaInput,qtd} from './disparos-ui';

type Propriedades={cliente:ClienteOperacao;painel:PainelDisparos;campanha:CampanhaDisparo;fechar:()=>void;falhar:(e:unknown)=>void;avisar:(s:string)=>void;enviada:()=>void};
const TRINTA_DIAS=30*86400000;

/** Envia um rascunho salvo: teste no celular, quando começar e a confirmação com o número de contatos.
 * O servidor confere tudo de novo (teste, número, limite) e as regras da casa a cada contato. */
export default function DisparosEnviar({cliente,painel,campanha:c,fechar,falhar,avisar,enviada}:Propriedades){
 const [testeLocal,setTeste]=useState<string|null>(null),[agendar,setAgendar]=useState(false),[dia,setDia]=useState(()=>diaInput(amanhaDezHoras())),[hora,setHora]=useState('10:00');
 const [confirmacao,setConfirmacao]=useState(''),[ocupado,setOcupado]=useState(false),[erro,setErro]=useState('');
 const chaves=useRef(new Map<string,string>());
 const testeEm=testeDoModelo(painel,c.modeloId,testeLocal),contatos=c.naFila;
 const inicio=agendar?new Date(`${dia}T${hora}:00`):null;
 const inicioValido=!inicio||Number.isFinite(inicio.getTime())&&inicio.getTime()>Date.now()&&inicio.getTime()<=Date.now()+TRINTA_DIAS;
 const acima=contatos>painel.regras.limiteInicial,comercial=c.quemResponde==='comercial';
 const livreHoje=Math.max(0,capacidadeHojeDisparo(painel.numero.limiteDia)-painel.numero.usadosHoje);
 const pronto=!!c.modeloId&&!!testeEm&&inicioValido&&!acima&&!comercial&&contatos>0&&Number(confirmacao)===contatos&&!ocupado;
 function erroDe(e:unknown){if(e instanceof ErroOperacao&&e.codigo==='LOGIN')falhar(e);else setErro(mensagemErroOperacao(e));}
 async function enviar(){
  if(!pronto)return;
  const k=JSON.stringify({agendar,dia,hora,versao:c.versao});let idempotencia=chaves.current.get(k);if(!idempotencia){idempotencia=crypto.randomUUID();chaves.current.set(k,idempotencia);}
  setOcupado(true);setErro('');
  try{const r=await cliente.enviarCampanhaDisparo({id:c.id,versao:c.versao,inicio:inicio?inicio.toISOString():null,confirmacao:contatos,idempotencia});avisar(r.situacao==='agendada'?'Disparo agendado.':'Disparo começou.');enviada();}
  catch(e){if(e instanceof ErroOperacao&&e.codigo==='CONFLITO'){setErro('A campanha mudou enquanto você olhava. Feche e abra de novo.');return;}erroDe(e);}
  finally{setOcupado(false);}
 }
 const radio=(valor:'agora'|'agendar',rotulo:string,ajuda:string)=><label className="disparos-opcao"><input type="radio" name="disparos-enviar-quando" value={valor} checked={agendar===(valor==='agendar')} disabled={ocupado} onChange={()=>setAgendar(valor==='agendar')}/><span>{rotulo}{ajuda&&<small>{ajuda}</small>}</span></label>;
 return <Dialog open onOpenChange={v=>{if(!v&&!ocupado)fechar();}}><DialogContent className="modal disparos-enviar">
  <DialogHeader><DialogTitle>Enviar “{c.nome}”</DialogTitle></DialogHeader>
  <DialogDescription>{qtd(contatos)} contatos · template {c.modeloNome??'—'} · {c.ritmo} por minuto, cerca de {duracaoDisparo(contatos,c.ritmo)}. Na hora de enviar, cada contato passa de novo pelas regras da casa.</DialogDescription>
  {comercial&&<div className="disparos-faixa disparos-tinta-perigo"><TriangleAlert size={16} aria-hidden="true"/><span>Esta campanha manda as respostas direto para o Comercial, que ainda não funciona. Crie de novo com “Donatella responde”.</span></div>}
  {acima&&<div className="disparos-faixa disparos-tinta-perigo"><TriangleAlert size={16} aria-hidden="true"/><span>Passa do limite por campanha das Regras ({qtd(painel.regras.limiteInicial)} contatos). Divida a lista em duas campanhas.</span></div>}
  <DisparosTeste cliente={cliente} painel={painel} modeloId={c.modeloId} variavel={c.variavel} pode={!ocupado} testeEm={testeEm} testado={setTeste} falhar={erroDe} avisar={avisar}/>
  <fieldset className="disparos-campo"><legend>Quando</legend><div className="disparos-opcoes">{radio('agora','Enviar agora','começa assim que confirmar')}{radio('agendar','Agendar','')}</div>
   {agendar&&<div className="disparos-em-linha"><input className="field" type="date" aria-label="Dia do envio" value={dia} disabled={ocupado} onChange={e=>setDia(e.target.value)}/><input className="field" type="time" aria-label="Hora do envio" value={hora} disabled={ocupado} onChange={e=>setHora(e.target.value)}/>{!inicioValido&&<span className="disparos-falha" style={{margin:0}}>Escolha um horário no futuro, em até 30 dias.</span>}</div>}
  </fieldset>
  <div className="disparos-faixa disparos-tinta-roxo"><Clock size={16} aria-hidden="true"/><span>Regra da casa: {painel.regras.dias==='seg_sab'?'segunda a sábado':painel.regras.dias==='seg_sex'?'segunda a sexta':'todos os dias'}, das {painel.regras.inicio}h às {painel.regras.fim}h. Fora disso pausa e continua no próximo horário.</span></div>
  <div className={'disparos-faixa '+(contatos>livreHoje?'disparos-tinta-aviso':'disparos-tinta-ok')}><ShieldCheck size={16} aria-hidden="true"/><span>{contatos>livreHoje?`Hoje ainda cabem ${qtd(livreHoje)} contatos; o resto vai no próximo dia.`:`Cabe no limite de hoje (${qtd(livreHoje)} livres).`} {painel.numero.limiteDia===null?`Sem o limite informado pela Meta, o envio usa no máximo ${qtd(capacidadeHojeDisparo(null))} por dia.`:'O envio fica 20% abaixo do limite da Meta, que conta também as outras conversas do número.'}</span></div>
  <div className="disparos-campo"><label htmlFor="disparos-enviar-confirmacao" className="rotulo">Para confirmar, digite o número de contatos: {contatos}</label><input id="disparos-enviar-confirmacao" className="field" inputMode="numeric" style={{maxWidth:200}} value={confirmacao} disabled={ocupado} onChange={e=>setConfirmacao(e.target.value.replace(/\D/g,'').slice(0,7))}/></div>
  {erro&&<div className="aviso" role="alert">{erro}</div>}
  <div className="toolbar"><DialogClose className="btn" disabled={ocupado}>Voltar</DialogClose><button type="button" className="btn primary" disabled={!pronto} onClick={()=>void enviar()}>{agendar?<CalendarClock size={15} aria-hidden="true"/>:<Send size={15} aria-hidden="true"/>}{agendar?'Agendar disparo':'Enviar agora'}</button></div>
 </DialogContent></Dialog>;
}
