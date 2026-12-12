import type {CredenciaisVoz} from './operacao-ferramentas';

/** Reserva do limite do dia para cada áudio transcrito, em centavos de dólar.
 * A ElevenLabs cobra cerca de US$ 0,20 por hora de áudio (já foi US$ 0,40):
 * 2 centavos cobrem um áudio de 3 minutos mesmo no preço antigo. */
export const CUSTO_TRANSCRICAO_CENTAVOS=2;

type VozConfigurada={apiKey?:unknown;voiceId?:unknown;model?:unknown;transcricaoHabilitada?:unknown};

/** Credencial de voz da Donatella. Fora do modo painel, vale a credencial salva.
 * No modo painel, a transcrição de áudio de cliente só liga com
 * voz.transcricaoHabilitada=true. A resposta em áudio continua presa a
 * voz.sinteseHabilitada, à parte. */
export function credencialVozOperacao(voz:VozConfigurada|null|undefined,painelDonatellaPreparado:boolean):Pick<CredenciaisVoz,'chave'|'vozId'|'modelo'>|undefined{
 if(!voz||typeof voz.apiKey!=='string'||!voz.apiKey)return undefined;
 if(painelDonatellaPreparado&&voz.transcricaoHabilitada!==true)return undefined;
 return {chave:voz.apiKey,vozId:typeof voz.voiceId==='string'&&voz.voiceId?voz.voiceId:undefined,modelo:typeof voz.model==='string'&&voz.model?voz.model:undefined};
}
