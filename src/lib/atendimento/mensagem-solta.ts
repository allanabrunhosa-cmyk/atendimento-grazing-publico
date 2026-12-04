/** Mensagens que, sozinhas, não trazem pedido: saudação, "ok", "obrigado", emoji,
 * "?", número ou data. Regras puras, usadas na recepção, na classificação e no
 * orquestrador para que a mensagem solta não vire dúvida nem caso da equipe. */

const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}\u200d\ufe0f\u20e3]/gu;
const normal = (texto: string) => texto.replace(EMOJI, ' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** "Oi", "Olá boa noite!", "Oi, boa tarde", "Bom dia, tudo bem?", "Obrigada!". */
const SAUDACAO = /^(?:(?:ola+|oi+e*|opa|bom\s+dia|boa\s+tarde|boa\s+noite|tudo\s+(?:bem|bom|certo|joia)|como\s+vai|obrigad[oa])[\s!.,?;:~-]*)+$/;
export function saudacaoSimples(texto: string): boolean {
  const t = normal(texto).trim();
  return t.length > 0 && t.length <= 80 && SAUDACAO.test(t);
}

const CONFIRMACAO = new Set(['ok', 'okay', 'okey', 'okk', 'oks', 'obrigado', 'obrigada', 'obrigadao', 'obrigadinho', 'obrigadinha', 'obg', 'brigado', 'brigada', 'valeu', 'vlw', 'perfeito', 'perfeita', 'combinado', 'beleza', 'blz', 'certo', 'certinho', 'entendi', 'entendido', 'otimo', 'otima', 'show', 'top', 'legal', 'maravilha', 'amei', 'joia', 'tranquilo', 'ta', 'bom', 'muito', 'mto', 'mt', 'demais', 'ah', 'ahh']);
/** Só confirma, agradece ou reage, sem pergunta: "ok", "Obrigada!", "Ok, obrigada 😉",
 * "Tá bom", "👍". "Sim", "pode" e "quero" ficam de fora: costumam aceitar uma oferta. */
export function confirmacaoSemPedido(texto: string): boolean {
  if (!texto.trim() || texto.includes('?')) return false;
  const t = normal(texto).replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  if (!t) return true;
  const palavras = t.split(/\s+/);
  return palavras.length <= 6 && palavras.every(p => CONFIRMACAO.has(p) || /^k{2,}$/.test(p) || /^(?:ha){2,}h?$/.test(p) || /^(?:rs)+$/.test(p));
}

/** Nenhuma letra: "?", "???", "2", "07/12", "👍". Sozinha, depende do que veio antes. */
export function mensagemSemLetras(texto: string): boolean {
  const t = texto.trim();
  return t.length > 0 && t.length <= 40 && !/\p{L}/u.test(t);
}

/** Junta a mensagem sem letras às anteriores do cliente que ficaram sem resposta,
 * na ordem em que chegaram: "Vocês entregam em Cajamar," e "?" viram uma pergunta só. */
export function juntarMensagensSemResposta(atual: string, anteriores: string[], limite = 4000): string {
  const partes = [...anteriores, atual].map(s => s.trim()).filter(Boolean);
  while (partes.length > 1 && partes.join('\n').length > limite) partes.shift();
  return partes.join('\n').slice(0, limite);
}

const PERGUNTOU_PESSOAS = /\bquant[ao]s\s+(?:pessoas|convidad[oa]s|adultos)\b|\bpara\s+quant[ao]s\b/;
const SO_PESSOAS = /^(?:(?:so|somente|apenas|para|pra|p\/|somos|sao|serao|seremos|umas?|uns|cerca|de|aproximadamente|em|mais ou menos)\s+)*\d{1,3}(?:\s*(?:pessoas?|convidad[oa]s?|adultos?|pax))?[\s.!]*$/;
/** A Donatella perguntou para quantas pessoas e o cliente respondeu só o número:
 * "2", "17", "somente pra 2". A venda continua no catálogo. */
export function respondeQuantasPessoas(pergunta: string, ultimaDaDonatella?: string): boolean {
  return !!ultimaDaDonatella && PERGUNTOU_PESSOAS.test(normal(ultimaDaDonatella)) && SO_PESSOAS.test(normal(pergunta).trim());
}
