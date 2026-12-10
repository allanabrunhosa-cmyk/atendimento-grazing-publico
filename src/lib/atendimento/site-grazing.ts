/** Leitor do site da Grazing: a fonte principal da Donatella na conversa.
 * Lê só o que o site publica para qualquer visitante: o catálogo da loja e as
 * páginas de informação (FAQ, contato e entrega, ingredientes, trocas, eventos).
 * Sem credencial, sem escrita. O cadastro do HUB só complementa. */
export type ProdutoSite = { id: number; nome: string; url: string; categorias: string[]; descricao: string; preco: string | null; opcoes: string[]; emEstoque: boolean };
export type PaginaSite = { slug: string; titulo: string; url: string; texto: string };
export type LeitorSite = { catalogo: (signal: AbortSignal) => Promise<ProdutoSite[]>; paginas: (signal: AbortSignal) => Promise<PaginaSite[]> };

/** Páginas de informação lidas para a conversa, na ordem em que ajudam o cliente. */
export const PAGINAS_SITE = ['faq-perguntas-frequentes', 'fale-conosco', 'ingredientes', 'tempo-de-garantia', 'corporativo', 'sobre'] as const;
const VALIDADE_CATALOGO_MS = 5 * 60_000, VALIDADE_PAGINAS_MS = 15 * 60_000, TOLERANCIA_FORA_DO_AR_MS = 6 * 3_600_000, MAX_BYTES = 4_000_000;
const ENTIDADES: Record<string, string> = { amp: '&', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', lt: '<', gt: '>', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', deg: '°' };

/** HTML do site vira texto corrido: sem marcação, sem script e com as entidades resolvidas. */
export function textoHtml(html: unknown, max = 6000): string {
  if (typeof html !== 'string') return '';
  return html.replace(/<(script|style|noscript|svg|form)\b[\s\S]*?<\/\1>/giu, ' ')
    .replace(/<\/(?:p|div|li|h[1-6]|tr|summary|details)>|<br\s*\/?>/giu, '\n').replace(/<[^>]*>/gu, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/giu, (tudo, e: string) => {
      if (e.startsWith('#')) { const n = e[1]?.toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 31 && n <= 0x10ffff ? String.fromCodePoint(n) : ' '; }
      return ENTIDADES[e.toLowerCase()] ?? tudo;
    })
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f ]/gu, ' ').replace(/[ \t]+/gu, ' ').replace(/ ?\n ?/gu, '\n').replace(/\n{2,}/gu, '\n').trim().slice(0, max);
}

const reais = (centavos: number) => { const [inteiro, fracao] = (centavos / 100).toFixed(2).split('.'); return `R$ ${inteiro.replace(/\B(?=(\d{3})+(?!\d))/gu, '.')},${fracao}`; };
function precoSite(p: unknown): string | null {
  if (!p || typeof p !== 'object') return null;
  const v = p as { price?: unknown; currency_code?: unknown; currency_minor_unit?: unknown; price_range?: { min_amount?: unknown; max_amount?: unknown } | null };
  if (v.currency_code !== 'BRL' || v.currency_minor_unit !== 2) return null;
  const numero = (x: unknown) => typeof x === 'string' && /^\d{1,9}$/u.test(x) ? Number(x) : null;
  const minimo = numero(v.price_range?.min_amount), maximo = numero(v.price_range?.max_amount), unico = numero(v.price);
  if (minimo !== null && maximo !== null && minimo !== maximo) return `de ${reais(minimo)} a ${reais(maximo)}, conforme as opções`;
  const valor = minimo ?? unico;
  return valor && valor > 0 ? reais(valor) : null;
}
function produtoSite(bruto: unknown, origem: string): ProdutoSite | null {
  if (!bruto || typeof bruto !== 'object') return null;
  const b = bruto as Record<string, unknown>;
  if (!Number.isSafeInteger(b.id) || typeof b.name !== 'string' || typeof b.permalink !== 'string' || b.is_purchasable === false) return null;
  let url: URL; try { url = new URL(b.permalink); } catch { return null; }
  if (url.origin !== origem) return null;
  const nome = textoHtml(b.name, 160); if (!nome) return null;
  const nomes = (lista: unknown) => Array.isArray(lista) ? lista.flatMap(i => i && typeof i === 'object' && typeof (i as { name?: unknown }).name === 'string' ? [textoHtml((i as { name: string }).name, 80)] : []).filter(Boolean) : [];
  const curta = textoHtml(b.short_description, 1200), longa = textoHtml(b.description, 2400);
  const opcoes = Array.isArray(b.attributes) ? b.attributes.flatMap(a => { const n = nomes([a])[0], termos = nomes((a as { terms?: unknown })?.terms); return n && termos.length ? [`${n}: ${termos.slice(0, 20).join(', ')}`] : []; }).slice(0, 12) : [];
  return { id: b.id as number, nome, url: url.href, categorias: nomes(b.categories).slice(0, 6), descricao: longa.includes(curta) || !curta ? longa : `${curta}\n${longa}`.slice(0, 2400), preco: precoSite(b.prices), opcoes, emEstoque: b.is_in_stock !== false };
}

export function criarLeitorSite(site: string, transporte: typeof fetch = fetch, agora: () => number = Date.now): LeitorSite {
  const origem = new URL(site).origin;
  if (!origem.startsWith('https://')) throw Error('SITE_CONFIGURACAO_INVALIDA');
  async function json(caminho: string, signal: AbortSignal): Promise<unknown> {
    const r = await transporte(origem + caminho, { method: 'GET', headers: { Accept: 'application/json' }, redirect: 'error', signal });
    if (!r.ok) throw Error('SITE_INDISPONIVEL');
    const texto = await r.text(); if (texto.length > MAX_BYTES) throw Error('SITE_RESPOSTA_EXCESSIVA');
    return JSON.parse(texto);
  }
  /** Site fora do ar por pouco tempo não derruba a conversa: vale a última leitura boa. */
  function comMemoria<T>(validade: number, ler: (signal: AbortSignal) => Promise<T[]>) {
    let atual: { em: number; dados: T[] } | undefined;
    return async (signal: AbortSignal): Promise<T[]> => {
      if (atual && agora() - atual.em < validade) return atual.dados;
      try { const dados = await ler(signal); if (!dados.length) throw Error('SITE_SEM_CONTEUDO'); atual = { em: agora(), dados }; return dados; }
      catch { if (atual && agora() - atual.em < TOLERANCIA_FORA_DO_AR_MS) return atual.dados; throw Error('SITE_INDISPONIVEL'); }
    };
  }
  return {
    catalogo: comMemoria<ProdutoSite>(VALIDADE_CATALOGO_MS, async signal => {
      const produtos: ProdutoSite[] = [];
      for (let pagina = 1; pagina <= 4; pagina++) {
        const lote = await json(`/wp-json/wc/store/v1/products?per_page=100&page=${pagina}`, signal);
        if (!Array.isArray(lote)) throw Error('SITE_RESPOSTA_INVALIDA');
        produtos.push(...lote.flatMap(p => produtoSite(p, origem) ?? []));
        if (lote.length < 100) break;
      }
      return produtos;
    }),
    paginas: comMemoria<PaginaSite>(VALIDADE_PAGINAS_MS, async signal => {
      const lidas = await json(`/wp-json/wp/v2/pages?slug=${PAGINAS_SITE.join(',')}&_fields=slug,title,link,content&per_page=20`, signal);
      if (!Array.isArray(lidas)) throw Error('SITE_RESPOSTA_INVALIDA');
      const paginas = lidas.flatMap((p): PaginaSite[] => {
        const b = p as { slug?: unknown; link?: unknown; title?: { rendered?: unknown }; content?: { rendered?: unknown } };
        if (typeof b.slug !== 'string' || !(PAGINAS_SITE as readonly string[]).includes(b.slug) || typeof b.link !== 'string' || !b.link.startsWith(origem + '/')) return [];
        const texto = textoHtml(b.content?.rendered, 5000);
        return texto ? [{ slug: b.slug, titulo: textoHtml(b.title?.rendered, 120) || b.slug, url: b.link, texto }] : [];
      });
      return paginas.sort((a, b) => PAGINAS_SITE.indexOf(a.slug as typeof PAGINAS_SITE[number]) - PAGINAS_SITE.indexOf(b.slug as typeof PAGINAS_SITE[number]));
    }),
  };
}

const semAcento = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR');
const VAZIAS = new Set('para com uma umas uns dos das que qual quais quero queria gostaria preciso tem tenho voce voces produto produtos opcao opcoes pessoa pessoas algo algum alguma tipo sobre mais por favor site link preco valor quanto custa'.split(' '));
/** Palavras úteis da busca. O plural simples cai ("cestas" acha "cesta") e a raiz acha derivados ("natal" acha "natalina"). */
export function termosBuscaSite(consulta: string): string[] {
  return [...new Set((semAcento(consulta).match(/\d{1,4}|[a-z][a-z0-9-]{2,40}/gu) ?? []).filter(t => !VAZIAS.has(t)).map(t => /^\d+$/u.test(t) ? t : t.replace(/(?:oes|aes)$/u, 'ao').replace(/s$/u, '')))].slice(0, 10);
}
/** Busca no catálogo do site por nome, categoria e descrição. Só volta o que casa com a consulta. */
export function buscarNoCatalogoSite(produtos: readonly ProdutoSite[], consulta: string, limite = 8): ProdutoSite[] {
  const termos = termosBuscaSite(consulta); if (!termos.length) return [];
  const pontuados = produtos.map(p => {
    const nome = semAcento(p.nome), categorias = semAcento(p.categorias.join(' ')), descricao = semAcento(p.descricao + ' ' + p.opcoes.join(' '));
    let pontos = 0, casados = 0;
    for (const t of termos) {
      const numero = /^\d+$/u.test(t), tem = (texto: string) => numero ? new RegExp(`(^|[^0-9])${t}([^0-9]|$)`, 'u').test(texto) : texto.includes(t);
      const valor = tem(nome) ? 6 : tem(categorias) ? 5 : !numero && tem(descricao) ? 1 : 0;
      if (valor) casados++; pontos += valor;
    }
    return { p, pontos: pontos + casados * 2, casados };
  }).filter(x => x.pontos > 0);
  const melhor = Math.max(0, ...pontuados.map(x => x.casados));
  // Com várias palavras, quem casa só uma delas na descrição não entra na frente de quem casa quase todas.
  return pontuados.filter(x => x.casados >= Math.max(1, melhor - 1)).sort((a, b) => b.pontos - a.pontos || a.p.nome.localeCompare(b.p.nome, 'pt-BR')).slice(0, limite).map(x => x.p);
}
