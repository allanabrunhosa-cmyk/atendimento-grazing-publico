import {CircleAlert} from 'lucide-react';
import {textoFalhaIA,type FalhaSeguidaIA} from '../../src/lib/atendimento/ia-falhas';

const quando=(s:string)=>new Date(s).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});

/** Faixa vermelha quando as chamadas à IA falham em sequência. Sem ela, a Donatella
 * fica em silêncio e as mensagens só aparecem como dúvidas. Some sozinha na
 * próxima resposta que a IA conseguir dar. */
export default function AvisoFalhaIA({falha}:{falha:FalhaSeguidaIA|null|undefined}){
 if(!falha)return null;
 const t=textoFalhaIA(falha.motivo,falha.provedor);
 return <div className="aviso aviso-falha-ia" role="alert"><CircleAlert size={18} aria-hidden="true"/><span><strong>A Donatella não está conseguindo responder desde {quando(falha.desde)}.</strong> As últimas {falha.falhas} chamadas à IA falharam{falha.statusHttp&&falha.statusHttp>=400?` (erro ${falha.statusHttp})`:''}: {t.motivo}. {t.acao} Enquanto isso, as mensagens novas vão para Dúvidas e precisam de resposta da equipe.</span></div>;
}
