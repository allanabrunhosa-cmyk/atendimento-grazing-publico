import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { configuracaoDuvidasPronta, identidadeDelegada, interpretarRespostaConsultor, lerConfiguracaoDuvidas, propostaConhecimento, rotuloFaltouDuvida, TEXTOS_CONSULTOR, vaiDiretoEquipe, validarEntradaDuvidas, variaveisPerguntaDuvida, CONFIGURACAO_DUVIDAS_PADRAO } from '../../src/lib/atendimento/operacao-duvida-consultor';
import { orquestrarIA, type DecisaoIA, type FonteIA, type LimitesIA, type PortasIA, type TarefaIA } from '../../src/lib/atendimento/ia-orquestrador';
import { problemasDuvidasConsultor } from '../../apps/atendimento-chat-consulta/DuvidasConsultor';
import { mesmoTelefone, telefoneCanonico, variantesTelefone } from '../../src/lib/atendimento/operacao-chamado-humano';
import { situacaoDuvida } from '../../apps/atendimento-chat-consulta/ChamadosDonatella';

const corpo = (texto: string, exemplo?: string[]) => [{ type: 'BODY', text: texto, ...(exemplo ? { example: { body_text: [exemplo] } } : {}) }];
const tresVariaveis = corpo('Dúvida da Donatella no atendimento de {{1}}.\n\nO cliente perguntou: {{2}}\nO que faltou: {{3}}\n\nResponda em cima desta mensagem.', ['Ana', 'Vocês entregam em Alphaville?', 'Não achei essa informação na base']);
const entrada = { habilitado: true, telefone: '5511900000009', modeloNome: 'duvida_donatella', esperaMin: 10, diretoEquipe: ['revisao' as const] };
const delegacao = { usuarioId: 'usuario-ficticio', nome: 'Pessoa Fictícia', perfilId: 'perfil-ficticio', sessaoVersao: 3 };

describe('configuração das dúvidas ao consultor', () => {
  it('valida exatamente os campos do painel e exige celular e template para ligar', () => {
    expect(() => validarEntradaDuvidas(entrada)).not.toThrow();
    expect(() => validarEntradaDuvidas({ ...entrada, habilitado: false, telefone: '', modeloNome: '' })).not.toThrow();
    expect(() => validarEntradaDuvidas({ ...entrada, telefone: '' })).toThrow('OPERACAO_DUVIDAS_INCOMPLETO_INVALIDO');
    expect(() => validarEntradaDuvidas({ ...entrada, modeloNome: '' })).toThrow('OPERACAO_DUVIDAS_INCOMPLETO_INVALIDO');
    for (const errado of [{ ...entrada, esperaMin: 4 }, { ...entrada, esperaMin: 31 }, { ...entrada, esperaMin: 10.5 }, { ...entrada, diretoEquipe: ['revisao', 'revisao'] }, { ...entrada, diretoEquipe: ['outro'] }, { ...entrada, telefone: '551190000000' }, { ...entrada, modeloNome: 'Com Espaço' }, { ...entrada, delegacao }, (({ esperaMin: _e, ...r }) => r)(entrada)])
      expect(() => validarEntradaDuvidas(errado), JSON.stringify(errado)).toThrow('OPERACAO_DUVIDAS_INVALIDO');
  });
  it('lê o salvo sem confiar no formato e só fica pronta com quem delegou', () => {
    expect(lerConfiguracaoDuvidas(null)).toEqual(CONFIGURACAO_DUVIDAS_PADRAO);
    expect(lerConfiguracaoDuvidas({ habilitado: true, telefone: 'x', esperaMin: 99, diretoEquipe: ['venda', 'nada'], delegacao: { usuarioId: '' } })).toEqual({ ...CONFIGURACAO_DUVIDAS_PADRAO, habilitado: true, diretoEquipe: ['venda'] });
    const salva = lerConfiguracaoDuvidas({ ...entrada, delegacao });
    expect(salva.delegacao).toEqual(delegacao);
    expect(configuracaoDuvidasPronta(salva)).toBe(true);
    expect(configuracaoDuvidasPronta({ ...salva, delegacao: null })).toBe(false);
    expect(configuracaoDuvidasPronta({ ...salva, habilitado: false })).toBe(false);
    expect(identidadeDelegada(delegacao)).toEqual({ id: 'usuario-ficticio', nome: 'Pessoa Fictícia', perfilId: 'perfil-ficticio', sessaoVersao: 3, permissoes: [], tipo: 'usuario' });
  });
  it('alergia, reembolso e desconto vão direto à equipe; o resto pergunta ao consultor', () => {
    const c = lerConfiguracaoDuvidas({ ...entrada, delegacao });
    expect(vaiDiretoEquipe(c, 'REVISAO_HUMANA_OBRIGATORIA')).toBe(true);
    for (const motivo of ['SEM_FONTE_VIGENTE', 'HUMANO_SOLICITADO', 'PEDIDO_CORPORATIVO', 'MIDIA_SEM_EVIDENCIA_CONFIAVEL', 'PROVEDOR_SOLICITOU_APOIO']) expect(vaiDiretoEquipe(c, motivo), motivo).toBe(false);
    const todos = lerConfiguracaoDuvidas({ ...entrada, diretoEquipe: ['humano', 'venda', 'revisao', 'midia'] });
    for (const motivo of ['HUMANO_SOLICITADO', 'PEDIDO_CORPORATIVO', 'ORCAMENTO', 'DIFICULDADE_NO_SITE', 'MIDIA_SEM_EVIDENCIA_CONFIAVEL']) expect(vaiDiretoEquipe(todos, motivo), motivo).toBe(true);
    expect(vaiDiretoEquipe(todos, 'SEM_FONTE_VIGENTE')).toBe(false);
  });
  it('o painel aponta celular incompleto e o que falta para ligar', () => {
    expect(problemasDuvidasConsultor({ ...entrada, telefone: '+55 (11) 90000-0009' })).toEqual([]);
    expect(problemasDuvidasConsultor({ ...entrada, telefone: '(11) 90000-000' })[0]).toContain('número incompleto');
    expect(problemasDuvidasConsultor({ ...entrada, telefone: '', modeloNome: '' })).toEqual(['Seu celular: obrigatório para ligar as perguntas.', 'Escolha o template da pergunta para ligar.']);
    expect(problemasDuvidasConsultor({ ...entrada, habilitado: false, telefone: '', modeloNome: '' })).toEqual([]);
  });
});

describe('celular com e sem o nono dígito', () => {
  it('o WhatsApp manda o celular antigo sem o 9: os dois números são o mesmo', () => {
    expect(telefoneCanonico('5551980000301')).toBe('555180000301');
    expect(telefoneCanonico('555180000301')).toBe('555180000301');
    expect(mesmoTelefone('5551980000301', '555180000301')).toBe(true);
    expect(mesmoTelefone('555180000301', '5551980000301')).toBe(true);
    expect(mesmoTelefone('5551980000301', '5551980000302')).toBe(false);
    expect(mesmoTelefone('', '')).toBe(false);
  });
  it('fixo e número estrangeiro ficam como estão', () => {
    expect(telefoneCanonico('551132000000')).toBe('551132000000');
    expect(variantesTelefone('551132000000')).toEqual(['551132000000']);
    expect(variantesTelefone('14155550123')).toEqual(['14155550123']);
    expect(mesmoTelefone('551132000000', '5511932000000')).toBe(false);
  });
  it('as grafias de um celular são as duas, de qualquer lado que se comece', () => {
    expect(variantesTelefone('5551980000301')).toEqual(['5551980000301', '555180000301']);
    expect(variantesTelefone('555180000301')).toEqual(['555180000301', '5551980000301']);
  });
});

describe('pergunta ao consultor', () => {
  it('o template tem 0 ou 3 variáveis: cliente, pergunta e o que faltou, em uma linha', () => {
    const v = variaveisPerguntaDuvida(tresVariaveis, { cliente: 'Ana Souza', pergunta: 'Vocês entregam\nem Alphaville\tno sábado?', motivo: 'SEM_FONTE_VIGENTE' });
    expect(v).toEqual(['Ana Souza', '“Vocês entregam em Alphaville no sábado?”', 'Não achei essa informação na base']);
    expect(v!.every(x => !/[\n\t]| {5}/.test(x))).toBe(true);
    expect(variaveisPerguntaDuvida(corpo('Nova dúvida da Donatella. Abra o painel.'), { cliente: '', pergunta: 'x', motivo: 'X' })).toEqual([]);
    expect(variaveisPerguntaDuvida(corpo('Dúvida de {{1}}: {{2}}', ['Ana', 'x']), { cliente: 'Ana', pergunta: 'x', motivo: 'X' })).toBeNull();
    expect(variaveisPerguntaDuvida(tresVariaveis, { cliente: '', pergunta: 'p'.repeat(900), motivo: 'X' })![1].length).toBeLessThanOrEqual(300);
  });
  it('explica o que faltou em português', () => {
    expect(rotuloFaltouDuvida('HUMANO_SOLICITADO')).toBe('O cliente pediu um atendente');
    expect(rotuloFaltouDuvida('FERRAMENTA_OU_LIMITE_INDISPONIVEL')).toContain('fora do ar');
    // A falha da própria IA (limite do dia ou provedor) não é culpa de uma consulta.
    expect(rotuloFaltouDuvida('PROVEDOR_OU_LIMITE_INDISPONIVEL')).toBe('A IA ficou fora do ar ou o limite de gasto do dia acabou');
    expect(rotuloFaltouDuvida('QUALQUER_OUTRO')).toBe('Não consegui responder com segurança');
  });
  it('entende equipe, assumo, 1 e 2; o resto é a resposta', () => {
    expect(interpretarRespostaConsultor('Equipe!')).toEqual({ tipo: 'equipe' });
    expect(interpretarRespostaConsultor('chama a equipe')).toEqual({ tipo: 'equipe' });
    expect(interpretarRespostaConsultor('Assumo.')).toEqual({ tipo: 'assumo' });
    expect(interpretarRespostaConsultor('deixa comigo')).toEqual({ tipo: 'assumo' });
    expect(interpretarRespostaConsultor(' 1 ')).toEqual({ tipo: 'guardar' });
    expect(interpretarRespostaConsultor('2')).toEqual({ tipo: 'nao_guardar' });
    expect(interpretarRespostaConsultor('Sim, entregamos lá. A equipe confirma o horário.')).toEqual({ tipo: 'texto', texto: 'Sim, entregamos lá. A equipe confirma o horário.' });
    expect(interpretarRespostaConsultor('12')).toEqual({ tipo: 'texto', texto: '12' });
  });
  it('a faixa mostra quanto falta para o plantão ou que já foi respondida', () => {
    const agora = Date.parse('2026-12-01T12:00:00Z');
    expect(situacaoDuvida({ estado: 'enviada', equipeEm: '2026-12-01T12:07:30Z' }, agora)).toBe('plantão em 8 min');
    expect(situacaoDuvida({ estado: 'enviada', equipeEm: '2026-12-01T11:59:00Z' }, agora)).toBe('chamando o plantão');
    expect(situacaoDuvida({ estado: 'retomada', equipeEm: '2026-12-01T12:07:30Z' }, agora)).toBe('respondida, ela está retomando');
  });
});

describe('o que vira conhecimento', () => {
  it('produto e procedimento viram proposta, com a pergunta junto da resposta', () => {
    const p = propostaConhecimento({ tema: 'produto', pergunta: 'A tábua para 10 serve quantas pessoas num lanche leve?', resposta: 'Serve bem até 12 pessoas num lanche leve.' });
    expect(p).toEqual({ estado: 'aguardando', pergunta: 'A tábua para 10 serve quantas pessoas num lanche leve?', resposta: 'Pergunta de cliente: “A tábua para 10 serve quantas pessoas num lanche leve?”. Resposta da Grazing: Serve bem até 12 pessoas num lanche leve.', categoria: 'produto' });
    expect(propostaConhecimento({ tema: 'procedimento', pergunta: 'Posso levar a tábua no carro?', resposta: 'Pode, deixe na horizontal e longe do sol.' })).toMatchObject({ estado: 'aguardando', categoria: 'procedimento' });
  });
  it('preço, frete, agenda, estoque, pedido, dado pessoal, exceção e resposta curta ficam só na conversa', () => {
    expect(propostaConhecimento({ tema: 'frete', pergunta: 'Entregam em Alphaville?', resposta: 'Sim, por R$ 30.' })).toEqual({ estado: 'so_conversa', motivo: 'comercial' });
    expect(propostaConhecimento({ tema: 'produto', pergunta: 'Qual o valor da tábua?', resposta: 'Custa cento e vinte.' })).toEqual({ estado: 'so_conversa', motivo: 'comercial' });
    expect(propostaConhecimento({ tema: 'procedimento', pergunta: 'Posso retirar?', resposta: 'Pode, combine pelo 11 91234-5678.' })).toEqual({ estado: 'so_conversa', motivo: 'dados_pessoais' });
    expect(propostaConhecimento({ tema: 'excecao', pergunta: 'Pedido corporativo para 80', resposta: 'Vamos montar uma composição especial.' })).toEqual({ estado: 'so_conversa', motivo: 'caso_especifico' });
    expect(propostaConhecimento({ tema: 'procedimento', pergunta: 'Pode?', resposta: 'Sim.' })).toEqual({ estado: 'so_conversa', motivo: 'curta' });
    expect(TEXTOS_CONSULTOR.soConversa('Ana', 'comercial')).toBe('Respondi Ana com a sua informação. Como envolve preço, frete, prazo, agenda ou pedido, que mudam com frequência, ela valeu só para esta conversa.');
  });
});

describe('retomada no orquestrador', () => {
  const limites: LimitesIA = { maxChamadas: 3, custoPorChamadaCentavos: 50, maxCustoCentavos: 150, maxDuracaoMs: 30000, timeoutChamadaMs: 10000 };
  const base: TarefaIA = { id: 'tarefa-ficticia', atorId: 'service:donatella-ia', empresaId: 'grazing', conversaId: 'conversa-ficticia', clienteId: 'cliente-ficticio', versao: 3, mensagemOrigemId: 'mensagem-ficticia', pergunta: 'Quero falar com um atendente: vocês entregam em Alphaville no sábado?', tema: 'frete' };
  const apoio: FonteIA = { id: 'duvida-ficticia', versao: 1, empresaId: 'grazing', clienteId: 'cliente-ficticio', tema: 'frete', origem: 'apoio', estado: 'aprovado', inicio: 0, fim: Date.now() + 3600000, conteudo: 'Resposta da equipe, válida para esta conversa: entregamos em Alphaville aos sábados, frete R$ 30.' };
  function portas(t: TarefaIA, fontesApoio: FonteIA[]) {
    let decisao: DecisaoIA | undefined; const pedidos: string[][] = [], apoios: string[] = [];
    const p: PortasIA = {
      repositorio: {
        contexto: async () => ({ empresaId: t.empresaId, conversaId: t.conversaId, clienteId: t.clienteId, versao: t.versao, estado: 'ia', modo: 'automatico' }),
        reservar: async () => ({ lease: 'lease-ficticio', ...(decisao ? { decisao } : {}) }), reservarChamada: async () => true,
        preservarApoio: async (_t, _l, d) => d, concluir: async (_t, _l, d) => { decisao = d; return d; },
      },
      autorizar: async () => true, automaticoAutorizado: true, respostaRedigida: true,
      conhecimento: async () => [], ferramenta: async () => [], apoio: async () => fontesApoio,
      provedor: async pedido => { pedidos.push(pedido.fontes.map(f => f.id)); return { selecoes: [{ id: apoio.id, versao: 1 }], texto: 'Entregamos em Alphaville aos sábados, e o frete fica em R$ 30.' }; },
      revalidarFontes: async () => true, solicitarApoio: async (_t, motivo) => { apoios.push(motivo); return { id: 'caso-ficticio' }; },
    };
    return { p, pedidos, apoios };
  }
  it('sem retomada, pedir atendente continua indo para o apoio sem chamar o modelo', async () => {
    const { p, pedidos, apoios } = portas(base, [apoio]);
    expect((await orquestrarIA(base, limites, p)).estado).toBe('aguardando_apoio');
    expect(apoios).toEqual(['HUMANO_SOLICITADO']); expect(pedidos).toEqual([]);
  });
  it('na retomada, a resposta do consultor vira fonte mesmo em frete e a Donatella responde', async () => {
    const t = { ...base, retomada: { duvidaId: 'duvida-ficticia', casoId: 'caso-ficticio', chamadasBase: 2, custoBase: 50 } };
    const { p, pedidos, apoios } = portas(t, [apoio]);
    const r = await orquestrarIA(t, limites, p);
    expect(r.estado).toBe('rascunho'); expect('texto' in r && r.texto).toContain('R$ 30');
    expect(pedidos).toEqual([['duvida-ficticia']]); expect(apoios).toEqual([]);
  });
  it('fonte de apoio de outro cliente ou vencida não entra; sem fonte, volta a pedir apoio', async () => {
    const t = { ...base, retomada: { duvidaId: 'duvida-ficticia', casoId: 'caso-ficticio', chamadasBase: 0, custoBase: 0 } };
    const { p, pedidos, apoios } = portas(t, [{ ...apoio, clienteId: 'outro-cliente' }, { ...apoio, id: 'vencida', fim: Date.now() - 1 }]);
    expect((await orquestrarIA(t, limites, p)).estado).toBe('aguardando_apoio');
    expect(apoios).toEqual(['SEM_FONTE_VIGENTE']); expect(pedidos).toEqual([]);
  });
  it('retomada malformada é recusada', async () => {
    const { p } = portas(base, []);
    await expect(orquestrarIA({ ...base, retomada: { duvidaId: 'x', casoId: 'y', chamadasBase: -1, custoBase: 0 } }, limites, p)).rejects.toThrow('IA_TAREFA_INVALIDA');
  });
});
