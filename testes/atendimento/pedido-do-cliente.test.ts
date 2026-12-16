import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { conversarIA, mensagensDaConversa, sistemaConversa, type ConsultaConversa, type PortasConversa } from '../../src/lib/atendimento/ia-conversa';
import { problemaRespostaConversa } from '../../src/lib/atendimento/ia-resposta-fundamentada';
import { vetoQuebrado } from '../../src/lib/atendimento/vetos-grazing';
import { agendamentoPedidoWoo } from '../../src/lib/atendimento/operacao-woocommerce-automacoes';
import { criarConsultasWoo } from '../../src/lib/atendimento/operacao-woo-consultas';
import type { TarefaIA } from '../../src/lib/atendimento/ia-orquestrador';
import { ambienteComercial, ator, configWoo, contatoId, conversaId, pedidoWoo } from './comercial-fixtures';

// Cliente com pedido pago pede só a confirmação, sem mandar o número. Dados fictícios.
const meta = (dia: string | null, horario?: string, metodo?: string) => [
  { key: '_dado_interno', value: 'NAO_EXPOR' },
  ...(dia ? [{ key: 'exwfood_date_deli_unix', value: String(Date.parse(`${dia}T00:00:00Z`) / 1000) }] : []),
  ...(horario === undefined ? [] : [{ key: 'exwfood_time_deli', value: horario }]),
  ...(metodo === undefined ? [] : [{ key: 'exwfood_order_method', value: metodo }]),
];
const doSite = (extra: Record<string, unknown> = {}) => pedidoWoo({ id: 3470, number: '3470', line_items: [{ name: 'Grazing para 10 Padrão', quantity: 1, product_id: 25, variation_id: 0 }], shipping_lines: [], meta_data: meta('2026-12-17', '15h - 16h', 'delivery'), ...extra });
const tarefa: TarefaIA = { id: '44444444-4444-4444-a444-444444444444', empresaId: 'grazing', conversaId, clienteId: contatoId, mensagemOrigemId: '55555555-5555-4555-a555-555555555555', versao: 1, pergunta: 'pode confirmar nosso pedido, por favor', tema: 'pedido', atorId: 'service:donatella-ia' } as unknown as TarefaIA;
const ia = { ...ator, tipo: 'ia' as const }, sinal = () => new AbortController().signal;
const NOTIFICACAO = 'Pedido 3470 realizado com sucesso!\n\nOlá, recebemos o seu pedido!';

describe('data e horário de entrega do pedido', () => {
  it.each([
    [meta('2026-12-17', '15h - 16h', 'delivery'), 'Entrega marcada para 17/12/2026 (quinta-feira), das 15h às 16h'],
    [meta('2026-12-19', '10h-11h', 'takeaway'), 'Retirada na loja marcada para 19/12/2026 (sábado), das 10h às 11h'],
    [meta('2026-12-24', '12h - 12:30h', 'delivery'), 'Entrega marcada para 24/12/2026 (quinta-feira), das 12h às 12:30h'],
    [meta('2026-12-17', 'a combinar', ''), 'Data marcada para 17/12/2026 (quinta-feira), horário a combinar'],
    [meta('2026-12-17', undefined, 'delivery'), 'Entrega marcada para 17/12/2026 (quinta-feira), sem horário no pedido'],
    [meta(null, '15h - 16h', 'delivery'), null],
  ])('%#: %s', (meta_data, esperado) => expect(agendamentoPedidoWoo({ meta_data })).toBe(esperado));
  it('sai da loja só o dia, o horário e o método; o resto dos metadados fica no servidor', async () => {
    const f = vi.fn<typeof fetch>(async (_u, o) => o?.method === 'HEAD' ? new Response(null, { status: 200 }) : Response.json(doSite()));
    const r = await criarConsultasWoo(configWoo, f).pedidoAutorizado({ pedidoWooId: 3470, telefoneCanonico: '5511990000001' }, sinal());
    expect(r).toMatchObject({ modalidadeEntrega: 'entrega', agendamento: 'Entrega marcada para 17/12/2026 (quinta-feira), das 15h às 16h' });
    expect(JSON.stringify(r)).not.toMatch(/NAO_EXPOR|exwfood|meta_data/);
  });
  it('o método escolhido no checkout vale mais que a linha de frete', async () => {
    const f = vi.fn<typeof fetch>(async (_u, o) => o?.method === 'HEAD' ? new Response(null, { status: 200 }) : Response.json(doSite({ meta_data: meta('2026-12-17', '15h - 16h', 'takeaway'), shipping_lines: [{ method_id: 'free_shipping', method_title: 'Frete' }] })));
    expect((await criarConsultasWoo(configWoo, f).pedidoAutorizado({ pedidoWooId: 3470, telefoneCanonico: '5511990000001' }, sinal())).modalidadeEntrega).toBe('retirada');
  });
});

describe('pedido achado pelo telefone, sem o número', () => {
  const ambiente = (pedido: () => Response) => {
    const a = ambienteComercial({ resolverWoo: pedido });
    a.setContexto({ ...a.contexto(), memoria: {} });
    return a;
  };
  it('consulta vazia acha o pedido do telefone e traz itens, data e horário', async () => {
    const a = ambiente(() => Response.json(doSite())); a.setHistoricos([3470]);
    const [f] = await a.servico.fontesPedido(ia, tarefa, sinal(), '');
    expect(f.conteudo).toContain('Pedido #3470');
    expect(f.conteudo).toContain('1 × Grazing para 10 Padrão');
    expect(f.conteudo).toContain('Entrega marcada para 17/12/2026 (quinta-feira), das 15h às 16h.');
    expect(f.conteudo).not.toMatch(/Agendamento não informado|NAO_EXPOR|ENDERECO_PRIVADO/);
  });
  it('compara o telefone inteiro, nunca um pedaço do número', async () => {
    const a = ambiente(() => Response.json(doSite())); a.setHistoricos([3470]);
    await a.servico.fontesPedido(ia, tarefa, sinal(), '');
    const sql = a.sqls.find(s => s.includes('FROM atendimento_operacao.woo_pedido'))!;
    expect(sql).toContain('=ANY($3::text[])');
    expect(sql).not.toMatch(/LIKE|right\(/i);
  });
  it('cliente cujo WhatsApp veio sem o nono dígito acha o próprio pedido', async () => {
    const a = ambiente(() => Response.json(doSite())); a.setHistoricos([3470]);
    a.setContexto({ ...a.contexto(), telefone: '551190000001', identidade_canal: 'whatsapp:12345678901:551190000001' });
    expect(await a.servico.fontesPedido(ia, tarefa, sinal(), '')).toHaveLength(1);
  });
  it('pedido que na loja está com outro telefone não é entregue', async () => {
    const a = ambiente(() => Response.json(doSite({ billing: { phone: '(21) 99000-0001', country: 'BR' } }))); a.setHistoricos([3470]);
    await expect(a.servico.fontesPedido(ia, tarefa, sinal(), '')).rejects.toThrow('WOO_PEDIDO_NAO_VINCULADO');
  });
  it('loja fora do ar não vira "pedido não encontrado"', async () => {
    const a = ambiente(() => new Response(null, { status: 503 })); a.setHistoricos([3470]);
    await expect(a.servico.fontesPedido(ia, tarefa, sinal(), '')).rejects.toThrow('WOO_LEITURA_INDISPONIVEL');
  });
});

describe('mensagem citada e notificação anterior chegam ao modelo', () => {
  it('a citação acompanha a pergunta atual, sem virar fala do cliente', () => {
    const m = mensagensDaConversa([{ autor: 'cliente', texto: 'boa tarde' }, { autor: 'ia', texto: 'Boa tarde!' }, { autor: 'cliente', texto: 'pode confirmar', citada: NOTIFICACAO }], 'pode confirmar');
    expect(m.at(-1)).toEqual({ role: 'user', content: '[O cliente respondeu em cima desta mensagem: "Pedido 3470 realizado com sucesso! Olá, recebemos o seu pedido!"]\npode confirmar' });
  });
  it('a notificação enviada antes da primeira fala entra como contexto e o diálogo segue começando pelo cliente', () => {
    const m = mensagensDaConversa([{ autor: 'humano', texto: NOTIFICACAO }, { autor: 'cliente', texto: 'boa tarde' }], 'boa tarde');
    expect(m).toEqual([{ role: 'user', content: '[Antes, a Grazing tinha enviado: "Pedido 3470 realizado com sucesso! Olá, recebemos o seu pedido!"]\nboa tarde' }]);
  });
  it('não repete a notificação que o cliente já citou e limita o tamanho', () => {
    const unica = mensagensDaConversa([{ autor: 'humano', texto: NOTIFICACAO }, { autor: 'cliente', texto: 'confirma?', citada: NOTIFICACAO }], 'confirma?');
    expect(unica[0].content?.match(/Pedido 3470/gu)).toHaveLength(1);
    const extensa = 'Pedido 3470 '.repeat(100), citada = mensagensDaConversa([{ autor: 'humano', texto: extensa }, { autor: 'cliente', texto: 'confirma?', citada: extensa.slice(0, 600) }], 'confirma?');
    expect(citada[0].content).not.toContain('[Antes');
    const longa = mensagensDaConversa([{ autor: 'humano', texto: 'a'.repeat(2000) }, { autor: 'cliente', texto: 'oi' }], 'oi');
    expect(longa[0].content!.length).toBeLessThan(700);
  });
});

describe('o que a Donatella faz com o pedido', () => {
  const chamada = (nome: string, args: Record<string, unknown>) => ({ conteudo: '', truncada: false, chamadas: [{ id: 'c1', type: 'function' as const, function: { name: nome, arguments: JSON.stringify(args) } }] });
  const portas = (consultar: PortasConversa['consultar']) => {
    const pedidos: Parameters<PortasConversa['modelo']>[0][] = [], respostas = [chamada('consultar_pedido', {}), { conteudo: 'Vou verificar.', truncada: false, chamadas: [] }];
    return { pedidos, p: { modelo: async (p: Parameters<PortasConversa['modelo']>[0]) => { pedidos.push(p); return respostas.shift()!; }, consultar, conferir: () => null } as unknown as PortasConversa };
  };
  const entrada = { sistema: 's', historico: [], pergunta: 'pode confirmar nosso pedido', base: [], permitidas: ['consultar_pedido' as const], maxPassos: 4 };
  const resultado = (pedidos: Parameters<PortasConversa['modelo']>[0][]) => pedidos[1].mensagens.find(m => m.role === 'tool')?.content;
  it('sem achar nada, o modelo lê que isso não prova que o pedido não existe', async () => {
    const { p, pedidos } = portas(async (_c: ConsultaConversa) => []);
    await conversarIA(entrada, p);
    expect(resultado(pedidos)).toContain('não prova que o pedido não existe');
    expect(resultado(pedidos)).toContain('nem sugira que ele não foi finalizado');
  });
  it('com a loja fora do ar, o modelo lê "indisponível"', async () => {
    const { p, pedidos } = portas(async () => { throw Error('WOO_LEITURA_INDISPONIVEL'); });
    await conversarIA(entrada, p);
    expect(resultado(pedidos)).toContain('Consulta indisponível agora');
  });
  it('as instruções mandam consultar antes de pedir o número', () => {
    expect(sistemaConversa({ agora: 'terça-feira' }, [])).toContain('use consultar_pedido antes de responder, mesmo sem o número');
  });
  it('a confirmação com data e horário passa nas conferências antes do envio', async () => {
    const a = ambienteComercial({ resolverWoo: () => Response.json(doSite()) }); a.setHistoricos([3470]); a.setContexto({ ...a.contexto(), memoria: {} });
    const fontes = await a.servico.fontesPedido(ia, tarefa, sinal(), '');
    const texto = 'Está tudo certo com o seu pedido #3470: 1 × Grazing para 10 Padrão. A entrega está marcada para quinta-feira, 17/12, das 15h às 16h.';
    expect(problemaRespostaConversa(texto, fontes)).toBeNull();
    expect(vetoQuebrado(texto, { fontes, cliente: [tarefa.pergunta], cidades: ['São Paulo'] })).toBeNull();
  });
});
