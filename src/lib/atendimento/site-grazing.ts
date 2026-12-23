/** Leitor do site da Grazing: a fonte principal da Donatella na conversa.
 * Lê só o que o site publica para qualquer visitante: o catálogo da loja e as
 * páginas de informação (FAQ, contato e entrega, ingredientes, trocas, eventos).
 * Sem credencial, sem escrita. O cadastro do HUB só complementa. */
export type ProdutoSite = { id: number; nome: string; url: string; categorias: string[]; descricao: string; preco: string | null; opcoes: string[]; emEstoque: boolean; imagem?: string };
export type PaginaSite = { slug: string; titulo: string; url: string; texto: string };
/** Frete como o checkout do site calcula para um CEP. */
export type FreteSite =
  | { situacao: 'calculado'; cep: string; endereco: string; valor: string }
  | { situacao: 'fora_da_area'; cep: string; endereco: string }
  | { situacao: 'cep_nao_encontrado' | 'falta_rua' | 'indisponivel'; cep: string };
/** O que o checkout mostra em cada opção (Entrega ou Retirada), lido como visitante. */
export type DiaCheckout = { data: string; dia: string; janelas: string[] };
export type ModoCheckout = { rotuloData: string; primeiraData: string; datasIndisponiveis: string[]; horarios: string[]; dias?: DiaCheckout[] };
export type CheckoutSite = { texto: string; entrega: ModoCheckout | null; retirada: ModoCheckout | null; regras: string[] };
export type LeitorSite = { catalogo: (signal: AbortSignal) => Promise<ProdutoSite[]>; paginas: (signal: AbortSignal) => Promise<PaginaSite[]>; checkout: (signal: AbortSignal) => Promise<CheckoutSite>; dia: (iso: string, signal: AbortSignal) => Promise<DiaSite>; frete: (cep: string, rua: string, signal: AbortSignal) => Promise<FreteSite> };
/** Tira o CEP de um texto livre: "04548-004", "cep 04548004, rua tal". O resto é a rua, se houver. */
export function cepDoTexto(texto: string): { cep: string; rua: string } | null {
  const m = /(?<!\d)(\d{5})[-. ]?(\d{3})(?!\d)/u.exec(texto);
  if (!m) return null;
  const rua = (texto.slice(0, m.index) + ' ' + texto.slice(m.index + m[0].length)).replace(/\bcep\b/giu, ' ').replace(/^[\s,;:.-]+|[\s,;:.-]+$/gu, '').replace(/\s+/gu, ' ');
  return { cep: m[1] + '-' + m[2], rua: /\p{L}{3}/u.test(rua) ? rua.slice(0, 120) : '' };
}

/** Páginas de informação lidas para a conversa, na ordem em que ajudam o cliente. */
export const PAGINAS_SITE = ['pedir', 'faq-perguntas-frequentes', 'fale-conosco', 'ingredientes', 'tempo-de-garantia', 'corporativo', 'sobre'] as const;
/** Páginas de máquina, sem informação para o cliente. Todas as outras páginas publicadas são lidas. */
const PAGINAS_TECNICAS = new Set(['checkout', 'checkout-multi', 'carrinho', 'cart', 'minha-conta', 'my-account', 'finalizar-compra']);
export const paginaPrincipal = (slug: string) => (PAGINAS_SITE as readonly string[]).includes(slug);
const dataBr = (iso: string) => iso.split('-').reverse().join('/');
const METODO: Record<string, string> = { delivery: 'entrega', takeaway: 'retirada', dinein: 'consumo no local' };
/** Lê do HTML do checkout o que o cliente vê na escolha de data e horário de uma opção. */
export function modoCheckout(html: string): ModoCheckout | null {
  const semEntidade = (v: string) => v.replace(/&quot;/gu, '"').replace(/&amp;/gu, '&');
  const campo = /<input[^>]*id="exwfood_date_deli"[^>]*>/u.exec(html)?.[0];
  if (!campo) return null;
  const lista = (texto: string | undefined): string[] => { try { const v: unknown = JSON.parse(semEntidade(texto ?? '[]')); return Array.isArray(v) ? v.filter((d): d is string => typeof d === 'string') : []; } catch { return []; } };
  const primeira = /data-mindate="(\d{4}-\d{2}-\d{2})"/u.exec(campo)?.[1] ?? '';
  const indisponiveis = lista(/data-disdate="([^"]*)"/u.exec(campo)?.[1]).flatMap(d => { const m = /^(\d{2})-(\d{2})-(\d{4})$/u.exec(d); return m ? [`${m[3]}-${m[2]}-${m[1]}`] : []; }).filter(d => !primeira || d >= primeira).sort();
  const seletor = semEntidade(/<select[^>]*id="exwfood_time_deli"[^>]*>/u.exec(html)?.[0] ?? '');
  const horarios = [...seletor.matchAll(/"name-ts":"([^"]{1,40})"/gu)].map(m => m[1]);
  return { rotuloData: textoHtml(/<label for="exwfood_date_deli"[^>]*>([^<]*)/u.exec(html)?.[1] ?? '', 60), primeiraData: primeira ? dataBr(primeira) : '', datasIndisponiveis: indisponiveis.map(dataBr).slice(0, 40), horarios: horarios.slice(0, 40) };
}
/** Um dia consultado no checkout: null quando o calendário daquela opção não deixa escolher o dia. */
export type DiaSite = { data: string; dia: string; entrega: string[] | null; retirada: string[] | null };
/** Lê a data que o cliente disse ("20/12", "20/12/2026", "2026-12-20"). Sem ano, vale a próxima ocorrência a partir de hoje. */
export function dataDoTexto(texto: string, hojeIso: string): string | null {
  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/u.exec(texto), br = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{4}|\d{2}))?\b/u.exec(texto);
  const monta = (a: number, m: number, d: number) => { const v = new Date(Date.UTC(a, m - 1, d)); return v.getUTCFullYear() === a && v.getUTCMonth() === m - 1 && v.getUTCDate() === d ? v.toISOString().slice(0, 10) : null; };
  if (iso) return monta(+iso[1], +iso[2], +iso[3]);
  if (!br) return null;
  if (br[3]) return monta(br[3].length === 2 ? 2000 + +br[3] : +br[3], +br[2], +br[1]);
  const ano = +hojeIso.slice(0, 4), esteAno = monta(ano, +br[2], +br[1]);
  return esteAno && esteAno >= hojeIso ? esteAno : monta(ano + 1, +br[2], +br[1]);
}
const VALIDADE_DIA_MS = 3 * 60_000;
const DIAS_SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const DIAS_LIDOS = 14;
/** Janelas que o checkout oferece para um dia, lidas da resposta que ele dá quando o cliente escolhe a data. */
export function janelasDoDia(resposta: unknown): string[] {
  const html = resposta && typeof resposta === 'object' && typeof (resposta as { html_timesl?: unknown }).html_timesl === 'string' ? (resposta as { html_timesl: string }).html_timesl : '';
  return [...html.matchAll(/<option([^>]*)>([^<]*)</gu)].filter(m => !/\bdisabled\b/u.test(m[1])).map(m => m[2].replace(/\s+/gu, '').trim()).filter(v => /\d/u.test(v)).slice(0, 40);
}
/** Regras de data publicadas pelo checkout: dia que só aceita uma opção e horário especial. */
export function regrasCheckout(html: string): string[] {
  const objeto = (nome: string): Record<string, unknown> => { try { const v: unknown = JSON.parse(new RegExp('var ' + nome + ' = (\\{[^;<]*\\});', 'u').exec(html)?.[1] ?? '{}'); return v && typeof v === 'object' ? v as Record<string, unknown> : {}; } catch { return {}; } };
  const horas = objeto('PixelFoodSpecialHours'), datas = objeto('PixelFoodDates'), regras = new Map<string, string>();
  const so = { ...(datas.rules as Record<string, unknown> | undefined), ...(horas.blockedDates as Record<string, unknown> | undefined) };
  for (const [dia, metodo] of Object.entries(so)) if (/^\d{4}-\d{2}-\d{2}$/u.test(dia) && typeof metodo === 'string' && METODO[metodo]) regras.set(dia + '|so', `${dataBr(dia)}: somente ${METODO[metodo]}; nesse dia as outras opções não aceitam pedido.`);
  for (const [dia, porMetodo] of Object.entries((horas.rules as Record<string, unknown> | undefined) ?? {})) if (/^\d{4}-\d{2}-\d{2}$/u.test(dia) && porMetodo && typeof porMetodo === 'object')
    for (const [metodo, h] of Object.entries(porMetodo as Record<string, { start?: unknown; end?: unknown }>)) if (METODO[metodo] && typeof h?.start === 'string' && typeof h.end === 'string') regras.set(dia + '|' + metodo, `${dataBr(dia)}: horário especial de ${METODO[metodo]}, das ${h.start} às ${h.end}.`);
  return [...regras].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v).slice(0, 40);
}
/** Texto que o cliente lê na tela do checkout: avisos, campos pedidos e formas de pagamento. */
export function textoCheckout(html: string): string {
  const principal = /<main[\s\S]*<\/main>/u.exec(html)?.[0] ?? '';
  return principal.replace(/<(script|style|noscript|select|svg)\b[\s\S]*?<\/\1>/giu, ' ').replace(/<form[^>]*class="[^"]*login[^"]*"[\s\S]*?<\/form>/giu, ' ').replace(/<[^>]*>/gu, ' ')
    .replace(/&#82;&#36;|&#x52;&#x24;/giu, 'R$').replace(/&(?:nbsp|#160);/gu, ' ').replace(/&(?:ldquo|rdquo|quot|#8220|#8221);/gu, '"').replace(/&times;|&#215;/gu, 'x').replace(/&amp;/gu, '&')
    .replace(/"[^"]{0,120}" foi adicionado ao seu carrinho\.?\s*Ver carrinho/gu, ' ').replace(/\d{4}-\d{2}-\d{2}T[\d:+-]+/gu, ' ').replace(/Seu navegador não suporta JavaScript[\s\S]*$/u, ' ').replace(/\s+/gu, ' ').trim().slice(0, 2200);
}
/** Páginas que respondem a um pedido de leitura: pelo endereço, pelo título ou pelo assunto. */
export function buscarPaginasSite(paginas: readonly PaginaSite[], consulta: string, max = 2): PaginaSite[] {
  const plano = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR'), alvo = plano(consulta).trim();
  if (!alvo) return [];
  const termos = (alvo.match(/[\p{L}\p{N}]{3,}/gu) ?? []).slice(0, 8);
  return paginas.map(p => { const slug = plano(p.slug), titulo = plano(p.titulo), texto = plano(p.texto); return { p, pontos: (alvo.includes(slug) || slug === alvo.replace(/\s+/gu, '-') ? 100 : 0) + (titulo && alvo.includes(titulo) ? 60 : 0) + termos.reduce((n, t) => n + (slug.includes(t) ? 12 : 0) + (titulo.includes(t) ? 10 : 0) + (texto.includes(t) ? 3 : 0), 0) }; })
    .filter(v => v.pontos > 0).sort((a, b) => b.pontos - a.pontos).slice(0, max).map(v => v.p);
}
const VALIDADE_CHECKOUT_MS = 5 * 60_000;
const VALIDADE_FRETE_MS = 30 * 60_000, SERVICO_CEP = 'https://viacep.com.br';
const VALIDADE_CATALOGO_MS = 5 * 60_000, VALIDADE_PAGINAS_MS = 5 * 60_000, TOLERANCIA_FORA_DO_AR_MS = 6 * 3_600_000, MAX_BYTES = 4_000_000;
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
/** Foto do próprio site, na versão reduzida quando existe: a original pesa demais num e-mail. */
const fotoDoSite = (v: unknown, origem: string) => { const f = (v ?? {}) as { src?: unknown; thumbnail?: unknown }; return [f.thumbnail, f.src].find((x): x is string => typeof x === 'string' && x.startsWith(origem + '/') && x.length <= 500); };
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
  const foto = Array.isArray(b.images) ? fotoDoSite(b.images[0], origem) : undefined;
  return { ...(foto ? { imagem: foto } : {}), id: b.id as number, nome, url: url.href, categorias: nomes(b.categories).slice(0, 6), descricao: longa.includes(curta) || !curta ? longa : `${curta}\n${longa}`.slice(0, 2400), preco: precoSite(b.prices), opcoes, emEstoque: b.is_in_stock !== false };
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
    let atual: { em: number; dados: T[] } | undefined, renovando: Promise<T[]> | undefined;
    const renovar = (signal: AbortSignal) => renovando ??= (async () => { const dados = await ler(signal); if (!dados.length) throw Error('SITE_SEM_CONTEUDO'); atual = { em: agora(), dados }; return dados; })().finally(() => { renovando = undefined; });
    return async (signal: AbortSignal): Promise<T[]> => {
      if (atual && agora() - atual.em < validade) return atual.dados;
      // Leitura vencida mas recente: a conversa não espera o site. Ela segue com a
      // última leitura boa e a nova chega por trás, para a próxima mensagem.
      if (atual && agora() - atual.em < TOLERANCIA_FORA_DO_AR_MS) { void renovar(AbortSignal.timeout(30_000)).catch(() => undefined); return atual.dados; }
      const leitura = renovar(AbortSignal.timeout(60_000));
      try { return await new Promise<T[]>((ok, erro) => { signal.addEventListener('abort', () => erro(Error('SITE_INDISPONIVEL')), { once: true }); if (signal.aborted) erro(Error('SITE_INDISPONIVEL')); leitura.then(ok, erro); }); } catch { throw Error('SITE_INDISPONIVEL'); }
    };
  }
  /** Sessão de visitante no site: guarda os cookies entre as idas, como um navegador. */
  function novaSessao(signal: AbortSignal) {
    const biscoitos = new Map<string, string>();
    return async (caminho: string, corpo?: URLSearchParams) => {
      const r = await transporte(origem + caminho, { method: corpo ? 'POST' : 'GET', redirect: 'manual', signal, ...(corpo ? { body: corpo.toString() } : {}),
        headers: { ...(corpo ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest' } : {}), ...(biscoitos.size ? { Cookie: [...biscoitos].map(([k, v]) => `${k}=${v}`).join('; ') } : {}) } });
      for (const c of r.headers.getSetCookie?.() ?? []) { const par = c.split(';')[0], i = par.indexOf('='); if (i > 0) biscoitos.set(par.slice(0, i).trim(), par.slice(i + 1)); }
      const texto = await r.text(); if (texto.length > MAX_BYTES) throw Error('SITE_RESPOSTA_EXCESSIVA');
      return texto;
    };
    }
  const janelasEm = (ir: ReturnType<typeof novaSessao>, d: Date) => ir('/wp-admin/admin-ajax.php', new URLSearchParams({ action: 'exwf_time_delivery_slots', date: String(d.getTime() / 1000), loc: '' })).then(t => janelasDoDia(JSON.parse(t)));
  /** Consulta um dia específico como o cliente faria: abre o checkout em cada opção e escolhe a data. */
  async function lerDia(iso: string, signal: AbortSignal): Promise<DiaSite> {
    const ir = novaSessao(signal), d = new Date(iso + 'T00:00:00Z'), data = dataBr(iso);
    const noModo = async (html: string): Promise<string[] | null> => {
      const modo = modoCheckout(html), inicio = /data-mindate="(\d{4}-\d{2}-\d{2})"/u.exec(html)?.[1];
      if (!modo || (inicio && iso < inicio) || new RegExp(`data-disdate="[^"]*${data.replace(/\//gu, '-')}`, 'u').test(html)) return null;
      const janelas = await janelasEm(ir, d);
      return janelas.length ? janelas : null;
    };
    for (const p of (await catalogo(signal)).filter(v => v.emEstoque && !v.opcoes.length).slice(0, 3)) {
      await ir(`/?add-to-cart=${p.id}&quantity=1`);
      const entrega = await ir('/checkout/?change-method=delivery');
      if (!/update_order_review_nonce/u.test(entrega)) continue;
      const naEntrega = await noModo(entrega), retirada = await ir('/checkout/?change-method=takeaway');
      return { data, dia: DIAS_SEMANA[d.getUTCDay()], entrega: naEntrega, retirada: /exwf-order-take[^"]*at-method/u.test(retirada) ? await noModo(retirada) : null };
    }
    throw Error('SITE_CHECKOUT_INDISPONIVEL');
  }
  /** Para cada um dos próximos dias que o calendário aceita, pergunta ao checkout quais janelas ele oferece. */
  async function diasDoModo(ir: ReturnType<typeof novaSessao>, modo: ModoCheckout | null, html: string): Promise<ModoCheckout | null> {
    const inicio = /data-mindate="(\d{4}-\d{2}-\d{2})"/u.exec(html)?.[1];
    if (!modo || !inicio) return modo;
    const bloqueadas = new Set(modo.datasIndisponiveis), base = Date.parse(inicio + 'T00:00:00Z'), dias: DiaCheckout[] = [];
    const datas = Array.from({ length: DIAS_LIDOS }, (_, i) => new Date(base + i * 86_400_000)).filter(d => !bloqueadas.has(dataBr(d.toISOString().slice(0, 10))));
    for (let i = 0; i < datas.length; i += 7) dias.push(...await Promise.all(datas.slice(i, i + 7).map(async (d): Promise<DiaCheckout> => {
      const janelas = await janelasEm(ir, d).catch(() => [] as string[]);
      return { data: dataBr(d.toISOString().slice(0, 10)), dia: DIAS_SEMANA[d.getUTCDay()], janelas };
    })));
    return { ...modo, dias: dias.filter(d => d.janelas.length) };
  }
  /** Simula o que o cliente faz no checkout: põe um produto no carrinho, informa o
   * endereço e lê o "Valor do Frete". Sessão de visitante, descartada ao final; nenhum pedido é criado. */
  async function simularFrete(cep: string, ruaInformada: string, signal: AbortSignal): Promise<FreteSite> {
    const rc = await transporte(`${SERVICO_CEP}/ws/${cep.replace('-', '')}/json/`, { method: 'GET', headers: { Accept: 'application/json' }, redirect: 'error', signal });
    if (!rc.ok) return { situacao: 'indisponivel', cep };
    const via = await rc.json() as { erro?: unknown; logradouro?: unknown; bairro?: unknown; localidade?: unknown; uf?: unknown };
    if (via.erro || typeof via.localidade !== 'string' || typeof via.uf !== 'string') return { situacao: 'cep_nao_encontrado', cep };
    const rua = (typeof via.logradouro === 'string' && via.logradouro.trim()) || ruaInformada, bairro = typeof via.bairro === 'string' ? via.bairro : '';
    if (!rua) return { situacao: 'falta_rua', cep };
    const endereco = [rua, bairro, `${via.localidade}/${via.uf}`].filter(Boolean).join(', ');
    const ir = novaSessao(signal);
    // Qualquer produto simples serve: o frete do site depende só do endereço.
    const candidatos = (await catalogo(signal)).filter(p => p.emEstoque && !p.opcoes.length).slice(0, 3);
    let chave = '';
    for (const p of candidatos) { await ir(`/?add-to-cart=${p.id}&quantity=1`); chave = /"update_order_review_nonce":"([a-z0-9]+)"/u.exec(await ir('/checkout/'))?.[1] ?? ''; if (chave) break; }
    if (!chave) return { situacao: 'indisponivel', cep };
    const cidade = via.localidade, uf = via.uf;
    const distancia = JSON.parse(await ir('/wp-admin/admin-ajax.php', new URLSearchParams({ action: 'exwf_update_shipping_fee_bykm', address: rua, city: `${cidade} - ${uf}`, country: 'BR', loc: '' }))) as { mes?: unknown } | string;
    if (typeof distancia === 'object' && distancia && typeof distancia.mes === 'string' && distancia.mes.trim()) return { situacao: 'fora_da_area', cep, endereco };
    const campos = Object.fromEntries(['billing', 'shipping'].flatMap(t => [[t + '_country', 'BR'], [t + '_postcode', cep], [t + '_address_1', rua], [t + '_neighborhood', bairro], [t + '_city', cidade], [t + '_state', uf]]));
    const revisao = JSON.parse(await ir('/?wc-ajax=update_order_review', new URLSearchParams({ security: chave, country: 'BR', state: uf, postcode: cep, city: cidade, address: rua, address_2: '', s_country: 'BR', s_state: uf, s_postcode: cep, s_city: cidade, s_address: rua, s_address_2: '', has_full_address: 'true', post_data: new URLSearchParams(campos).toString() }))) as { fragments?: Record<string, unknown> };
    const lido = /Valor do Frete\D{0,40}?(\d[\d.,]*\d|\d)/u.exec(textoHtml(Object.values(revisao.fragments ?? {}).filter(v => typeof v === 'string').join(' '), 20000))?.[1];
    // O checkout escreve "1,358.00"; para o cliente vai "R$ 1.358,00".
    const numero = lido ? Number(lido.replace(/,/gu, '')) : NaN;
    return Number.isFinite(numero) && numero >= 0 ? { situacao: 'calculado', cep, endereco, valor: 'R$ ' + numero.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) } : { situacao: 'indisponivel', cep };
  }
  /** Abre o checkout nas duas opções, como o cliente, e guarda o que a tela mostra. */
  async function lerCheckout(signal: AbortSignal): Promise<CheckoutSite[]> {
    const ir = novaSessao(signal);
    for (const p of (await catalogo(signal)).filter(v => v.emEstoque && !v.opcoes.length).slice(0, 3)) {
      await ir(`/?add-to-cart=${p.id}&quantity=1`);
      const entrega = await ir('/checkout/?change-method=delivery');
      if (!/update_order_review_nonce/u.test(entrega)) continue;
      // As janelas de cada dia dependem da opção ativa na sessão: primeiro Entrega, depois Retirada.
      const modoEntrega = await diasDoModo(ir, modoCheckout(entrega), entrega);
      const retirada = await ir('/checkout/?change-method=takeaway');
      const modoRetirada = /exwf-order-take[^"]*at-method/u.test(retirada) ? await diasDoModo(ir, modoCheckout(retirada), retirada) : null;
      return [{ texto: textoCheckout(entrega), entrega: modoEntrega, retirada: modoRetirada, regras: regrasCheckout(entrega) }];
    }
    throw Error('SITE_CHECKOUT_INDISPONIVEL');
  }
  const checkout = comMemoria<CheckoutSite>(VALIDADE_CHECKOUT_MS, lerCheckout);
  const fretes = new Map<string, { em: number; frete: FreteSite }>();
  const diasLidos = new Map<string, { em: number; dia: DiaSite }>();
  const catalogo = comMemoria<ProdutoSite>(VALIDADE_CATALOGO_MS, async signal => {
      const produtos: ProdutoSite[] = [];
      for (let pagina = 1; pagina <= 4; pagina++) {
        const lote = await json(`/wp-json/wc/store/v1/products?per_page=100&page=${pagina}`, signal);
        if (!Array.isArray(lote)) throw Error('SITE_RESPOSTA_INVALIDA');
        produtos.push(...lote.flatMap(p => produtoSite(p, origem) ?? []));
        if (lote.length < 100) break;
      }
      return produtos;
    });
  return {
    catalogo,
    checkout: async signal => (await checkout(signal))[0],
    /** Dia específico, consultado na hora; a mesma data nos minutos seguintes devolve a mesma leitura. */
    dia: async (iso, signal) => {
      const guardado = diasLidos.get(iso);
      if (guardado && agora() - guardado.em < VALIDADE_DIA_MS) return guardado.dia;
      const dia = await lerDia(iso, signal);
      if (diasLidos.size > 200) diasLidos.clear();
      diasLidos.set(iso, { em: agora(), dia });
      return dia;
    },
    /** Mesmo CEP na mesma meia hora devolve o mesmo valor: o que ela disse é o que a conferência relê. */
    frete: async (cep, rua, signal) => {
      const chave = cep + '|' + rua.toLocaleLowerCase('pt-BR'), guardado = fretes.get(chave);
      if (guardado && agora() - guardado.em < VALIDADE_FRETE_MS) return guardado.frete;
      const frete = await simularFrete(cep, rua, signal).catch((): FreteSite => ({ situacao: 'indisponivel', cep }));
      if (frete.situacao === 'calculado' || frete.situacao === 'fora_da_area') { if (fretes.size > 500) fretes.clear(); fretes.set(chave, { em: agora(), frete }); }
      return frete;
    },
    paginas: comMemoria<PaginaSite>(VALIDADE_PAGINAS_MS, async signal => {
      const lidas = await json('/wp-json/wp/v2/pages?_fields=slug,title,link,content&per_page=100', signal);
      if (!Array.isArray(lidas)) throw Error('SITE_RESPOSTA_INVALIDA');
      const paginas = lidas.flatMap((p): PaginaSite[] => {
        const b = p as { slug?: unknown; link?: unknown; title?: { rendered?: unknown }; content?: { rendered?: unknown } };
        if (typeof b.slug !== 'string' || PAGINAS_TECNICAS.has(b.slug) || typeof b.link !== 'string' || !b.link.startsWith(origem + '/')) return [];
        const texto = textoHtml(b.content?.rendered, 9000);
        return texto ? [{ slug: b.slug, titulo: textoHtml(b.title?.rendered, 120) || b.slug, url: b.link, texto }] : [];
      });
      const ordem = (p: PaginaSite) => { const i = (PAGINAS_SITE as readonly string[]).indexOf(p.slug); return i < 0 ? PAGINAS_SITE.length : i; };
      return paginas.sort((a, b) => ordem(a) - ordem(b) || a.titulo.localeCompare(b.titulo, 'pt-BR')).slice(0, 60);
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
