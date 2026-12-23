import {useState} from 'react';
import {FlaskConical} from 'lucide-react';
import {HORAS_TESTE_DISPARO,formatarTelefoneDisparo,type NovaCampanhaDisparo,type PainelDisparos} from '../../src/lib/atendimento/operacao-disparos';
import type {ClienteOperacao} from './operacao-api';
import {quando} from './disparos-ui';

/** Teste mais recente deste template: o feito nesta tela ou um das últimas 24 horas no servidor,
 * que é o que o servidor exige antes de ligar a campanha. */
export function testeDoModelo(painel:PainelDisparos,modeloId:string|null|undefined,local:string|null,agora=Date.now()){
 if(!modeloId)return null;
 const limite=agora-HORAS_TESTE_DISPARO*3600000;
 const datas=[local,...painel.testes.filter(t=>t.modeloId===modeloId).map(t=>t.em)].filter((d):d is string=>!!d&&Date.parse(d)>limite);
 return datas.sort((a,b)=>Date.parse(b)-Date.parse(a))[0]??null;
}

type Propriedades={cliente:ClienteOperacao;painel:PainelDisparos;modeloId:string|null;variavel:NovaCampanhaDisparo['variavel'];pode:boolean;testeEm:string|null;testado:(em:string)=>void;falhar:(e:unknown)=>void;avisar:(s:string)=>void;
 /** Edição de agendada com o mesmo template: o teste feito ao agendar ainda vale. */
 opcional?:boolean};

/** Teste para um número da equipe cadastrado em Regras: a pessoa confere no celular antes de disparar. */
export default function DisparosTeste({cliente,painel,modeloId,variavel,pode,testeEm,testado,falhar,avisar,opcional=false}:Propriedades){
 const numeros=painel.regras.numerosEquipe;
 const [telefone,setTelefone]=useState(''),[ocupado,setOcupado]=useState(false);
 const escolhido=numeros.includes(telefone)?telefone:numeros[0]??'';
 async function testar(){
  if(!modeloId||!escolhido)return;setOcupado(true);
  try{const r=await cliente.testarDisparo({modeloId,variavel,telefone:escolhido,idempotencia:crypto.randomUUID()});testado(r.enviadoEm);avisar(`Teste enviado para ${formatarTelefoneDisparo(escolhido)}.`);}
  catch(e){falhar(e);}finally{setOcupado(false);}
 }
 return <div className="disparos-campo"><span className="rotulo">Teste antes de enviar</span>
  {painel.envio&&!numeros.length?<p className="disparos-ajuda">Cadastre o seu WhatsApp em Regras › Números da equipe. O teste só vai para esses números.</p>:<div className="disparos-faixa-linha">
   {numeros.length>1&&<select className="field" aria-label="Número que recebe o teste" style={{maxWidth:200}} value={escolhido} disabled={!pode||ocupado} onChange={e=>setTelefone(e.target.value)}>{numeros.map(t=><option key={t} value={t}>{formatarTelefoneDisparo(t)}</option>)}</select>}
   <button type="button" className="btn" disabled={!pode||!modeloId||ocupado||!painel.envio||!escolhido} onClick={()=>void testar()}><FlaskConical size={15} aria-hidden="true"/>{testeEm?'Enviar de novo':numeros.length===1?`Enviar teste para ${formatarTelefoneDisparo(numeros[0])}`:'Enviar teste'}</button>
   {testeEm?<span className="disparos-situacao disparos-tinta-ok">Teste enviado {quando(testeEm)}</span>:<span className="disparos-ajuda">{!painel.envio?'Liga junto com o envio.':opcional?'Opcional: o template não mudou.':'Obrigatório antes de confirmar. Confira a mensagem no celular.'}</span>}
  </div>}
 </div>;
}
