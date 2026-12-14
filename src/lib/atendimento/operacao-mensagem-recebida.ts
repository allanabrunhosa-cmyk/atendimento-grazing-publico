import {objetoOperacao} from './operacao-tipos';
import type {PedidoContatosCompartilhadosOperacao} from './operacao-contatos-compartilhados';

export const AVISO_REACAO_INDISPONIVEL='Reação recebida, mas não foi possível identificar o emoji.';
export const AVISO_META_FORMATO_NAO_SUPORTADO='O WhatsApp informou que esta mensagem usa um formato não suportado e não entregou conteúdo utilizável. Peça ao cliente para reenviar como texto, áudio ou arquivo.';
export const AVISO_MENSAGEM_RECEBIDA_INDISPONIVEL='O conteúdo desta mensagem não está disponível neste atendimento. Peça ao cliente para reenviar como texto, áudio ou arquivo.';
export const AVISO_ALBUM_RECEBIDO='Álbum recebido. As fotos e os vídeos do álbum aparecem como mensagens separadas nesta conversa.';
type SnapshotRecebida={versao:1;formato:'reaction';estado:'emoji'|'removida'|'invalida';emoji?:string}|{versao:1;formato:'meta_nao_suportada'|'indisponivel'|'album'};
export type ProjecaoMensagemRecebidaOperacao={conteudo:string;metadados:{tipoOriginal:string;projecaoRecebida:SnapshotRecebida}};
export type PedidoProjecaoRecebidaOperacao=PedidoContatosCompartilhadosOperacao;
export type LeitorProjecoesRecebidasOperacao=(pedidos:PedidoProjecaoRecebidaOperacao[])=>Promise<Map<string,ProjecaoMensagemRecebidaOperacao>>;
const tipoSeguro=(v:unknown)=>typeof v==='string'&&/^[a-z_]{1,80}$/.test(v)?v:'desconhecido';
const emojiValido=(v:unknown):v is string=>typeof v==='string'&&v.length<=128&&/[\p{Extended_Pictographic}\p{Regional_Indicator}\u20e3]/u.test(v)&&/^[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Component}\u200d]+$/u.test(v);
const textoSnapshot=(p:SnapshotRecebida)=>p.formato==='reaction'?p.estado==='emoji'?`Reagiu com ${p.emoji}`:p.estado==='removida'?'Reação removida.':AVISO_REACAO_INDISPONIVEL:p.formato==='album'?AVISO_ALBUM_RECEBIDO:p.formato==='meta_nao_suportada'?AVISO_META_FORMATO_NAO_SUPORTADO:AVISO_MENSAGEM_RECEBIDA_INDISPONIVEL;
/** A Meta entrega o invólucro 131051 sem tipo nem conteúdo. Não há o que responder:
 * a mensagem fica no histórico, mas não reabre conversa nem vira pendência. */
export const mensagemSemConteudoMetaOperacao=(metadados:Record<string,unknown>)=>objetoOperacao(metadados.projecaoRecebida)&&metadados.projecaoRecebida.formato==='meta_nao_suportada';
/** Reação a uma mensagem: fica no histórico, mas não é pedido do cliente. Não muda a
 * versão da conversa, para não derrubar a resposta que está sendo preparada, e não
 * chama a Donatella nem o consultor. */
export const mensagemReacaoOperacao=(metadados:Record<string,unknown>)=>objetoOperacao(metadados.projecaoRecebida)&&metadados.projecaoRecebida.formato==='reaction';
/** Invólucro de álbum: as fotos e os vídeos chegam em mensagens próprias, e cada
 * foto a Donatella lê. O invólucro fica no histórico e reabre a conversa, mas não
 * chama a Donatella (virava revisão humana), não muda a versão da conversa (para
 * não derrubar a resposta da foto que chega junto) e não entra no histórico que
 * vai ao modelo (lá ele dizia "não consigo ver as fotos do álbum"). */
export const mensagemAlbumOperacao=(metadados:Record<string,unknown>)=>objetoOperacao(metadados.projecaoRecebida)&&metadados.projecaoRecebida.formato==='album';
/** Mesmo critério em SQL, para a mensagem com o alias informado. */
export const sqlMensagemAlbumOperacao=(alias:string)=>`(${alias}.tipo='unsupported' AND coalesce(${alias}.metadados->'projecaoRecebida'->>'formato','')='album')`;
export const SQL_MENSAGEM_SEM_CONTEUDO_META="(m.tipo='unsupported' AND m.metadados->'projecaoRecebida'->>'formato'='meta_nao_suportada')";
/** Somente campos conhecidos viram projeção. O recibo durável conserva o original. */
export function projetarMensagemRecebidaOperacao(item:Record<string,unknown>):ProjecaoMensagemRecebidaOperacao{
 const tipoOriginal=tipoSeguro(item.type);let projecaoRecebida:SnapshotRecebida={versao:1,formato:'indisponivel'};
 if(item.type==='reaction'){
  const r=objetoOperacao(item.reaction)?item.reaction:{},alvo=typeof r.message_id==='string'&&/^wamid\.[A-Za-z0-9_+/=-]{1,500}$/.test(r.message_id);
  projecaoRecebida={versao:1,formato:'reaction',estado:'invalida'};
  if(alvo&&r.emoji==='')projecaoRecebida={versao:1,formato:'reaction',estado:'removida'};
  else if(alvo&&emojiValido(r.emoji))projecaoRecebida={versao:1,formato:'reaction',estado:'emoji',emoji:r.emoji};
 }else if(item.type==='unsupported'&&objetoOperacao(item.unsupported)&&item.unsupported.type==='album')projecaoRecebida={versao:1,formato:'album'};
 // A Meta envia o álbum como invólucro sem conteúdo; as mídias chegam em mensagens próprias.
 else if(item.type==='unsupported'&&Array.isArray(item.errors)&&item.errors.some(e=>objetoOperacao(e)&&(e.code===131051||e.code==='131051')))projecaoRecebida={versao:1,formato:'meta_nao_suportada'};
 return {conteudo:textoSnapshot(projecaoRecebida),metadados:{tipoOriginal,projecaoRecebida}};
}
/** O leitor externo não pode impor texto livre nem ampliar o DTO com o JSON original. */
export function normalizarProjecaoRecebidaOperacao(v:unknown):ProjecaoMensagemRecebidaOperacao|null{
 if(!objetoOperacao(v)||!objetoOperacao(v.metadados)||!objetoOperacao(v.metadados.projecaoRecebida))return null;
 const p=v.metadados.projecaoRecebida;if(p.versao!==1)return null;let snapshot:SnapshotRecebida;
 if(p.formato==='reaction')snapshot=p.estado==='removida'?{versao:1,formato:'reaction',estado:'removida'}:p.estado==='emoji'&&emojiValido(p.emoji)?{versao:1,formato:'reaction',estado:'emoji',emoji:p.emoji}:{versao:1,formato:'reaction',estado:'invalida'};
 else if(p.formato==='meta_nao_suportada'||p.formato==='indisponivel'||p.formato==='album')snapshot={versao:1,formato:p.formato};else return null;
 return {conteudo:textoSnapshot(snapshot),metadados:{tipoOriginal:tipoSeguro(v.metadados.tipoOriginal),projecaoRecebida:snapshot}};
}
export function textoMensagemRecebidaOperacao(v:Record<string,unknown>){
 if(typeof v.conteudo==='string'&&v.conteudo.trim())return v.conteudo;
 const projetada=normalizarProjecaoRecebidaOperacao(v);if(projetada)return projetada.conteudo;
 return objetoOperacao(v.metadados)&&v.metadados.tipoOriginal==='reaction'?AVISO_REACAO_INDISPONIVEL:AVISO_MENSAGEM_RECEBIDA_INDISPONIVEL;
}
