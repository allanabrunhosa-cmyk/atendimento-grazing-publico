import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { buscarNoCatalogoSite, buscarPaginasSite, cepDoTexto, dataDoTexto, janelasDoDia, criarLeitorSite, modoCheckout, regrasCheckout, textoCheckout, textoHtml, type ProdutoSite } from '../../src/lib/atendimento/site-grazing';
import { sistemaConversa } from '../../src/lib/atendimento/ia-conversa';
import { problemaRespostaConversa } from '../../src/lib/atendimento/ia-resposta-fundamentada';
import type { TarefaIA } from '../../src/lib/atendimento/ia-orquestrador';
import { fonteCheckoutSite } from '../../src/lib/atendimento/operacao-comercial';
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

describe('frete como o checkout do site calcula', () => {
  const checkout = (o: { cep?: unknown; distancia?: unknown; revisao?: string } = {}) => {
    const idas: { caminho: string; corpo: string; cookie: string }[] = [];
    const transporte = vi.fn<typeof fetch>(async (u, init) => {
      const url = new URL(String(u)), corpo = String(init?.body ?? ''), cookie = String((init?.headers as Record<string, string> | undefined)?.Cookie ?? '');
      idas.push({ caminho: url.host + url.pathname + url.search, corpo, cookie });
      if (url.host === 'viacep.com.br') return Response.json(o.cep ?? { logradouro: 'Avenida Fictícia', bairro: 'Centro', localidade: 'São Paulo', uf: 'SP' });
      if (url.searchParams.has('add-to-cart')) return new Response('ok', { headers: { 'set-cookie': 'wp_woocommerce_session_x=abc; path=/' } });
      if (url.pathname === '/checkout/') return new Response('<script>var wc_checkout_params = {"update_order_review_nonce":"abc123"}</script>');
      if (url.pathname === '/wp-admin/admin-ajax.php') return Response.json(o.distancia ?? { distance: 6.4, mes: '' });
      if (url.searchParams.get('wc-ajax') === 'update_order_review') return Response.json({ result: 'success', fragments: { '.tabela': o.revisao ?? '<tr><th>Valor do Frete</th><td><span>&#82;&#36;</span>1,022.50</td></tr><tr><th>Total</th><td>R$1,421.50</td></tr>' } });
      return responder(url);
    });
    return { leitor: criarLeitorSite(site, transporte), idas, transporte };
  };
  it('põe um produto simples no carrinho, informa o endereço do CEP e lê o valor do frete', async () => {
    const { leitor, idas, transporte } = checkout();
    expect(await leitor.frete('01000-000', '', sinal())).toEqual({ situacao: 'calculado', cep: '01000-000', endereco: 'Avenida Fictícia, Centro, São Paulo/SP', valor: 'R$ 1.022,50' });
    expect(idas.find(i => i.caminho.includes('add-to-cart'))?.caminho).toContain('add-to-cart=1');
    const distancia = idas.find(i => i.caminho.includes('admin-ajax'))!, revisao = idas.find(i => i.caminho.includes('update_order_review'))!;
    expect(new URLSearchParams(distancia.corpo).get('action')).toBe('exwf_update_shipping_fee_bykm');
    expect(new URLSearchParams(distancia.corpo).get('city')).toBe('São Paulo - SP');
    expect(distancia.cookie).toContain('wp_woocommerce_session_x=abc');
    expect(new URLSearchParams(revisao.corpo).get('security')).toBe('abc123');
    // Mesmo CEP de novo não refaz o checkout.
    const chamadas = transporte.mock.calls.length;
    await leitor.frete('01000-000', '', sinal());
    expect(transporte.mock.calls.length).toBe(chamadas);
  });
  it('fora da zona de entrega, CEP inexistente, CEP sem rua e checkout sem resposta', async () => {
    expect(await checkout({ distancia: { distance: 444.9, limit: '60', mes: 'Seu endereço está inválido ou fora da nossa zona de entrega.' } }).leitor.frete('20000-000', '', sinal())).toMatchObject({ situacao: 'fora_da_area' });
    expect(await checkout({ cep: { erro: 'true' } }).leitor.frete('00000-000', '', sinal())).toEqual({ situacao: 'cep_nao_encontrado', cep: '00000-000' });
    const geral = checkout({ cep: { logradouro: '', bairro: '', localidade: 'Cotia', uf: 'SP' } });
    expect(await geral.leitor.frete('06700-000', '', sinal())).toEqual({ situacao: 'falta_rua', cep: '06700-000' });
    expect(await geral.leitor.frete('06700-000', 'Rua das Flores', sinal())).toMatchObject({ situacao: 'calculado', endereco: 'Rua das Flores, Cotia/SP' });
    expect(await checkout({ revisao: '<tr><th>Total</th><td>R$399.00</td></tr>' }).leitor.frete('01000-000', '', sinal())).toEqual({ situacao: 'indisponivel', cep: '01000-000' });
  });
  it('a consulta vira fonte com o valor, e sem CEP manda pedir o CEP', async () => {
    const c = checkout(), a = ambienteComercial({ resolverWoo: async (u: URL, init?: RequestInit) => c.transporte(u, init) });
    const [f] = await a.servico.fontesFrete(tarefa, 'meu cep é 01000-000', sinal());
    expect(f.conteudo).toContain('CEP 01000-000 (Avenida Fictícia, Centro, São Paulo/SP): R$ 1.022,50');
    expect(problemaRespostaConversa('Para o seu CEP o frete fica R$ 1.022,50.', [f])).toBeNull();
    expect((await a.servico.fontesFrete(tarefa, 'Vila Olímpia', sinal()))[0].conteudo).toContain('Peça o CEP ao cliente');
    expect(cepDoTexto('cep 06700000, Rua das Flores')).toEqual({ cep: '06700-000', rua: 'Rua das Flores' });
    expect(cepDoTexto('11 99999-0000')).toBeNull();
  });
});

describe('leitura vencida do site não segura a conversa', () => {
  it('devolve a última leitura na hora e renova por trás', async () => {
    let agora = 0, lojaAtual = loja.slice(0, 2), soltar: () => void = () => undefined;
    const transporte = vi.fn<typeof fetch>(async u => { const url = new URL(String(u)); if (agora > 0) await new Promise<void>(r => { soltar = r; }); return url.pathname.endsWith('/wc/store/v1/products') ? Response.json(lojaAtual) : responder(url); });
    const leitor = criarLeitorSite(site, transporte, () => agora);
    expect(await leitor.catalogo(sinal())).toHaveLength(2);
    agora = 6 * 60_000; lojaAtual = loja;
    expect(await leitor.catalogo(sinal())).toHaveLength(2);
    await leitor.catalogo(sinal());
    expect(transporte).toHaveBeenCalledTimes(2);
    soltar(); await new Promise(r => setTimeout(r, 0)); await new Promise(r => setTimeout(r, 0));
    expect(await leitor.catalogo(sinal())).toHaveLength(3);
  });
});

describe('site inteiro: todas as páginas e o checkout como o cliente vê', () => {
  const campoData = (bloqueadas: string[]) => `<label for="exwfood_date_deli" class="required_field">Data de entrega&nbsp;<span>*</span></label><input type="text" name="exwfood_date_deli" id="exwfood_date_deli" data-fm="dd-mm-yyyy" data-disdate="${JSON.stringify(bloqueadas).replace(/"/g, '&quot;')}" data-mindate="2026-12-10" readonly />`;
  const horas = `<select name="exwfood_time_deli" id="exwfood_time_deli" data-time="[{&quot;start-time&quot;:&quot;08:00&quot;,&quot;name-ts&quot;:&quot;8h-9h&quot;},{&quot;start-time&quot;:&quot;09:00&quot;,&quot;name-ts&quot;:&quot;9h-10h&quot;}]"><option>8h-9h</option></select>`;
  const tela = (metodo: 'delivery' | 'takeaway', bloqueadas: string[]) => `<html><script>var wc_checkout_params = {"update_order_review_nonce":"abc123"};</script><script>var PixelFoodSpecialHours = {"rules":{"2026-12-31":{"delivery":{"start":"08:00","end":"17:00"}}},"blockedDates":{"2026-12-24":"takeaway"},"method":"${metodo}"};</script><main><a class="exwf-order-deli ${metodo === 'delivery' ? ' at-method' : ''}">Entrega</a><a class="exwf-order-take ${metodo === 'takeaway' ? ' at-method' : ''}">Retirada</a><div>Pedidos para dia 24/12 apenas para RETIRADA</div><form class="checkout">${campoData(bloqueadas)}${horas}<p>Pix: você terá 24 horas para realizar o pagamento.</p></form></main></html>`;
  it('lê datas bloqueadas, janelas de horário, regras e avisos do checkout', () => {
    const html = tela('delivery', ['12-06-2026', '25-12-2026', '24-12-2026']);
    expect(modoCheckout(html)).toEqual({ rotuloData: 'Data de entrega', primeiraData: '10/12/2026', datasIndisponiveis: ['24/12/2026', '25/12/2026'], horarios: ['8h-9h', '9h-10h'] });
    expect(regrasCheckout(html)).toEqual(['24/12/2026: somente retirada; nesse dia as outras opções não aceitam pedido.', '31/12/2026: horário especial de entrega, das 08:00 às 17:00.']);
    expect(textoCheckout(html)).toContain('Pedidos para dia 24/12 apenas para RETIRADA');
    expect(modoCheckout('<main>sem campo de data</main>')).toBeNull();
  });
  it('a base da conversa traz o checkout nas duas opções, as páginas principais e o índice das demais', async () => {
    const todas = [...paginas, { slug: 'emporio', link: site + '/emporio/', title: { rendered: 'Empório' }, content: { rendered: '<p>Vinhos e geleias para acompanhar a tábua.</p>' } }];
    const a = ambienteComercial({ resolverWoo: async (u: URL) => u.pathname.endsWith('/wp/v2/pages') ? Response.json(todas) : u.pathname === '/checkout/' ? new Response(tela(u.searchParams.get('change-method') === 'takeaway' ? 'takeaway' : 'delivery', u.searchParams.get('change-method') === 'takeaway' ? ['25-12-2026'] : ['24-12-2026', '25-12-2026'])) : u.searchParams.has('add-to-cart') ? new Response('ok') : responder(u) });
    const base = await a.servico.fontesSite(tarefa, sinal()), checkout = base.find(f => f.id === 'site_checkout')!.conteudo;
    expect(checkout).toContain('Opção Entrega: primeira data que o calendário aceita: 10/12/2026. Datas bloqueadas no calendário (não dá para escolher): 24/12/2026, 25/12/2026. Janelas de horário oferecidas: 8h-9h, 9h-10h.');
    expect(checkout).toContain('Opção Retirada: primeira data que o calendário aceita: 10/12/2026. Datas bloqueadas no calendário (não dá para escolher): 25/12/2026.');
    expect(checkout).toContain('24/12/2026: somente retirada');
    expect(base.find(f => f.id === 'site_indice_paginas')!.conteudo).toContain('Empório | emporio | ' + site + '/emporio/');
    expect(base.some(f => f.id === 'site_pagina_checkout')).toBe(false);
    const sistema = sistemaConversa({ agora: 'quinta-feira, 10/12/2026, 01:00' }, base);
    for (const trecho of ['<checkout_do_site>', '<outras_paginas_do_site>', 'O site vale mais que qualquer outro texto', 'ler_pagina_site']) expect(sistema).toContain(trecho);
    const [pagina] = await a.servico.fontesPaginaSite(tarefa, 'empório', sinal());
    expect(pagina.conteudo).toContain('Vinhos e geleias');
    expect(buscarPaginasSite([{ slug: 'emporio', titulo: 'Empório', url: 'x', texto: 'vinhos' }], 'privacidade')).toEqual([]);
  });
});

describe('janelas de horário de cada dia, como o checkout oferece', () => {
  it('lê as janelas da resposta do checkout e ignora a opção vazia e as desabilitadas', () => {
    const html = '<select id="exwfood_time_deli"><option value="">-- Selecione --</option><option value="a">8h - 9h</option><option value="b" disabled>9h - 10h</option><option value="c">16h - 17h</option></select>';
    expect(janelasDoDia({ html_timesl: html })).toEqual(['8h-9h', '16h-17h']);
    expect(janelasDoDia(null)).toEqual([]);
    expect(janelasDoDia({ html_timesl: 5 })).toEqual([]);
  });
  it('a fonte mostra as janelas por dia, juntando dias iguais: domingo termina mais cedo', () => {
    const semana = ['8h-9h', '19h-20h'], domingo = ['8h-9h', '16h-17h'];
    const modo = { rotuloData: 'Data de entrega', primeiraData: '19/12/2026', datasIndisponiveis: ['24/12/2026'], horarios: semana, dias: [{ data: '19/12/2026', dia: 'sábado', janelas: semana }, { data: '20/12/2026', dia: 'domingo', janelas: domingo }, { data: '21/12/2026', dia: 'segunda', janelas: semana }, { data: '22/12/2026', dia: 'terça', janelas: semana }] };
    const fonte = fonteCheckoutSite({ id: 't', empresaId: 'e', clienteId: 'c', tema: 'produto' } as unknown as TarefaIA, { texto: '', entrega: modo, retirada: null, regras: [] }, Date.now());
    expect(fonte.conteudo).toContain('- sábado 19/12: 8h-9h, 19h-20h');
    expect(fonte.conteudo).toContain('- domingo 20/12: 8h-9h, 16h-17h');
    expect(fonte.conteudo).toContain('- segunda 21/12, terça 22/12: 8h-9h, 19h-20h');
  });
});

describe('dia específico que o cliente disse', () => {
  it('lê a data com ou sem ano; sem ano vale a próxima ocorrência', () => {
    expect(dataDoTexto('20/12/2026', '2026-12-10')).toBe('2026-12-20');
    expect(dataDoTexto('dia 20/12', '2026-12-10')).toBe('2026-12-20');
    expect(dataDoTexto('17/01', '2026-12-10')).toBe('2027-01-17');
    expect(dataDoTexto('2026-12-31', '2026-12-10')).toBe('2026-12-31');
    expect(dataDoTexto('31/02/2027', '2026-12-10')).toBeNull();
    expect(dataDoTexto('sábado', '2026-12-10')).toBeNull();
  });
  it('sem data, a consulta manda perguntar o dia ao cliente', async () => {
    const a = ambienteComercial({ resolverWoo: async () => { throw Error('SEM_REDE'); } });
    expect((await a.servico.fontesHorariosDia(tarefa, 'sábado', sinal()))[0].conteudo).toContain('Pergunte ao cliente');
    expect((await a.servico.fontesHorariosDia(tarefa, '01/01/2020', sinal()))[0].conteudo).toContain('já passou');
  });
});
