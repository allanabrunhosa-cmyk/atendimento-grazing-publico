/** O que a equipe respondeu ao cliente depois de uma dúvida da Donatella. O painel
 * propõe guardar esse texto no conhecimento: a pessoa confere e aprova. Regras puras,
 * sem banco, usadas pelo servidor e conferidas pelo painel. */

export type MensagemEquipe = { conteudo: string; autorNome: string | null; criadaEm: string };
export type RespostaEquipe = { texto: string; autorNome: string | null; em: string };

/** Até 3 mensagens da equipe, nas primeiras 24 h depois da dúvida. */
export const LIMITE_MENSAGENS_EQUIPE = 3;
export const LIMITE_TEXTO_EQUIPE = 1500;
export const JANELA_RESPOSTA_EQUIPE_MS = 24 * 60 * 60 * 1000;

const LINK = /https?:\/\/|\bwww\./i;
/** "Sem problemas!", "Perfeito 😊", "Obrigada!": confirma, mas não ensina nada. */
const SO_CONFIRMA = /^(?:(?:ok|okay|certo|certinho|perfeito|combinado|sem problemas?|claro|imagina|de nada|obrigad[oa]|disponha|beleza|show|isso|sim|n[aã]o|bom dia|boa tarde|boa noite|ol[aá]|oi)[\s!.,;:~-]*)+$/iu;
const EMOJI = /[\p{Extended_Pictographic}\p{Emoji_Modifier}‍️]/gu;

/** Mensagem que pode ensinar: tem conteúdo, não é só confirmação, não traz link
 * (produto e preço vêm do site) e não é pergunta de volta ao cliente. */
export function mensagemEnsina(texto: string): boolean {
  const t = texto.replace(EMOJI, ' ').replace(/\s+/g, ' ').trim();
  return t.length >= 15 && !LINK.test(t) && !SO_CONFIRMA.test(t) && !t.endsWith('?');
}

/** Junta, na ordem, as mensagens da equipe que podem ensinar. Sem nenhuma, nada a propor. */
export function respostaDaEquipe(mensagens: MensagemEquipe[]): RespostaEquipe | null {
  const uteis = mensagens.filter(m => typeof m.conteudo === 'string' && mensagemEnsina(m.conteudo)).slice(0, LIMITE_MENSAGENS_EQUIPE);
  if (!uteis.length) return null;
  return { texto: uteis.map(m => m.conteudo.trim()).join('\n').slice(0, LIMITE_TEXTO_EQUIPE), autorNome: uteis[0].autorNome, em: uteis[0].criadaEm };
}

/** Confere o que veio do servidor antes de mostrar no painel. */
export function lerRespostaEquipe(v: unknown): RespostaEquipe | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const r = v as Record<string, unknown>;
  if (typeof r.texto !== 'string' || !r.texto.trim() || r.texto.length > LIMITE_TEXTO_EQUIPE) return undefined;
  if (r.autorNome !== null && (typeof r.autorNome !== 'string' || r.autorNome.length > 200)) return undefined;
  if (typeof r.em !== 'string' || !Number.isFinite(Date.parse(r.em))) return undefined;
  return { texto: r.texto, autorNome: r.autorNome, em: r.em };
}
