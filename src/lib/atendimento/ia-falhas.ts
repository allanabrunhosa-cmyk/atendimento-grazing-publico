/** Por que as chamadas à IA estão falhando e quando avisar a equipe. Regras puras,
 * usadas no servidor, ao montar o alerta, e no painel, ao escrever o aviso.
 * O motivo sai do status HTTP e do tipo ou código do erro do provedor, nunca do
 * texto do erro: o texto muda sem aviso e pode trazer trechos do pedido. */

export type MotivoFalhaIA='chave_recusada'|'sem_permissao'|'sem_credito'|'limite_gasto'|'limite_taxa'|'modelo_indisponivel'|'pedido_recusado'|'sobrecarga'|'erro_provedor'|'sem_resposta'|'recusa_seguranca'|'resposta_invalida';
export const MOTIVOS_FALHA_IA:readonly MotivoFalhaIA[]=['chave_recusada','sem_permissao','sem_credito','limite_gasto','limite_taxa','modelo_indisponivel','pedido_recusado','sobrecarga','erro_provedor','sem_resposta','recusa_seguranca','resposta_invalida'];
/** `paradaMotivo`: o motivo de parada de uma resposta 200 que a leitura recusou. */
export type ErroProvedorIA={statusHttp?:number;erroTipo?:string;erroCodigo?:string;paradaMotivo?:string};

export function motivoFalhaIA({statusHttp:s,erroTipo:t,erroCodigo:c,paradaMotivo:p}:ErroProvedorIA):MotivoFalhaIA{
 // 429 com este código é o teto de gasto do mês, não excesso de chamadas.
 if(c==='enforced_spend_limit_reached')return 'limite_gasto';
 if(s===402||t==='billing_error'||t==='insufficient_quota'||c==='insufficient_quota')return 'sem_credito';
 if(s===undefined||s===408||s===504)return 'sem_resposta';
 if(s===401)return 'chave_recusada';
 if(s===403)return 'sem_permissao';
 if(s===404)return 'modelo_indisponivel';
 if(s===429)return 'limite_taxa';
 if(s===503||s===529)return 'sobrecarga';
 if(s>=500)return 'erro_provedor';
 if(s>=400)return 'pedido_recusado';
 // Resposta 200 em que o modelo parou por um filtro de segurança.
 if(p==='refusal')return 'recusa_seguranca';
 return 'resposta_invalida';
}

const NOME_PROVEDOR:Record<string,string>={anthropic:'Anthropic',google:'Google',openai:'OpenAI'};
/** Frase curta do motivo e o que fazer, para o aviso do painel. */
export function textoFalhaIA(motivo:MotivoFalhaIA,provedor:string){
 const nome=NOME_PROVEDOR[provedor]??'provedor',console=`no console da ${nome}`;
 const textos:Record<MotivoFalhaIA,{motivo:string;acao:string}>={
  chave_recusada:{motivo:`a ${nome} recusou a chave da API`,acao:'A chave pode ter sido revogada ou ser de outra organização. Troque a chave no servidor.'},
  sem_permissao:{motivo:'a chave não tem permissão para usar este modelo',acao:`Confira a organização e o workspace da chave ${console}.`},
  sem_credito:{motivo:'a conta da API está sem crédito',acao:`Confira o saldo em Billing ${console}.`},
  limite_gasto:{motivo:'a conta da API chegou ao limite de gasto do mês',acao:`Confira Limits ${console}.`},
  limite_taxa:{motivo:`a ${nome} está limitando o número de chamadas por minuto`,acao:`Confira Rate limits ${console}. Se passar sozinho, este aviso some na próxima resposta.`},
  modelo_indisponivel:{motivo:'o modelo configurado não está disponível para esta conta',acao:'Troque o modelo em Donatella › Agente & IA.'},
  pedido_recusado:{motivo:`a ${nome} recusou o pedido`,acao:`Confira o saldo em Billing ${console}. Se estiver em dia, o pedido precisa ser revisto no código.`},
  sobrecarga:{motivo:`a ${nome} está sobrecarregada`,acao:'Costuma passar sozinho. Este aviso some na próxima resposta.'},
  erro_provedor:{motivo:`a ${nome} respondeu com erro interno`,acao:'Costuma passar sozinho. Este aviso some na próxima resposta.'},
  sem_resposta:{motivo:`a ${nome} não respondeu a tempo`,acao:'Confira a conexão do servidor com a internet.'},
  recusa_seguranca:{motivo:`a ${nome} se recusou a responder por segurança`,acao:'Costuma ser o conteúdo de uma conversa só, não uma queda da IA. O aviso some na próxima resposta que der certo.'},
  resposta_invalida:{motivo:`a resposta da ${nome} veio num formato inesperado`,acao:'A leitura da resposta precisa ser revista no código.'},
 };
 return textos[motivo];
}

export type ChamadaIARegistrada=ErroProvedorIA&{resultado:'concluida'|'truncada'|'incerta'|'recusada';em:Date|string;provedor:string};
export type FalhaSeguidaIA={motivo:MotivoFalhaIA;provedor:string;falhas:number;desde:string;ultimaEm:string;statusHttp?:number};
/** Três falhas seguidas, sem resposta no meio: uma falha solta (sobrecarga de um
 * minuto) não chama a equipe. */
export const MIN_FALHAS_SEGUIDAS_IA=3;
/** Sem chamada nova há mais de um dia, o aviso sai: a Donatella pode estar pausada. */
export const JANELA_FALHA_IA_MS=24*3600000;
const iso=(v:Date|string)=>new Date(v).toISOString();

/** Recebe as chamadas concluídas da mais nova para a mais antiga. Avisa quando as
 * últimas falharam em sequência; o motivo é o da falha mais recente. */
export function falhaSeguidaIA(chamadas:readonly ChamadaIARegistrada[],agora:number):FalhaSeguidaIA|null{
 const falhas:ChamadaIARegistrada[]=[];
 for(const c of chamadas){if(c.resultado==='concluida'||c.resultado==='truncada')break;falhas.push(c);}
 const ultima=falhas[0],primeira=falhas.at(-1);
 if(falhas.length<MIN_FALHAS_SEGUIDAS_IA||!ultima||!primeira||!(agora-Date.parse(iso(ultima.em))<=JANELA_FALHA_IA_MS))return null;
 return {motivo:motivoFalhaIA(ultima),provedor:ultima.provedor,falhas:falhas.length,desde:iso(primeira.em),ultimaEm:iso(ultima.em),...(ultima.statusHttp!==undefined?{statusHttp:ultima.statusHttp}:{})};
}
