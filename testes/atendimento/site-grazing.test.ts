import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { buscarNoCatalogoSite, criarLeitorSite, textoHtml, type ProdutoSite } from '../../src/lib/atendimento/site-grazing';
import { sistemaConversa } from '../../src/lib/atendimento/ia-conversa';
import { problemaRespostaConversa } from '../../src/lib/atendimento/ia-resposta-fundamentada';
import type { TarefaIA } from '../../src/lib/atendimento/ia-orquestrador';
import { ambienteComercial, produtoHub, conversaId, contatoId, configWoo } from './comercial-fixtures';

const site = configWoo.site, sinal = () => new AbortController().signal;
const precos = (centavos: number, faixa?: [number, number]) => ({ price: String(centavos), currency_code: 'BRL', currency_minor_unit: 2, price_range: faixa ? { min_amount: String(faixa[0]), max_amount: String(faixa[1]) } : null });
const naLoja = (extra: Record<string, unknown> = {}) => ({ id: 1, name: 'Grazing para 4 Natalina (tábua de frios)', permalink: site + '/produto/grazing-4-natalina/', short_description: '<p>A tábua em versão de Natal.</p>', description: '<p>A tábua em versão de Natal.</p><p>Presunto cru, salame e arvorezinhas de brie. Serve até 4 pessoas.</p>', prices: precos(39900), categories: [{ name: 'Natal &amp; Ano novo' }], attributes: [], is_purchasable: true, is_in_stock: true, ...extra });
const loja = [
  naLoja(),
  naLoja({ id: 2, name: 'Cesta de café da manhã para 2', permalink: site + '/produto/cesta-2/', short_description: '', description: '<p>Pães, frios, bolo e suco.</p>', prices: precos(22900), categories: [{ name: 'Café da manhã' }] }),
  naLoja({ id: 3, name: 'Mini Bolos Artesanais 6un', permalink: site + '/produto/mini-bolos/', description: '<p>Seis mini bolos.</p>', short_description: '', prices: precos(4500, [4500, 5900]), categories: [{ name: 'Doces' }], attributes: [{ name: 'Sabor', terms: [{ name: 'Cenoura' }, { name: 'Chocolate belga' }] }] }),
  naLoja({ id: 4, name: 'Rascunho fora de venda', permalink: site + '/produto/rascunho/', is_purchasable: false }),
  naLoja({ id: 5, name: 'Link de outro lugar', permalink: 'https://outro.example/produto/x/' }),
];
const paginas = [
  { slug: 'fale-conosco', link: site + '/fale-conosco/', title: { rendered: 'Fale com a gente!' }, content: { rendered: '<style>.x{color:red}</style><h2>Delivery</h2><p>Confira nossa área de entrega: São Paulo e Osasco.</p><p>Retire seu pedido em nosso endereço: Rua Fictícia, 100.</p>' } },
  { slug: 'faq-perguntas-frequentes', link: site + '/faq-perguntas-frequentes/', title: { rendered: 'FAQ &#8211; Perguntas Frequentes' }, content: { rendered: '<p>Posso personalizar a tábua?</p><p>Sim, é possível trocar ingredientes pela lista do site.</p>' } },
  { slug: 'checkout', link: site + '/checkout/', title: { rendered: 'Checkout' }, content: { rendered: '<p>não é página de informação</p>' } },
];
const responder = (u: URL) => u.pathname.endsWith('/wc/store/v1/products') ? Response.json(loja) : u.pathname.endsWith('/wp/v2/pages') ? Response.json(paginas) : new Response(null, { status: 404 });
const tarefa: TarefaIA = { id: 'tarefa_ficticia', atorId: 'service:donatella-ia', empresaId: 'grazing', conversaId, clienteId: contatoId, versao: 1, mensagemOrigemId: 'mensagem_ficticia', pergunta: 'quais produtos de natal vocês têm?', tema: 'produto' };

describe('leitor do site: catálogo e páginas públicas', () => {
  it('lê o catálogo como o visitante vê: nome, categoria, descrição, opções, preço e link', async () => {
    const transporte = vi.fn<typeof fetch>(async u => responder(new URL(String(u)))), leitor = criarLeitorSite(site, transporte);
    const c = await leitor.catalogo(sinal());
    expect(c.map(p => p.nome)).toEqual(['Grazing para 4 Natalina (tábua de frios)', 'Cesta de café da manhã para 2', 'Mini Bolos Artesanais 6un']);
    expect(c[0]).toMatchObject({ categorias: ['Natal & Ano novo'], preco: 'R$ 399,00', url: site + '/produto/grazing-4-natalina/' });
    expect(c[0].descricao).toContain('Serve até 4 pessoas');
    expect(c[2]).toMatchObject({ preco: 'de R$ 45,00 a R$ 59,00, conforme as opções', opcoes: ['Sabor: Cenoura, Chocolate belga'] });
    expect(transporte.mock.calls.every(([, o]) => o?.method === 'GET')).toBe(true);
  });
  it('lê só as páginas de informação, em texto limpo', async () => {
    const p = await criarLeitorSite(site, async u => responder(new URL(String(u)))).paginas(sinal());
    expect(p.map(x => x.slug)).toEqual(['faq-perguntas-frequentes', 'fale-conosco']);
    expect(p[0].titulo).toBe('FAQ – Perguntas Frequentes');
    expect(p[1].texto).toBe('Delivery\nConfira nossa área de entrega: São Paulo e Osasco.\nRetire seu pedido em nosso endereço: Rua Fictícia, 100.');
  });
  it('guarda a leitura por alguns minutos e, com o site fora do ar, usa a última boa', async () => {
    let agora = 0, noAr = true;
    const transporte = vi.fn<typeof fetch>(async u => noAr ? responder(new URL(String(u))) : new Response(null, { status: 503 })), leitor = criarLeitorSite(site, transporte, () => agora);
    await leitor.catalogo(sinal()); await leitor.catalogo(sinal());
    expect(transporte).toHaveBeenCalledTimes(1);
    agora = 6 * 60_000; noAr = false;
    expect(await leitor.catalogo(sinal())).toHaveLength(3);
    agora = 7 * 3_600_000;
    await expect(leitor.catalogo(sinal())).rejects.toThrow('SITE_INDISPONIVEL');
  });
  it('texto do site não carrega script nem marcação', () => {
    expect(textoHtml('<p>Oi&nbsp;<b>cliente</b></p><script>alert(1)</script><p>R$&#160;10</p>')).toBe('Oi cliente\nR$ 10');
  });
});

describe('busca no catálogo do site', () => {
  const c = loja.slice(0, 3).map((p, i): ProdutoSite => ({ id: i + 1, nome: p.name as string, url: p.permalink as string, categorias: [(p.categories as { name: string }[])[0].name.replace('&amp;', '&')], descricao: textoHtml(p.description), preco: 'R$ 1,00', opcoes: [], emEstoque: true }));
  it('acha pela categoria e por palavra derivada: "natal" traz a Natalina', () => {
    expect(buscarNoCatalogoSite(c, 'produtos de natal para a ceia').map(p => p.id)).toEqual([1]);
  });
  it('acha pelo plural e pelo número de pessoas', () => {
    expect(buscarNoCatalogoSite(c, 'cestas para 2 pessoas').map(p => p.id)).toEqual([2]);
    expect(buscarNoCatalogoSite(c, 'bolo').map(p => p.id)).toEqual([3, 2]);
  });
  it('sem correspondência não inventa produto', () => {
    expect(buscarNoCatalogoSite(c, 'sushi')).toEqual([]);
    expect(buscarNoCatalogoSite(c, 'quero um produto')).toEqual([]);
  });
});

describe('a Donatella responde primeiro pelo site', () => {
  it('a busca traz o produto como o site mostra, mesmo sem descrição no HUB; o HUB só complementa', async () => {
    const a = ambienteComercial({ produtos: [produtoHub({ nome: 'Grazing para 4 Natalina', especificacao: 'Montagem em tábua de madeira retornável.', wooProdutoId: null })], resolverWoo: responder });
    const fontes = await a.servico.fontesProdutosConversa(tarefa, 'natal', sinal());
    const produto = fontes.find(f => f.compra)!;
    expect(produto.compra).toEqual({ nome: 'Grazing para 4 Natalina (tábua de frios)', url: site + '/produto/grazing-4-natalina/', preco: 'R$ 399,00' });
    expect(produto.conteudo).toContain('Descrição no site: A tábua em versão de Natal.');
    expect(produto.conteudo).toContain('Categoria no site: Natal & Ano novo');
    expect(produto.conteudo).toContain('Complemento do cadastro interno (use só o que o site não disser): Montagem em tábua de madeira retornável.');
    expect(produto.conteudo.indexOf('Descrição no site')).toBeLessThan(produto.conteudo.indexOf('Complemento do cadastro'));
  });
  it('produto que só existe no HUB, sem anúncio no site, não é oferecido', async () => {
    const a = ambienteComercial({ produtos: [produtoHub({ nome: 'Cesta completa de outro canal', especificacao: 'Cesta com brie.', wooProdutoId: null })], resolverWoo: responder });
    const fontes = await a.servico.fontesProdutosConversa(tarefa, 'cesta', sinal());
    expect(fontes.filter(f => f.compra).map(f => f.compra?.nome)).toEqual(['Cesta de café da manhã para 2']);
    expect(fontes.map(f => f.conteudo).join('\n')).not.toContain('outro canal');
  });
  it('catálogo e páginas do site entram nas instruções, antes do conhecimento da equipe', async () => {
    const a = ambienteComercial({ resolverWoo: responder }), base = await a.servico.fontesSite(tarefa, sinal());
    expect(base.map(f => f.id)).toEqual(['site_catalogo', 'site_pagina_faq_perguntas_frequentes', 'site_pagina_fale_conosco']);
    const s = sistemaConversa({ agora: 'quarta-feira' }, [...base, { ...base[0], id: 'k1', origem: 'conhecimento', conteudo: 'Regra interna da equipe.' }]);
    expect(s).toContain('- Grazing para 4 Natalina (tábua de frios) | Natal & Ano novo | R$ 399,00 | ' + site + '/produto/grazing-4-natalina/');
    expect(s).toContain('Página do site: Fale com a gente! (' + site + '/fale-conosco/)');
    expect(s).toContain('O site da Grazing é a sua fonte principal');
    expect(s.indexOf('<catalogo_do_site>')).toBeLessThan(s.indexOf('<conhecimento_aprovado_pela_equipe>'));
    // Preço e link que estão no catálogo do site valem na resposta sem outra consulta.
    expect(problemaRespostaConversa('Para o Natal temos a Grazing para 4 Natalina por R$ 399,00:\n' + site + '/produto/grazing-4-natalina/', base)).toBeNull();
    expect(problemaRespostaConversa('Sai por R$ 299,00.', base)).toContain('299,00');
  });
  it('site fora do ar: a conversa segue pelo cadastro do HUB com o anúncio conferido', async () => {
    const a = ambienteComercial({ produtos: [produtoHub()], resolverWoo: (u, o) => u.pathname.includes('/wc/store/') || u.pathname.includes('/wp/v2/') ? new Response(null, { status: 503 }) : Response.json({ id: 25, name: 'Tábua do HUB para presente', type: 'simple', status: 'publish', catalog_visibility: 'visible', sku: '', permalink: site + '/produto/oficial/', images: [], price: '49.90', purchasable: true, stock_status: 'instock', variations: [], description: '', method: o.method }) });
    expect(await a.servico.fontesSite(tarefa, sinal())).toEqual([]);
    const fontes = await a.servico.fontesProdutosConversa(tarefa, 'tábua presente', sinal());
    expect(fontes.filter(f => f.compra).map(f => f.compra?.url)).toEqual([site + '/produto/oficial/']);
  });
});
