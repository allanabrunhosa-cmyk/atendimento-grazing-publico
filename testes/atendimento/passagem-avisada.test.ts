import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { orquestrarIA, type ContextoIA, type DecisaoIA, type FonteIA, type PortasIA, type TarefaIA } from '../../src/lib/atendimento/ia-orquestrador';
import { AVISO_PASSAGEM, ORIENTACAO_PASSAGEM, passagemComAviso } from '../../src/lib/atendimento/passagem-avisada';
import { temaPergunta } from '../../src/lib/atendimento/repositorio-agente-pg';

const base: TarefaIA = { id: 'tarefa-aviso', atorId: 'service:donatella-ia', empresaId: 'grazing', conversaId: 'conversa-aviso', clienteId: 'cliente-aviso', versao: 1, mensagemOrigemId: 'mensagem-aviso', pergunta: 'Quero cancelar meu pedido', tema: 'excecao' };
const limites = { maxChamadas: 3, custoPorChamadaCentavos: 50, maxCustoCentavos: 150, maxDuracaoMs: 5000, timeoutChamadaMs: 1500 };
const fonte = (id: string, conteudo: string, t: TarefaIA = base): FonteIA => ({ id, versao: 1, empresaId: t.empresaId, tema: t.tema, origem: 'conhecimento', estado: 'aprovado', inicio: 0, fim: Date.now() + 600000, conteudo });
const CANCELAMENTO = 'O cancelamento de um pedido é feito pela nossa equipe de suporte. Até 48 horas antes da entrega, cancelamos o pedido e estornamos o valor.';

type Resposta = Awaited<ReturnType<PortasIA['provedor']>>;
function ensaio(t: TarefaIA, opcoes: { conhecimento?: FonteIA[]; ferramenta?: FonteIA[]; ferramentaFalha?: boolean; resposta?: (fontes: FonteIA[]) => Resposta; apoioFalha?: boolean; decisaoGuardada?: DecisaoIA } = {}) {
  const contexto: ContextoIA = { ...t, estado: 'ia', modo: 'rascunho' };
  const casos: string[] = [], ferramentas: string[] = [];
  const provedor = vi.fn(async (pedido: Parameters<PortasIA['provedor']>[0]) => opcoes.resposta ? opcoes.resposta(pedido.fontes) : { selecoes: [{ id: pedido.fontes[0].id, versao: 1 }], pedirApoio: false, texto: 'O cancelamento é feito pela nossa equipe de suporte, até 48 horas antes da entrega.' });
  let guardada = opcoes.decisaoGuardada;
  const portas: PortasIA = {
    respostaRedigida: true, autorizar: async () => true, provedor,
    conhecimento: async () => opcoes.conhecimento ?? [],
    ferramenta: async nome => { ferramentas.push(nome); if (opcoes.ferramentaFalha) throw Error('site fora do ar'); return opcoes.ferramenta ?? []; },
    revalidarFontes: async () => true,
    solicitarApoio: async (_t, motivo) => { if (opcoes.apoioFalha) throw Error('apoio fora do ar'); casos.push(motivo); return { id: 'caso-aviso' }; },
    repositorio: { contexto: async () => contexto, reservar: async () => ({ lease: 'lease', ...(guardada ? { decisao: guardada } : {}) }), reservarChamada: async () => true, preservarApoio: async (_t, _l, d) => d, concluir: async (_t, _l, d) => { guardada = d; return d; } },
  };
  return orquestrarIA(t, limites, portas).then(r => ({ r, casos, ferramentas, provedor }));
}

describe('casos de pedido que vão para a equipe com aviso', () => {
  it('reconhece cancelamento, mudança, reembolso, estorno, reclamação e problema no pedido recebido', () => {
    for (const p of ['Quero cancelar meu pedido', 'Preciso cancelar o pedido de amanhã', 'Quero trocar o horário do pedido', 'Dá para mudar o endereço da entrega?', 'Quero reembolso', 'Em quanto tempo cai o estorno?', 'Quero fazer uma reclamação', 'Veio faltando um item', 'Faltou o pão de queijo', 'Faltaram os guardanapos', 'Não veio o garfo', 'A tábua chegou errada', 'Veio tudo amassado', 'O pedido chegou estragado', 'A caixa veio aberta']) {
      expect(passagemComAviso(p), p).toBe(true);
      expect(temaPergunta(p), p).toBe('excecao');
    }
  });
  it('dúvida sobre a regra, desconto e alergia não entram', () => {
    for (const p of ['Qual a política de troca?', 'Posso cancelar?', 'Vocês dão desconto?', 'Tem cupom de desconto?', 'Falta quanto para chegar?', 'Chegou certinho, obrigada!', 'Veio muito bonito', 'Tenho alergia e o pedido veio errado']) expect(passagemComAviso(p), p).toBe(false);
    expect(temaPergunta('Qual a política de troca?')).toBe('procedimento');
    expect(temaPergunta('Tenho alergia e o pedido veio errado')).toBe('alergia');
  });
  it('explica a regra aprovada, acrescenta o aviso e abre o caso', async () => {
    const { r, casos, ferramentas, provedor } = await ensaio(base, { conhecimento: [fonte('regra-cancelamento', CANCELAMENTO)] });
    expect(r).toEqual({ estado: 'aguardando_apoio', motivo: 'REVISAO_HUMANA_OBRIGATORIA', fontes: [{ id: 'regra-cancelamento', versao: 1 }], casoId: 'caso-aviso', texto: `O cancelamento é feito pela nossa equipe de suporte, até 48 horas antes da entrega.\n\n${AVISO_PASSAGEM}`, enviosReais: false });
    expect(casos).toEqual(['REVISAO_HUMANA_OBRIGATORIA']); expect(ferramentas).toEqual([]);
    expect(provedor.mock.calls[0][0].sistema.endsWith(ORIENTACAO_PASSAGEM)).toBe(true);
  });
  it('sem regra no conhecimento, vai só o aviso, sem gastar com o modelo', async () => {
    const { r, casos, provedor } = await ensaio(base);
    expect(r).toMatchObject({ estado: 'aguardando_apoio', motivo: 'REVISAO_HUMANA_OBRIGATORIA', texto: AVISO_PASSAGEM, fontes: [] });
    expect(casos).toHaveLength(1); expect(provedor).not.toHaveBeenCalled();
  });
  it('modelo sem regra, com fato inventado ou fora do ar: vai só o aviso', async () => {
    const conhecimento = [fonte('regra-cancelamento', CANCELAMENTO)];
    const respostas: ((f: FonteIA[]) => Resposta)[] = [
      () => ({ selecoes: [], pedirApoio: true }),
      f => ({ selecoes: [{ id: f[0].id, versao: 1 }], pedirApoio: false, texto: 'Cancelamos em até 72 horas.' }),
      f => ({ selecoes: [{ id: f[0].id, versao: 1 }], pedirApoio: false, texto: 'Já fizemos o estorno de R$ 50.' }),
      () => { throw Error('fornecedor fora do ar'); },
    ];
    for (const resposta of respostas) {
      const { r, casos } = await ensaio(base, { conhecimento, resposta });
      expect(r).toMatchObject({ estado: 'aguardando_apoio', texto: AVISO_PASSAGEM, fontes: [] }); expect(casos).toHaveLength(1);
    }
  });
  it('não repete o aviso quando a resposta já diz que vai acionar o suporte', async () => {
    const texto = 'O cancelamento é feito pela nossa equipe de suporte. Vou acionar o suporte agora.';
    const { r } = await ensaio(base, { conhecimento: [fonte('regra-cancelamento', CANCELAMENTO)], resposta: f => ({ selecoes: [{ id: f[0].id, versao: 1 }], pedirApoio: false, texto }) });
    expect(r).toMatchObject({ texto });
  });
  it('com o caso fora do ar, o aviso fica guardado e sai só quando o caso abre', async () => {
    const conhecimento = [fonte('regra-cancelamento', CANCELAMENTO)];
    const falhou = await ensaio(base, { conhecimento, apoioFalha: true });
    expect(falhou.r).toMatchObject({ estado: 'apoio_pendente', falha: 'APOIO_INDISPONIVEL', texto: expect.stringContaining(AVISO_PASSAGEM) });
    const retomado = await ensaio(base, { conhecimento, decisaoGuardada: falhou.r as DecisaoIA });
    expect(retomado.r).toMatchObject({ estado: 'aguardando_apoio', casoId: 'caso-aviso', texto: (falhou.r as { texto: string }).texto });
    expect(retomado.provedor).not.toHaveBeenCalled();
  });
  it('alergia, desconto e venda na equipe seguem sem aviso e sem modelo', async () => {
    for (const t of [{ ...base, pergunta: 'Tenho alergia e o pedido veio errado', tema: 'alergia' as const }, { ...base, pergunta: 'Vocês dão desconto?' }, { ...base, pergunta: 'Quero cancelar o pedido', motivoEquipe: 'ORCAMENTO' as const }]) {
      const { r, provedor } = await ensaio(t, { conhecimento: [fonte('regra-cancelamento', CANCELAMENTO, t)] });
      expect(r, t.pergunta).toMatchObject({ estado: 'aguardando_apoio' }); expect('texto' in r && r.texto, t.pergunta).toBeFalsy(); expect(provedor).not.toHaveBeenCalled();
    }
  });
});

describe('conhecimento nas perguntas de entrega, agenda, pedido e preço', () => {
  const ENTREGA = 'Entregamos em todos os bairros de São Paulo, Santo André e Osasco. Quem está fora da área de entrega pode usar a retirada.';
  const PARCELA = 'A parcela mínima é de R$ 350.';
  it('frete lê o cartão e o conhecimento que fala de entrega; o que cita preço fica de fora', async () => {
    const t: TarefaIA = { ...base, pergunta: 'Vocês entregam em Santo André?', tema: 'frete' };
    const cartao: FonteIA = { ...fonte('cartao-entrega', 'Área de entrega: São Paulo e Grande São Paulo.', t), origem: 'ferramenta' };
    const { r, ferramentas, provedor } = await ensaio(t, { ferramenta: [cartao], conhecimento: [fonte('cidades', ENTREGA, t), fonte('parcela', PARCELA, t)], resposta: f => ({ selecoes: [{ id: 'cidades', versao: 1 }], pedirApoio: false, texto: 'Sim, entregamos em Santo André.' }) });
    expect(ferramentas).toEqual(['delivery_conditions']);
    expect(provedor.mock.calls[0][0].fontes.map(f => f.id)).toEqual(['cartao-entrega', 'cidades']);
    expect(r).toMatchObject({ estado: 'rascunho', fontes: [{ id: 'cidades', versao: 1 }] });
  });
  it('agenda sem horários cadastrados responde pelo conhecimento em vez de ir para a equipe', async () => {
    const t: TarefaIA = { ...base, pergunta: 'Qual o horário de vocês?', tema: 'agenda' };
    const { r, casos } = await ensaio(t, { conhecimento: [fonte('horario', 'O suporte atende de segunda a sábado, das 8h às 20h.', t)], resposta: f => ({ selecoes: [{ id: f[0].id, versao: 1 }], pedirApoio: false, texto: 'Atendemos de segunda a sábado, das 8h às 20h.' }) });
    expect(r).toMatchObject({ estado: 'rascunho' }); expect(casos).toEqual([]);
  });
  it('produto também lê o conhecimento de entrega e de prazo; o que cita valor fica de fora', async () => {
    const t: TarefaIA = { ...base, pergunta: 'Quero uma tábua para 4', tema: 'produto' };
    const catalogo: FonteIA = { ...fonte('produto-4', 'Grazing para 4 pessoas.', t), origem: 'ferramenta' };
    const prazo = fonte('prazo', 'O prazo para encomendar é de um dia útil de antecedência.', t);
    const { provedor } = await ensaio(t, { ferramenta: [catalogo], conhecimento: [fonte('cidades', ENTREGA, t), prazo, fonte('parcela', PARCELA, t), fonte('presente', 'Dá para incluir um cartão de mensagem.', t)], resposta: f => ({ selecoes: [{ id: f[0].id, versao: 1 }], pedirApoio: false, texto: 'Temos a Grazing para 4 pessoas.' }) });
    expect(provedor.mock.calls[0][0].fontes.map(f => f.id)).toEqual(['produto-4', 'cidades', 'prazo', 'presente']);
  });
  const NOTA = 'A nota fiscal sai com o valor total do pedido e chega por e-mail no prazo de um dia útil.';
  it('pedido lê a regra aprovada que fala de valor e prazo sem citar um valor', async () => {
    const t: TarefaIA = { ...base, pergunta: 'Vocês mandam nota fiscal do pedido?', tema: 'pedido' };
    const { provedor, r } = await ensaio(t, { conhecimento: [fonte('nota', NOTA, t), fonte('parcela', PARCELA, t)], resposta: () => ({ selecoes: [{ id: 'nota', versao: 1 }], pedirApoio: false, texto: 'Mandamos sim: a nota fiscal chega por e-mail em um dia útil.' }) });
    expect(provedor.mock.calls[0][0].fontes.map(f => f.id)).toEqual(['nota']);
    expect(r).toMatchObject({ estado: 'rascunho' });
  });
  it('com o site fora do ar, a resposta sai do conhecimento em vez de ir para a equipe', async () => {
    const t: TarefaIA = { ...base, pergunta: 'Vocês mandam nota fiscal do pedido?', tema: 'pedido' };
    const { provedor, r, casos, ferramentas } = await ensaio(t, { ferramentaFalha: true, conhecimento: [fonte('nota', NOTA, t), fonte('parcela', PARCELA, t)], resposta: () => ({ selecoes: [{ id: 'nota', versao: 1 }], pedirApoio: false, texto: 'Mandamos sim: a nota fiscal chega por e-mail em um dia útil.' }) });
    expect(ferramentas).toEqual(['get_order']);
    expect(provedor.mock.calls[0][0].fontes.map(f => f.id)).toEqual(['nota']);
    expect(r).toMatchObject({ estado: 'rascunho' }); expect(casos).toEqual([]);
  });
  it('com o site fora do ar e nada no conhecimento, vai para a equipe pelo site', async () => {
    const t: TarefaIA = { ...base, pergunta: 'Quanto fica o frete para o meu CEP?', tema: 'frete' };
    const { provedor, r, casos } = await ensaio(t, { ferramentaFalha: true, conhecimento: [fonte('parcela', PARCELA, t)] });
    expect(provedor).not.toHaveBeenCalled();
    expect(r).toMatchObject({ estado: 'aguardando_apoio', motivo: 'FERRAMENTA_OU_LIMITE_INDISPONIVEL' }); expect(casos).toEqual(['FERRAMENTA_OU_LIMITE_INDISPONIVEL']);
  });
});
