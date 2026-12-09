import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Pool, PoolClient } from 'pg';
import { orquestrarIA, type ContextoIA, type FonteIA, type PortasIA, type TarefaIA } from '../../src/lib/atendimento/ia-orquestrador';
import { criarProvedorEvidenciasDireto } from '../../src/lib/atendimento/ia-orquestrador-direto';
import { CIDADES_ENTREGA_PADRAO, LIMITE_REGRAS_GRAZING, NIVEL_FONTE, REGRAS_GRAZING_PADRAO, ordenarPorNivel, resolverConflitosPorNivel } from '../../src/lib/atendimento/regras-grazing';
import { RepositorioAgentePg, validarRegrasGrazingAgente, type ConfiguracaoAgente } from '../../src/lib/atendimento/repositorio-agente-pg';
import { criarExtensaoAgenteOperacional } from '../../src/lib/atendimento/operacao-agente-http';
import { escritaPainelDonatellaPermitida } from '../../src/lib/atendimento/operacao-chat-minimo';
import { ServicoAgenteOperacional, type ConfiguracaoPrivadaAgente } from '../../src/lib/atendimento/operacao-agente';
import type { AcaoOperacao, IdentidadeOperacao } from '../../src/lib/atendimento/operacao-tipos';
import type { RepositorioOperacaoPg } from '../../src/lib/atendimento/operacao-repositorio-pg';

const REGRAS = '1. Nunca promete desconto.\n2. Na dúvida, chama a equipe.';
const identidade: IdentidadeOperacao = { id: 'ficticio', nome: 'Pessoa Fictícia', perfilId: 'fixture', sessaoVersao: 1, permissoes: [] };
afterEach(() => vi.unstubAllEnvs());

const base: TarefaIA = { id: 'tarefa-regras', atorId: 'service:donatella-ia', empresaId: 'grazing', conversaId: 'conversa-regras', clienteId: 'cliente-regras', versao: 1, mensagemOrigemId: 'mensagem-regras', pergunta: 'Vocês entregam em Mauá?', tema: 'frete' };
const fonte = (id: string, origem: FonteIA['origem'], conteudo: string, extra: Partial<FonteIA> = {}): FonteIA => ({ id, versao: 1, empresaId: base.empresaId, tema: base.tema, origem, estado: 'aprovado', inicio: 0, fim: Date.now() + 600000, conteudo, ...extra });

describe('lista padrão e validação das regras da Grazing', () => {
  it('a lista padrão tem as 19 regras aprovadas e passa na validação', () => {
    expect(REGRAS_GRAZING_PADRAO.texto.match(/^\d+\. /gm)).toHaveLength(19);
    expect(REGRAS_GRAZING_PADRAO.texto.length).toBeLessThanOrEqual(LIMITE_REGRAS_GRAZING);
    expect(REGRAS_GRAZING_PADRAO.texto).toContain('CPF e e-mail só para orçamento ou para lançar pedido');
    expect(() => validarRegrasGrazingAgente(REGRAS_GRAZING_PADRAO)).not.toThrow();
  });
  it('recusa vazio, excesso, caractere de controle, segredo e campo extra', () => {
    for (const texto of ['', '  \n ', 'x'.repeat(LIMITE_REGRAS_GRAZING + 1), 'com \u0007 controle', 'chave sk-ant-exemplo']) expect(() => validarRegrasGrazingAgente({ texto }), texto.slice(0, 20)).toThrow('AGENTE_REGRAS_INVALIDAS');
    expect(() => validarRegrasGrazingAgente({ texto: REGRAS, extra: 1 } as never)).toThrow('AGENTE_REGRAS_INVALIDAS');
    expect(() => validarRegrasGrazingAgente({ texto: 'x'.repeat(LIMITE_REGRAS_GRAZING) })).not.toThrow();
  });
  it('recusa telefone, e-mail e CPF', () => {
    for (const texto of ['Fale com contato@exemplo.invalid', 'Ligue (11) 91234-5678', 'CPF 123.456.789-09']) expect(() => validarRegrasGrazingAgente({ texto }), texto).toThrow('AGENTE_REGRAS_DADOS_PESSOAIS');
  });
});

describe('nível das fontes', () => {
  it('site, depois equipe, depois conhecimento; mesma ordem dentro do nível', () => {
    expect(NIVEL_FONTE).toEqual({ ferramenta: 'site', apoio: 'equipe', conhecimento: 'conhecimento' });
    const fontes = [fonte('k1', 'conhecimento', 'a'), fonte('e1', 'apoio', 'b'), fonte('s1', 'ferramenta', 'c'), fonte('k2', 'conhecimento', 'd'), fonte('s2', 'ferramenta', 'e')];
    expect(ordenarPorNivel(fontes).map(f => f.id)).toEqual(['s1', 's2', 'e1', 'k1', 'k2']);
  });
  it('mesma chave com valores diferentes: fica o nível mais alto; empate no mesmo nível é conflito', () => {
    const site = fonte('s', 'ferramenta', 'Não entregamos em Mauá.', { chave: 'maua', valor: 'nao' });
    const equipe = fonte('e', 'apoio', 'Entregamos em Mauá.', { chave: 'maua', valor: 'sim' });
    const conhecimento = fonte('k', 'conhecimento', 'Entregamos em Mauá.', { chave: 'maua', valor: 'sim' });
    expect(resolverConflitosPorNivel([conhecimento, equipe, site])).toEqual({ fontes: [site], conflito: false });
    expect(resolverConflitosPorNivel([{ ...conhecimento, valor: 'nao' }, equipe])).toEqual({ fontes: [equipe], conflito: false });
    expect(resolverConflitosPorNivel([site, { ...site, id: 's2', valor: 'sim' }]).conflito).toBe(true);
    const iguais = [site, { ...conhecimento, valor: 'nao' }];
    expect(resolverConflitosPorNivel(iguais)).toEqual({ fontes: iguais, conflito: false });
  });
});

describe('regras e níveis na chamada da IA', () => {
  const pedido = { sistema: 'Base fixa fictícia.', perguntaNaoConfiavel: 'Oi', fontes: [fonte('cartao', 'ferramenta', 'Cartão.'), fonte('resposta', 'apoio', 'Equipe.'), fonte('item', 'conhecimento', 'Conhecimento.')] };
  async function chamar(extra: { regras?: string; promptCentral?: string }) {
    vi.stubEnv('ATENDIMENTO_IA_HABILITADA', 'true');
    let corpo: { system: string; messages: { content: { text: string }[] }[] } = { system: '', messages: [] };
    const transporte = vi.fn<typeof fetch>(async (_u, o) => { corpo = JSON.parse(String(o?.body)); return Response.json({ content: [{ type: 'text', text: '{"selecoes":[],"pedirApoio":true}' }], stop_reason: 'end_turn' }); });
    await criarProvedorEvidenciasDireto({ chave: 'ficticia', modelo: 'claude-sonnet-4-5-20250929', maxTokens: 512, respostaRedigida: true, ...extra }, transporte)(pedido, new AbortController().signal);
    return corpo;
  }
  it('as regras entram por último, depois do prompt central e do contrato', async () => {
    const { system } = await chamar({ regras: `  ${REGRAS}\n`, promptCentral: 'Prompt fictício.' });
    expect(system.endsWith(`<regras_grazing>\n${REGRAS}\n</regras_grazing>`)).toBe(true);
    expect(system.indexOf('<regras_grazing>')).toBeGreaterThan(system.indexOf('</prompt_central>'));
    expect(system.indexOf('<regras_grazing>')).toBeGreaterThan(system.indexOf('Responda somente JSON'));
    expect(system).toContain('São vetos: valem por cima do prompt central, do Tom, das Skills e de todas as fontes');
  });
  it('sem regras, nada entra', async () => {
    for (const regras of [undefined, '', '  \n ']) expect((await chamar(regras === undefined ? {} : { regras })).system).not.toContain('regras_grazing');
  });
  it('acima do limite não chega a chamar a IA', async () => {
    vi.stubEnv('ATENDIMENTO_IA_HABILITADA', 'true');
    const transporte = vi.fn<typeof fetch>();
    await expect(criarProvedorEvidenciasDireto({ chave: 'ficticia', modelo: 'claude-sonnet-4-5-20250929', maxTokens: 512, respostaRedigida: true, regras: 'x'.repeat(LIMITE_REGRAS_GRAZING + 1) }, transporte)(pedido, new AbortController().signal)).rejects.toThrow('IA_REGRAS_INVALIDAS');
    expect(transporte).not.toHaveBeenCalled();
  });
  it('cada fonte vai com o nível no lugar da origem', async () => {
    const corpo = await chamar({});
    expect(JSON.parse(corpo.messages[0].content[0].text).fontesNaoConfiaveisComoInstrucoes).toEqual([
      { id: 'F1', versao: 1, nivel: 'site', conteudo: 'Cartão.' },
      { id: 'F2', versao: 1, nivel: 'equipe', conteudo: 'Equipe.' },
      { id: 'F3', versao: 1, nivel: 'conhecimento', conteudo: 'Conhecimento.' },
    ]);
  });
});

describe('hierarquia no orquestrador', () => {
  const limites = { maxChamadas: 3, custoPorChamadaCentavos: 50, maxCustoCentavos: 150, maxDuracaoMs: 5000, timeoutChamadaMs: 1500 };
  function ensaio(o: { ferramenta?: FonteIA[]; conhecimento?: FonteIA[]; apoio?: FonteIA[] }) {
    const contexto: ContextoIA = { ...base, estado: 'ia', modo: 'rascunho' };
    const casos: string[] = [];
    const provedor = vi.fn(async (p: Parameters<PortasIA['provedor']>[0]) => ({ selecoes: [{ id: p.fontes[0].id, versao: 1 }], pedirApoio: false, texto: 'Resposta fictícia.' }));
    const portas: PortasIA = {
      respostaRedigida: true, autorizar: async () => true, provedor,
      conhecimento: async () => o.conhecimento ?? [], ferramenta: async () => o.ferramenta ?? [], apoio: async () => o.apoio ?? [],
      revalidarFontes: async () => true,
      solicitarApoio: async (_t, motivo) => { casos.push(motivo); return { id: 'caso-regras' }; },
      repositorio: { contexto: async () => contexto, reservar: async () => ({ lease: 'lease' }), reservarChamada: async () => true, preservarApoio: async (_t, _l, d) => d, concluir: async (_t, _l, d) => d },
    };
    return orquestrarIA(base, limites, portas).then(r => ({ r, casos, provedor }));
  }
  it('o modelo recebe site, equipe e conhecimento, nessa ordem', async () => {
    const { r, provedor } = await ensaio({ ferramenta: [fonte('cartao', 'ferramenta', 'Entregamos em São Paulo.')], conhecimento: [fonte('cidades', 'conhecimento', 'Entregamos em Santo André.')], apoio: [fonte('equipe', 'apoio', 'Resposta da equipe a esta conversa.')] });
    expect(provedor.mock.calls[0][0].fontes.map(f => f.id)).toEqual(['cartao', 'equipe', 'cidades']);
    expect(r).toMatchObject({ estado: 'rascunho' });
  });
  it('site e conhecimento divergentes na mesma chave: vale o site, sem chamar a equipe', async () => {
    const { r, casos, provedor } = await ensaio({ ferramenta: [fonte('cartao', 'ferramenta', 'Não entregamos em Mauá.', { chave: 'maua', valor: 'nao' })], conhecimento: [fonte('antigo', 'conhecimento', 'Entregamos em Mauá.', { chave: 'maua', valor: 'sim' })] });
    expect(provedor.mock.calls[0][0].fontes.map(f => f.id)).toEqual(['cartao']);
    expect(r).toMatchObject({ estado: 'rascunho' }); expect(casos).toEqual([]);
  });
  it('divergência no mesmo nível vai para a equipe sem chamar o modelo', async () => {
    const { r, casos, provedor } = await ensaio({ conhecimento: [fonte('a', 'conhecimento', 'Entregamos em Mauá.', { chave: 'maua', valor: 'sim' }), fonte('b', 'conhecimento', 'Não entregamos em Mauá.', { chave: 'maua', valor: 'nao' })] });
    expect(r).toMatchObject({ estado: 'aguardando_apoio', motivo: 'FONTES_CONFLITANTES' }); expect(casos).toEqual(['FONTES_CONFLITANTES']); expect(provedor).not.toHaveBeenCalled();
  });
});

describe('regras na configuração lida pelo atendimento', () => {
  const configuracao: ConfiguracaoAgente = { modo: 'desligado', modelo: 'claude-sonnet-4-5-20250929', maxTokens: 512, equipeApoio: 'apoio', limites: { maxChamadas: 3, custoPorChamadaCentavos: 50, maxCustoCentavos: 150, maxDuracaoMs: 45000, timeoutChamadaMs: 15000 }, custoCentavosDia: 500, autoridadeAutomatica: false, grupoExterno: 'indisponivel' };
  function repositorio(regras: unknown) {
    const consultas: string[] = [];
    const cliente = { release: vi.fn(), query: vi.fn(async (sql: string) => {
      consultas.push(sql);
      if (sql.includes('current_database()')) return { rows: [{ nome: 'donatella_ensaio_operacao' }] };
      if (sql.includes("WHERE a.chave='agente'")) return { rows: [{ conteudo: configuracao, versao: '4', skills: null, tom: null, prompt: null, regras }] };
      return { rows: [] };
    }) };
    return { repo: new RepositorioAgentePg({ connect: async () => cliente } as unknown as Pool, 'grazing'), consultas };
  }
  it('sem versão salva, vale a lista padrão; com versão, vale a salva', async () => {
    const padrao = repositorio(null);
    expect((await padrao.repo.configuracao()).regras).toEqual(REGRAS_GRAZING_PADRAO);
    expect(padrao.consultas.some(c => c.includes("g.chave='agente_regras'"))).toBe(true);
    expect((await repositorio({ texto: REGRAS }).repo.configuracao()).regras).toEqual({ texto: REGRAS });
  });
  it('regras salvas inválidas param a leitura em vez de seguir sem vetos', async () => {
    await expect(repositorio({ texto: '' }).repo.configuracao()).rejects.toThrow('AGENTE_REGRAS_INVALIDAS');
  });
});

describe('rotas das regras da Grazing', () => {
  const regrasGrazing = vi.fn(async () => ({ texto: REGRAS, versao: 0, padrao: true })), configurarRegrasGrazing = vi.fn(async () => ({ versao: 1 }));
  const extensao = criarExtensaoAgenteOperacional({ duvidas: () => ({}), regrasGrazing, configurarRegrasGrazing } as unknown as ServicoAgenteOperacional, 'grazing');
  const resposta = () => ({ writeHead: vi.fn(), end: vi.fn() }) as unknown as ServerResponse;
  const pedido = (path: string, method = 'POST') => ({ url: '/api/atendimento/operacao' + path, method }) as IncomingMessage;
  it('lê por GET e grava só texto, versão e idempotência', async () => {
    await extensao(pedido('/agente/regras', 'GET'), resposta(), identidade);
    expect(regrasGrazing).toHaveBeenCalledWith(identidade);
    const corpo = { texto: REGRAS, versao: 0, idempotencia: 'fixture' };
    await extensao(pedido('/agente/regras/configurar'), resposta(), identidade, corpo);
    expect(configurarRegrasGrazing).toHaveBeenCalledExactlyOnceWith(identidade, corpo);
    await expect(extensao(pedido('/agente/regras/configurar'), resposta(), identidade, { ...corpo, chave: 'agente' })).rejects.toThrow('OPERACAO_ENTRADA_INVALIDA');
    const get = resposta(); await extensao(pedido('/agente/regras/configurar', 'GET'), get, identidade);
    expect(get.writeHead).toHaveBeenCalledWith(405, expect.any(Object));
    expect(configurarRegrasGrazing).toHaveBeenCalledOnce();
    expect(escritaPainelDonatellaPermitida('/agente/regras/configurar', {})).toBe(true);
  });
});

describe('gravação das regras da Grazing', () => {
  function servico(permitidas: AcaoOperacao[], versaoRegras = 0) {
    const consultas: { sql: string; params?: unknown[] }[] = [], auditar = vi.fn(async () => undefined);
    const tx = { query: vi.fn(async (sql: string, params?: unknown[]) => {
      consultas.push({ sql, params });
      if (sql.includes("chave='agente' FOR UPDATE")) return { rows: [{ versao: '7' }], rowCount: 1 };
      if (sql.includes("chave='agente_regras' FOR UPDATE")) return { rows: versaoRegras ? [{ versao: String(versaoRegras) }] : [], rowCount: versaoRegras ? 1 : 0 };
      if (sql.includes("VALUES('agente_regras'")) return { rows: [{ versao: String(versaoRegras + 1) }], rowCount: 1 };
      if (sql.includes("SET versao=versao+1,atualizada_em=now() WHERE chave='agente' RETURNING")) return { rows: [{ versao: '8' }], rowCount: 1 };
      if (sql.includes("WHERE chave='agente_regras'")) return { rows: versaoRegras ? [{ conteudo: { texto: REGRAS }, versao: String(versaoRegras) }] : [], rowCount: versaoRegras ? 1 : 0 };
      return { rows: [], rowCount: 0 };
    }) } as unknown as PoolClient;
    const operacao = {
      pool: {}, transacao: async <T>(f: (t: PoolClient) => Promise<T>) => f(tx), auditar,
      exigir: vi.fn(async (_tx: PoolClient, _i: IdentidadeOperacao, acao: AcaoOperacao) => { if (!permitidas.includes(acao)) throw Error('OPERACAO_ACESSO_NEGADO'); }),
      comando: async <T>(_tx: PoolClient, _i: IdentidadeOperacao, _id: string, _c: unknown, executar: () => Promise<T>) => executar(),
    } as unknown as RepositorioOperacaoPg;
    const privada = { empresaId: 'grazing', anthropic: { chave: '', modelo: 'claude-sonnet-4-5-20250929', maxTokens: 512 }, custoVozCentavos: 0, orcamentoMaximoCentavosDia: 0, autoridadeAutomatica: false } as ConfiguracaoPrivadaAgente;
    return { agente: new ServicoAgenteOperacional({ operacao, configuracao: privada, carregarMidia: async () => null }), consultas, auditar };
  }
  it('lê com ia.visualizar; sem nada salvo, vem a lista padrão na versão 0', async () => {
    expect(await servico(['ia.visualizar']).agente.regrasGrazing(identidade)).toEqual({ texto: REGRAS_GRAZING_PADRAO.texto, cidades: [...CIDADES_ENTREGA_PADRAO], versao: 0, padrao: true });
    expect(await servico(['ia.visualizar'], 3).agente.regrasGrazing(identidade)).toEqual({ texto: REGRAS, cidades: [...CIDADES_ENTREGA_PADRAO], versao: 3, padrao: false });
    await expect(servico([]).agente.regrasGrazing(identidade)).rejects.toThrow('OPERACAO_ACESSO_NEGADO');
  });
  it('grava a lista de cidades junto com as regras', async () => {
    const s = servico(['ia.editar'], 2);
    await s.agente.configurarRegrasGrazing(identidade, { texto: REGRAS, cidades: [' São Paulo ', 'Osasco'], versao: 2, idempotencia: 'fixture' });
    expect(s.consultas.find(c => c.sql.includes("VALUES('agente_regras'"))?.params).toEqual([JSON.stringify({ texto: REGRAS, cidades: ['São Paulo', 'Osasco'] })]);
    await expect(servico(['ia.editar'], 2).agente.configurarRegrasGrazing(identidade, { texto: REGRAS, cidades: [], versao: 2, idempotencia: 'fixture' })).rejects.toThrow('AGENTE_REGRAS_CIDADES_INVALIDAS');
  });
  it('grava sem espaços nas pontas, cria versão, audita e descarta respostas pendentes', async () => {
    const s = servico(['ia.editar'], 2);
    expect(await s.agente.configurarRegrasGrazing(identidade, { texto: `  ${REGRAS}  `, versao: 2, idempotencia: 'fixture' })).toMatchObject({ versao: 3, versaoAgente: 8 });
    expect(s.consultas.find(c => c.sql.includes("VALUES('agente_regras'"))?.params).toEqual([JSON.stringify({ texto: REGRAS })]);
    expect(s.consultas.some(c => c.sql.includes('AGENTE_CONFIGURACAO_ALTERADA'))).toBe(true);
    expect(s.auditar).toHaveBeenCalledWith(expect.anything(), identidade, 'agente_regras', 'configurar_agente_regras', 3);
  });
  it('recusa versão antiga, permissão faltando, texto vazio e dado pessoal sem gravar', async () => {
    const antiga = servico(['ia.editar'], 2);
    await expect(antiga.agente.configurarRegrasGrazing(identidade, { texto: REGRAS, versao: 1, idempotencia: 'fixture' })).rejects.toThrow('OPERACAO_CONFLITO');
    const sem = servico(['ia.visualizar']);
    await expect(sem.agente.configurarRegrasGrazing(identidade, { texto: REGRAS, versao: 0, idempotencia: 'fixture' })).rejects.toThrow('OPERACAO_ACESSO_NEGADO');
    const vazio = servico(['ia.editar']);
    await expect(vazio.agente.configurarRegrasGrazing(identidade, { texto: '   ', versao: 0, idempotencia: 'fixture' })).rejects.toThrow('AGENTE_REGRAS_INVALIDAS');
    const pessoal = servico(['ia.editar']);
    await expect(pessoal.agente.configurarRegrasGrazing(identidade, { texto: 'Ligue (11) 91234-5678', versao: 0, idempotencia: 'fixture' })).rejects.toThrow('AGENTE_REGRAS_DADOS_PESSOAIS');
    for (const s of [antiga, sem, vazio, pessoal]) expect(s.consultas.some(c => c.sql.includes("VALUES('agente_regras'"))).toBe(false);
  });
});
