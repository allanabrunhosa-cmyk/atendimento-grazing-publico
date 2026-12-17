import 'server-only';
import type {EsforcoIA} from './ia-modelos';

export type ProvedorIA='anthropic'|'google'|'openai';
export type ImagemIA={mime:'image/jpeg'|'image/png'|'image/webp'|'image/gif';base64:string};
export type ChamadaIA={id:string;type:'function';function:{name:string;arguments:string}};
/** Itens opacos da resposta anterior. Somente o servidor os guarda para o
 * próximo passo; não são instruções, ferramentas adicionais ou logs públicos. */
export type ContinuidadeIA={provedor:ProvedorIA;modelo:string;itens:Record<string,unknown>[]};
export type MensagemIA={role:'user'|'assistant'|'tool';content:string|null;tool_calls?:ChamadaIA[];tool_call_id?:string;continuidade?:ContinuidadeIA;imagem?:ImagemIA};
export type FerramentaIA={type:'function';function:{name:string;description:string;parameters:Record<string,unknown>}};
export type PedidoIADireta={provedor?:ProvedorIA;chave:string;modelo:string;sistema:string;mensagens:MensagemIA[];ferramentas?:FerramentaIA[];maxTokens:number;imagem?:ImagemIA;signal?:AbortSignal;/** Formato obrigatório da resposta, nos modelos que o garantem. */esquema?:Record<string,unknown>;/** Ignorado nos modelos que não aceitam. */esforco?:EsforcoIA;/** Onde termina a parte fixa do sistema (site, prompt, regras), que fica em cache no provedor entre as chamadas. O que vem depois muda a cada mensagem. Só a Anthropic usa. */sistemaCacheAte?:number};
/** Nas falhas, `statusHttp`, `erroTipo` e `erroCodigo` dizem por que o provedor recusou
 * (ex.: 401 authentication_error, 429 enforced_spend_limit_reached). O texto do erro
 * nunca é guardado: pode trazer trechos do pedido e muda sem aviso. Numa resposta 200
 * que a leitura recusou, `paradaMotivo`, `recusaCategoria` e `blocos` guardam só o
 * formato (motivo de parada, categoria da recusa e tipos de bloco), nunca o texto. */
export type ConsumoIA={observado:boolean;tokensEntrada?:number;tokensSaida?:number;tokensTotal?:number;tokensCacheLeitura?:number;tokensCacheGravacao?:number;tokensRaciocinio?:number;tokensFerramentas?:number;modeloObservado?:string;respostaId?:string;requisicaoId?:string;statusHttp?:number;erroTipo?:string;erroCodigo?:string;paradaMotivo?:string;recusaCategoria?:string;blocos?:string};
export type ObservacaoConsumoIA={provedor:ProvedorIA;modelo:string;resultado:'concluida'|'truncada'|'incerta'|'recusada';consumo:ConsumoIA};
export type RegistrarConsumoIA=(observacao:ObservacaoConsumoIA)=>Promise<void>|void;
export type RespostaIADireta={conteudo:string;chamadas:ChamadaIA[];truncada:boolean;modelo:string;provedor:ProvedorIA;consumo:ConsumoIA;continuidade?:ContinuidadeIA};
/** A resposta chegou (HTTP 200), mas a leitura recusou. Leva só o formato. */
export class RespostaForaDoFormatoIA extends Error{
 constructor(readonly formato:Pick<ConsumoIA,'paradaMotivo'|'recusaCategoria'|'blocos'>){super('IA_RESPOSTA_INVALIDA');this.name='RespostaForaDoFormatoIA';}
}
export class FalhaProvedorIA extends Error{
 constructor(readonly provedor:ProvedorIA,readonly modelo:string,readonly resultado:'incerto'|'recusado',readonly consumo:ConsumoIA={observado:false}){super('IA_INDISPONIVEL');this.name='FalhaProvedorIA';}
}
export function mensagemAssistenteIA(resposta:RespostaIADireta):MensagemIA{
 return {role:'assistant',content:resposta.conteudo||null,...(resposta.chamadas.length?{tool_calls:structuredClone(resposta.chamadas)}:{}),...(resposta.continuidade?{continuidade:structuredClone(resposta.continuidade)}:{})};
}
/** Continuação explícita, mesmo provedor e mesmo modelo. Preserva a imagem do
 * turno anterior e os itens nativos; não executa funções nem retransmite falhas. */
export function continuarPedidoIADireta(pedido:PedidoIADireta,resposta:RespostaIADireta,resultados:{id:string;conteudo:string}[]):PedidoIADireta{
 if(resposta.truncada||!resposta.chamadas.length||resposta.provedor!==(pedido.provedor??'anthropic')||resposta.modelo!==pedido.modelo||resultados.length!==resposta.chamadas.length||new Set(resultados.map(r=>r.id)).size!==resultados.length||resultados.some(r=>!resposta.chamadas.some(c=>c.id===r.id)||typeof r.conteudo!=='string'||r.conteudo.length>64000))throw Error('IA_CONTINUIDADE_INVALIDA');
 const mensagens=structuredClone(pedido.mensagens);if(pedido.imagem){const ultima=mensagens.at(-1);if(!ultima||ultima.role!=='user'||ultima.imagem)throw Error('IA_CONTINUIDADE_INVALIDA');ultima.imagem=structuredClone(pedido.imagem);}
 return {...pedido,imagem:undefined,mensagens:[...mensagens,mensagemAssistenteIA(resposta),...resultados.map(r=>({role:'tool' as const,tool_call_id:r.id,content:r.conteudo}))]};
}
