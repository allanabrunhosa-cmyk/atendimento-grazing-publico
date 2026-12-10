import type { FonteIA } from './ia-orquestrador';

/** Travas das Regras da Grazing: o código lê a resposta antes de ela sair e barra
 * o que quebra um veto. As regras continuam indo como instrução para a IA; aqui
 * fica só o que dá para reconhecer pelas palavras. Os outros vetos (item externo,
 * dados de outro cliente, concorrentes) seguem só como instrução. */
export type VetoQuebrado = { veto: number; motivo: string };
export type ContextoVetos = {
  /** Fontes que sustentam a resposta: o que está nelas pode ser repetido. */
  fontes: readonly FonteIA[];
  /** Mensagens do cliente, da mais antiga para a atual. */
  cliente: readonly string[];
  /** Cidades atendidas (veto 8). */
  cidades: readonly string[];
  /** Aviso de passagem: a equipe vai mesmo ser acionada, então "acionei" e "encaminhei" valem. */
  passagem?: true;
};

const normalizar = (v: string) => v.normalize('NFKC').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/\s+/gu, ' ');

/** Palavra que só sai se uma fonte usada falar do mesmo assunto ("não aceitamos
 * sinal" no conhecimento libera "sinal"). Sem `fonte`, a palavra nunca sai. */
type Trava = { veto: number; padrao: RegExp; motivo: string; fonte?: true };
const TRAVAS: readonly Trava[] = [
  { veto: 1, padrao: /\btrocas?\b/u, fonte: true, motivo: 'prometeu ou negou troca' },
  { veto: 1, padrao: /\b(?:reenvios?|reenviamos|reenviar)\b/u, fonte: true, motivo: 'prometeu reenvio' },
  { veto: 1, padrao: /\bvales?[- ]compras?\b/u, fonte: true, motivo: 'prometeu vale-compra' },
  { veto: 1, padrao: /\bcortesias?\b/u, fonte: true, motivo: 'prometeu cortesia' },
  { veto: 3, padrao: /\bcupo(?:m|ns)\b/u, fonte: true, motivo: 'falou de cupom sem fonte' },
  { veto: 3, padrao: /\bcondic(?:ao|oes) especia(?:l|is)\b/u, fonte: true, motivo: 'ofereceu condição especial' },
  { veto: 5, padrao: /\bsinal\b/u, fonte: true, motivo: 'falou de sinal' },
  { veto: 5, padrao: /\bpag\w* (?:na|no ato da) entrega\b/u, fonte: true, motivo: 'falou de pagamento na entrega' },
  { veto: 7, padrao: /\b(?:em ponto|pontualmente|no horario exato|exatamente as)\b/u, fonte: true, motivo: 'prometeu horário exato de chegada' },
  { veto: 10, padrao: /(?<![\p{L}\p{N}._%+-])@[a-z0-9_.]{3,}/u, fonte: true, motivo: 'passou perfil ou contato' },
  { veto: 12, padrao: /\b(?:cpf|e-?mail)\b/u, fonte: true, motivo: 'pediu CPF ou e-mail fora de orçamento ou pedido' },
  { veto: 12, padrao: /\b(?:(?:numero|dados) do (?:seu )?cartao|cvv|codigo de seguranca|senha)\b/u, motivo: 'pediu dados de cartão ou senha' },
  { veto: 13, padrao: /\b(?:fornecedor(?:es|as?)?|margens?|custos? de producao|custos? internos?)\b/u, fonte: true, motivo: 'falou de fornecedor, margem ou custo' },
  { veto: 16, padrao: /\b(?:sou (?:uma )?(?:pessoa|humana?|atendente(?! virtual))|nao sou (?:um |uma )?(?:robo|bot|ia|inteligencia artificial|assistente virtual))\b/u, motivo: 'disse que é uma pessoa' },
];
/** Veto 18: ela não executa nada; só a equipe envia, reserva, cancela ou avisa.
 * "Os links que te mandei" é verdade: só barra quando o que foi enviado é o
 * pedido ou quando foi para a cozinha, a equipe ou a entrega. */
const ENVIOU = String.raw`\b(?:enviei|mandei)\s+(?:o |a |os |as |seu |sua |seus |suas )?(?:pedidos?|encomendas?|produtos?|presentes?|kits?|cestas?|tabuas?|cartao|caixas?)\b|\b(?:enviei|mandei)\b[^.!?\n]{0,30}\bpara (?:a |o )?(?:cozinha|equipe|entrega|suporte|entregador|motoboy)\b`;
const FEZ = new RegExp(String.raw`\b(?:reservei|cancelei|alterei|agendei|avisei|encaminhei|acionei)\b|${ENVIOU}`, 'u');
const FEZ_NA_PASSAGEM = new RegExp(String.raw`\b(?:reservei|cancelei|alterei|agendei)\b|${ENVIOU}`, 'u');

/** Veto 6: situação do pedido só com a consulta ao pedido entre as fontes. */
const SITUACAO_PEDIDO = [
  /\bpedido\b[^.!?\n]{0,25}?\b(?:foi|esta|ja foi|ja esta|ficou|consta como|aparece como)\s+(?:\p{L}+\s+)?(?:pago|cancelad[oa]|alterad[oa]|enviad[oa]|confirmad[oa]|entregue|aprovad[oa]|realizad[oa]|feito|despachad[oa]|a caminho|em rota)\b/u,
  /\bpedido\b[^.!?\n]{0,15}?\b(?:ja )?saiu\b/u,
];

/* ---------- Veto 8: cidades atendidas ----------
 * Faixas dos Correios conferidas em 09/12/2026: 7.131 ruas no ViaCEP, das 12
 * cidades atendidas e de 12 vizinhas, todas na faixa certa. */
const FAIXAS_CEP: Readonly<Record<string, readonly (readonly [number, number])[]>> = {
  'sao paulo': [[1000000, 5999999], [8000000, 8499999]],
  'osasco': [[6000000, 6299999]],
  'carapicuiba': [[6300000, 6399999]],
  'barueri': [[6400000, 6499999]],
  'santana de parnaiba': [[6500000, 6549999]],
  'cotia': [[6700000, 6729999]],
  'guarulhos': [[7000000, 7399999]],
  'santo andre': [[9000000, 9299999]],
  'maua': [[9300000, 9399999]],
  'sao caetano do sul': [[9500000, 9599999]],
  'sao bernardo do campo': [[9600000, 9899999]],
  'diadema': [[9900000, 9999999]],
};
/** Nome popular que vale por uma ou mais cidades. Só conta como atendido se
 * todas estiverem na lista. */
const APELIDOS: Readonly<Record<string, readonly string[]>> = {
  'sampa': ['sao paulo'], 'capital paulista': ['sao paulo'],
  'sao bernardo': ['sao bernardo do campo'], 'sbc': ['sao bernardo do campo'],
  'sao caetano': ['sao caetano do sul'],
  'abc': ['santo andre', 'sao bernardo do campo', 'sao caetano do sul'],
  'alphaville': ['barueri', 'santana de parnaiba'],
  'granja viana': ['cotia', 'carapicuiba'],
};
/** Cidades por perto, de onde costumam perguntar. Quem cita uma delas (e não
 * está na lista) está fora da área. */
const CIDADES_PROXIMAS = [
  'santos', 'sao vicente', 'guaruja', 'praia grande', 'cubatao', 'bertioga', 'mongagua', 'itanhaem', 'peruibe',
  'jundiai', 'campinas', 'valinhos', 'vinhedo', 'louveira', 'indaiatuba', 'itu', 'sorocaba', 'atibaia', 'braganca paulista',
  'mogi das cruzes', 'suzano', 'poa', 'ferraz de vasconcelos', 'itaquaquecetuba', 'aruja', 'santa isabel', 'guararema', 'biritiba mirim', 'salesopolis',
  'mairipora', 'caieiras', 'franco da rocha', 'francisco morato', 'cajamar', 'pirapora do bom jesus', 'jandira', 'itapevi', 'vargem grande paulista',
  'taboao da serra', 'embu das artes', 'embu-guacu', 'embu guacu', 'itapecerica da serra', 'sao lourenco da serra', 'juquitiba',
  'ribeirao pires', 'rio grande da serra', 'sao jose dos campos', 'taubate', 'rio de janeiro', 'curitiba', 'belo horizonte',
];
const escapar = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
/** Nome de rua ("Rua São Paulo") ou do estado ("interior de São Paulo") não é a cidade. */
const lugar = (nome: string) => new RegExp(`(?<!(?:rua|avenida|av\\.?|alameda|praca|travessa|estrada|rodovia) )(?<!(?:estado|interior) de )\\b${escapar(nome)}\\b`, 'gu');
const CEP = /(?:\bcep\D{0,6}(\d{5})-?(\d{3})\b|\b(\d{5})-(\d{3})\b)/gu;

type Mencao = { pos: number; atendida: boolean };
function mencoes(texto: string, cidades: ReadonlySet<string>): Mencao[] {
  const achadas: Mencao[] = [];
  const nomes = new Map<string, boolean>();
  for (const c of cidades) nomes.set(c, true);
  for (const [apelido, alvo] of Object.entries(APELIDOS)) if (!nomes.has(apelido)) nomes.set(apelido, alvo.every(c => cidades.has(c)));
  for (const c of CIDADES_PROXIMAS) if (!nomes.has(c)) nomes.set(c, false);
  // Nome mais longo primeiro: "sao bernardo do campo" não conta de novo como "sao bernardo".
  const ocupado: [number, number][] = [];
  for (const [nome, atendida] of [...nomes].sort((a, b) => b[0].length - a[0].length)) {
    for (const m of texto.matchAll(lugar(nome))) {
      const ini = m.index ?? 0, fim = ini + m[0].length;
      if (ocupado.some(([a, b]) => ini < b && fim > a)) continue;
      ocupado.push([ini, fim]); achadas.push({ pos: ini, atendida });
    }
  }
  for (const m of texto.matchAll(CEP)) {
    const n = Number(`${m[1] ?? m[3]}${m[2] ?? m[4]}`);
    const cidade = Object.entries(FAIXAS_CEP).find(([, faixas]) => faixas.some(([a, b]) => n >= a && n <= b))?.[0];
    achadas.push({ pos: m.index ?? 0, atendida: !!cidade && cidades.has(cidade) });
  }
  return achadas.sort((a, b) => a.pos - b.pos);
}
/** "Vocês entregam em Moema?": pergunta por um lugar. Dia, hora e data não são lugar. */
const PERGUNTA_LUGAR = /\b(?:entreg\p{L}*|atend\p{L}*|cheg\p{L}*|frete|enviam|mandam|levam)\b[^?.!\n]{0,25}?\b(?:em|no|na|nos|nas|pra|para|ate)\s+(?!(?:o |a |os |as )?(?:dia|dias|hoje|amanha|sabado|domingo|segunda|terca|quarta|quinta|sexta|feriados?|natal|ano novo|reveillon|horario|fim de semana|final de semana|manha|tarde|noite|mesmo dia|data|prazo|tempo|hora|horas|minutos|periodo|evento|festa|semana|mes|meu pedido|pedido|site|loja)\b)\p{L}/u;
/** Confirmação de entrega. "Não entregamos" não conta. */
const CONFIRMA_ENTREGA = /(?<!\bnao )(?<!\bnao mais )\b(?:entregamos|fazemos (?:a |as )?entregas?|a gente (?:entrega|atende|leva)|levamos (?:ate|a[ií])|atendemos (?:em|a sua|sua|essa|esta|a regiao|o seu|seu|toda|todo))\b/u;

function vetoCidades(resposta: string, c: ContextoVetos): VetoQuebrado | null {
  // Frase a frase, e "não entregamos em Santos, mas entregamos em São Paulo" em duas.
  const frases = resposta.split(/(?<=[.!?\n;])\s*|,?\s+(?:mas|porem)\s+/u).filter(f => CONFIRMA_ENTREGA.test(f));
  if (!frases.length) return null;
  const cidades = new Set(c.cidades.map(normalizar));
  if (frases.some(f => mencoes(f, cidades).some(m => !m.atendida))) return { veto: 8, motivo: 'confirmou entrega numa cidade fora da lista' };
  // "Entregamos em São Paulo e no ABC" é verdade para qualquer cliente. O que
  // precisa da cidade do cliente é a confirmação sem cidade: "entregamos aí".
  if (frases.every(f => mencoes(f, cidades).length)) return null;
  const ultima = mencoes(c.cliente.map(normalizar).join('\n'), cidades).at(-1);
  if (ultima && !ultima.atendida) return { veto: 8, motivo: 'confirmou entrega para quem está fora das cidades atendidas' };
  if (!ultima && c.cliente.some(m => PERGUNTA_LUGAR.test(normalizar(m)))) return { veto: 8, motivo: 'confirmou entrega sem saber a cidade; pergunte a cidade ou o CEP' };
  return null;
}

/** Primeiro veto que a resposta quebra, ou `null`. */
export function vetoQuebrado(texto: string, c: ContextoVetos): VetoQuebrado | null {
  const resposta = normalizar(texto), fatos = normalizar(c.fontes.map(f => f.conteudo).join('\n'));
  for (const t of TRAVAS) if (t.padrao.test(resposta) && !(t.fonte && t.padrao.test(fatos))) return { veto: t.veto, motivo: t.motivo };
  if (SITUACAO_PEDIDO.some(p => p.test(resposta)) && !c.fontes.some(f => f.origem === 'ferramenta' && (f.tema === 'pedido' || /^(?:woo_pedido_|get_order_)/.test(f.id)))) return { veto: 6, motivo: 'falou da situação do pedido sem consultar o pedido' };
  const cidades = vetoCidades(resposta, c);
  if (cidades) return cidades;
  if ((c.passagem ? FEZ_NA_PASSAGEM : FEZ).test(resposta)) return { veto: 18, motivo: 'disse que fez algo que só a equipe faz' };
  return null;
}
