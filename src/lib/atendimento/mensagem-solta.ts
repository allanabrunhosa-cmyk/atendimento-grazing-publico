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

/** Sem acento, minúsculas, sem emoji e sem pontuação: "Olá *Grazing Table & Co*, podem me ajudar?"
 * vira "ola grazing table co podem me ajudar". */
const palavras = (texto: string) => normal(texto).replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/\s+/g, ' ').trim();
/** O nome da Grazing como vem na mensagem pronta do anúncio do WhatsApp. */
const NOME_GRAZING = /\bgrazing(?: table)?(?: (?:e|and))?(?: co)?\b/g;
const CUMPRIMENTO = /\b(?:ola+|oi+e*|opa|bom dia|boa tarde|boa noite|tudo (?:bem|bom|certo|joia)|td bem|como vai|pessoal|gente|por favor|por gentileza|pfv?r?)\b/g;
const PEDIDO_DE_AJUDA = [
  /^(?:(?:voces?|vcs?|alguem) )?(?:podem|pode|poderiam|poderia|consegue|conseguem|conseguiria|conseguiriam) me ajudar$/,
  /^me ajud(?:a|e|em)$/,
  /^(?:eu )?(?:preciso|gostaria|queria) de (?:uma )?ajuda$/,
  /^(?:(?:eu )?tenho interesse(?: e)? ?)?(?:(?:(?:eu )?(?:gostaria|queria|quero) (?:de )?(?:receber |ter )?)?(?:mais )?informac(?:ao|oes)|(?:eu )?(?:gostaria|queria|quero) saber mais)$/,
  /^(?:eu )?tenho interesse$/,
];
const FALAR_COM_ATENDENTE = /^(?:(?:eu )?(?:gostaria|queria|quero) (?:de )?)?falar com (?:um |uma |o |a )?(?:atendente|consultora?|vendedora?)$/;
/** Mensagem que abre a conversa sem dizer o que o cliente quer, como as prontas do
 * anúncio: "Olá *Grazing Table & Co*, podem me ajudar?" e "Olá! Tenho interesse e
 * queria mais informações". A Donatella se apresenta e pergunta o que ele procura.
 * "atendente" é só a pronta do anúncio, com o nome da Grazing ("Olá, Grazing Table & Co,
 * gostaria de falar com um atendente"): ela se apresenta e assume a conversa. Escrito
 * pelo próprio cliente, sem o nome, o pedido de atendente continua indo para a equipe. */
export function aberturaGenerica(texto: string): 'ajuda' | 'atendente' | null {
  if (!texto.trim() || texto.length > 160) return null;
  const t = palavras(texto), comNome = /\bgrazing\b/.test(t);
  const resto = t.replace(NOME_GRAZING, ' ').replace(CUMPRIMENTO, ' ').replace(/\s+/g, ' ').trim();
  if (!resto) return comNome ? 'ajuda' : null;
  if (PEDIDO_DE_AJUDA.some(r => r.test(resto))) return 'ajuda';
  return comNome && FALAR_COM_ATENDENTE.test(resto) ? 'atendente' : null;
}

/** A frase que já vem escrita quando o cliente clica no anúncio. */
const PRONTA_DO_ANUNCIO = /ol[aá][\s,!*]*grazing\s+table\s*(?:&|e|and)\s*co\b[\s.,!*]*gostaria\s+de\s+falar\s+com\s+um\s+atendente\b[\s.,!*]*/giu;
const semPronta = (texto: string) => texto.normalize('NFC').replace(PRONTA_DO_ANUNCIO, ' ').trim();
/** A pronta de atendente do anúncio não é pedido de pessoa: é como a conversa abre, e a
 * Donatella assume. "pura" quando vem sozinha; "junto" quando o cliente escreveu mais
 * alguma coisa ("... com um atendente. Vocês aceitam pedido para o dia 31/12?"). */
export function prontaDoAnuncio(texto: string): 'pura' | 'junto' | null {
  if (aberturaGenerica(texto) === 'atendente') return 'pura';
  const resto = semPronta(texto);
  if (resto === texto.normalize('NFC').trim()) return null;
  return !/\p{L}/u.test(resto) || saudacaoSimples(resto) ? 'pura' : 'junto';
}
/** O cliente pediu uma pessoa com as próprias palavras, fora a pronta do anúncio. */
export function pedeAtendente(texto: string): boolean {
  return prontaDoAnuncio(texto) !== 'pura' && /\b(humano|atendente|pessoa de verdade|falar com (?:uma )?pessoa)\b/i.test(semPronta(texto));
}
/** Resposta de reserva para a pronta do anúncio, quando o modelo insiste em chamar a equipe. */
export const TEXTO_ABERTURA_ANUNCIO = 'Olá! Sou a Donatella, assistente virtual da Grazing Table & Co. Posso te ajudar a escolher tábuas e caixas, ver datas e entrega e tirar dúvidas sobre pedidos. Me conta: o que você está procurando?';

/** Sinais de resposta automática de outra empresa: a campanha caiu num WhatsApp
 * Business que responde sozinho ("Agradecemos seu contato", "Em breve retornaremos"). */
const SINAIS_RESPOSTA_AUTOMATICA = [
  /\b(?:agradece(?:mos)?|obrigad[oa]s?) (?:o |pelo |pela |por (?:entrar em |seu |sua )?|seu |sua )(?:contato|mensagem)\b/,
  /\bseja (?:muito )?bem vind[oa]s?\b/,
  /\b(?:em breve|assim que possivel) (?:retornaremos|responderemos|entraremos|daremos|um de nossos|uma de nossas|nossa equipe|sera atendid[oa]|voce sera)\b/,
  /\b(?:nosso|o nosso) horario de atendimento\b|\bfora do (?:nosso )?horario de atendimento\b/,
  /\bcanais de atendimento\b/,
  /\b(?:este|esse) (?:e|eh) o (?:telefone|numero|whatsapp|contato|canal)\b/,
  /\bpara (?:garantir|agilizar|adiantar)\b/,
  /\bnumeros? exclusivos?\b/,
  /\b(?:digite|escolha|selecione) (?:o numero|uma das opcoes|a opcao|uma opcao)\b/,
  /\b(?:como|em que) (?:podemos|posso) (?:te |lhe )?ajudar\b/,
];
/** Resposta automática de empresa: "mensagem automática" já basta; senão, dois sinais
 * juntos. Um só não basta: "Obrigada pelo contato, vou pensar" é de cliente. */
export function respostaAutomaticaDeEmpresa(texto: string): boolean {
  const t = palavras(texto);
  if (t.length < 20) return false;
  if (/\b(?:mensagem|resposta) automatica\b/.test(t)) return true;
  return SINAIS_RESPOSTA_AUTOMATICA.filter(r => r.test(t)).length >= 2;
}
