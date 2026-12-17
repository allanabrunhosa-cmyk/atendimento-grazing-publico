import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { FalhaProvedorIA, responderIADireta, type ObservacaoConsumoIA } from '../../src/lib/atendimento/ia-direta';
import { criarProvedorEvidenciasDireto } from '../../src/lib/atendimento/ia-orquestrador-direto';
import { falhaSeguidaIA, JANELA_FALHA_IA_MS, MOTIVOS_FALHA_IA, motivoFalhaIA, textoFalhaIA, type ChamadaIARegistrada } from '../../src/lib/atendimento/ia-falhas';
import { falhaIAOperacao } from '../../apps/atendimento-chat-consulta/operacao-api';

// Chaves, mensagens e datas fictícias, escritas para o teste.
const pedido = { chave: 'chave-exclusivamente-ficticia', modelo: 'claude-sonnet-5-5', sistema: 'Prompt fictício', maxTokens: 100, mensagens: [{ role: 'user' as const, content: 'Pergunta fictícia' }] };
const erroAnthropic = (status: number, type: string, extra: Record<string, unknown> = {}) => Response.json({ type: 'error', error: { type, message: 'Mensagem privada com chave-exclusivamente-ficticia', ...extra }, request_id: 'req_ficticio' }, { status });
const falha = async (r: Response | (() => Promise<Response>), p: Parameters<typeof responderIADireta>[0] = pedido) => {
  const erro = await responderIADireta(p, async () => (typeof r === 'function' ? r() : r)).catch(e => e);
  expect(erro).toBeInstanceOf(FalhaProvedorIA);
  return erro as FalhaProvedorIA;
};
beforeEach(() => vi.stubEnv('ATENDIMENTO_IA_HABILITADA', 'true'));
afterEach(() => vi.unstubAllEnvs());

describe('motivo da recusa do provedor', () => {
  it('guarda status, tipo e código do erro, nunca a mensagem', async () => {
    const e = await falha(erroAnthropic(401, 'authentication_error'));
    expect(e.resultado).toBe('recusado');
    expect(e.consumo).toMatchObject({ observado: false, statusHttp: 401, erroTipo: 'authentication_error' });
    expect(JSON.stringify(e.consumo)).not.toMatch(/privada|chave-exclusivamente/);
  });
  it('lê o código do teto de gasto dentro de error.details', async () => {
    const e = await falha(erroAnthropic(429, 'rate_limit_error', { details: { error_code: 'enforced_spend_limit_reached' } }));
    expect(e.consumo).toMatchObject({ statusHttp: 429, erroTipo: 'rate_limit_error', erroCodigo: 'enforced_spend_limit_reached' });
  });
  it('lê o status do Google e o código da OpenAI', async () => {
    const google = await falha(Response.json({ error: { code: 429, message: 'privado', status: 'RESOURCE_EXHAUSTED' } }, { status: 429 }), { ...pedido, provedor: 'google', modelo: 'gemini-2.5-flash' });
    expect(google.consumo).toMatchObject({ statusHttp: 429, erroTipo: 'RESOURCE_EXHAUSTED' });
    expect(google.consumo.erroCodigo).toBeUndefined();
    const openai = await falha(Response.json({ error: { message: 'privado', type: 'insufficient_quota', code: 'insufficient_quota' } }, { status: 429 }), { ...pedido, provedor: 'openai', modelo: 'gpt-5' });
    expect(openai.consumo).toMatchObject({ statusHttp: 429, erroTipo: 'insufficient_quota', erroCodigo: 'insufficient_quota' });
  });
  it('corpo grande, fora do formato ou com tipo estranho: fica só o status', async () => {
    for (const r of [new Response('x'.repeat(20000), { status: 400 }), new Response('não é json', { status: 403 }), Response.json({ error: { type: 'tipo com espaço e <tag>' } }, { status: 400 })]) {
      const e = await falha(r);
      expect(e.consumo.statusHttp).toBe(r.status);
      expect(e.consumo.erroTipo).toBeUndefined();
    }
  });
  it('sem resposta (rede) não tem status; 5xx é incerto e guarda o status', async () => {
    const rede = await falha(async () => { throw Error('falha de rede fictícia'); });
    expect(rede.resultado).toBe('incerto');
    expect(rede.consumo.statusHttp).toBeUndefined();
    const sobrecarga = await falha(erroAnthropic(529, 'overloaded_error'));
    expect(sobrecarga).toMatchObject({ resultado: 'incerto', consumo: { statusHttp: 529, erroTipo: 'overloaded_error' } });
  });
  it('resposta 200 fora do formato fica incerta com o status 200', async () => {
    const e = await falha(new Response('{"quebrado"', { status: 200 }));
    expect(e).toMatchObject({ resultado: 'incerto', consumo: { statusHttp: 200 } });
  });
  // Respostas 200 fictícias, com textos que não podem ir para o registro.
  const resposta200 = (extra: Record<string, unknown>) => Response.json({ id: 'msg_ficticio', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 5 }, ...extra });
  it('recusa de segurança: guarda o motivo de parada, a categoria e os blocos, sem texto', async () => {
    const e = await falha(resposta200({ content: [{ type: 'text', text: 'Texto privado da resposta' }], stop_reason: 'refusal', stop_details: { type: 'refusal', category: 'general_harms', explanation: 'Explicação privada' } }));
    expect(e).toMatchObject({ resultado: 'incerto', consumo: { observado: true, tokensSaida: 5, statusHttp: 200, paradaMotivo: 'refusal', recusaCategoria: 'general_harms', blocos: 'text' } });
    expect(JSON.stringify(e.consumo)).not.toMatch(/privad|Explica/);
    expect(motivoFalhaIA(e.consumo)).toBe('recusa_seguranca');
  });
  it('bloco desconhecido, resposta vazia e muitos blocos: guarda só os tipos', async () => {
    const novo = await falha(resposta200({ content: [{ type: 'text', text: 'privado' }, { type: 'bloco_novo' }, { type: 'Tipo <estranho>' }, 'solto'], stop_reason: 'end_turn' }));
    expect(novo.consumo).toMatchObject({ statusHttp: 200, paradaMotivo: 'end_turn', blocos: 'text,bloco_novo,outro,outro' });
    expect(novo.consumo.recusaCategoria).toBeUndefined();
    expect(motivoFalhaIA(novo.consumo)).toBe('resposta_invalida');
    const vazia = await falha(resposta200({ content: [], stop_reason: 'end_turn' }));
    expect(vazia.consumo).toMatchObject({ paradaMotivo: 'end_turn', blocos: 'nenhum' });
    const muitos = await falha(resposta200({ content: Array.from({ length: 12 }, () => ({ type: 'bloco_novo' })), stop_reason: 'parada nova' }));
    expect(muitos.consumo).toMatchObject({ paradaMotivo: 'outro', blocos: [...Array(10).fill('bloco_novo'), 'mais'].join(',') });
  });
  it('a recusa de segurança registrada leva o formato', async () => {
    const registrados: ObservacaoConsumoIA[] = [];
    const provedor = criarProvedorEvidenciasDireto({ chave: 'somente-ficticia', modelo: 'claude-sonnet-5-5', maxTokens: 100, registrarConsumo: o => { registrados.push(o); } }, async () => resposta200({ content: [], stop_reason: 'refusal', stop_details: { type: 'refusal', category: null } }));
    await expect(provedor({ sistema: 'Contrato fictício', perguntaNaoConfiavel: 'Oi', fontes: [] }, new AbortController().signal)).rejects.toThrow('IA_INDISPONIVEL');
    expect(registrados).toHaveLength(1);
    expect(registrados[0]).toMatchObject({ resultado: 'incerta', consumo: { statusHttp: 200, paradaMotivo: 'refusal', blocos: 'nenhum' } });
    expect(registrados[0].consumo.recusaCategoria).toBeUndefined();
  });
  it('o consumo registrado leva o motivo da recusa', async () => {
    const registrados: ObservacaoConsumoIA[] = [];
    const provedor = criarProvedorEvidenciasDireto({ chave: 'somente-ficticia', modelo: 'claude-sonnet-5-5', maxTokens: 100, registrarConsumo: o => { registrados.push(o); } }, async () => erroAnthropic(401, 'authentication_error'));
    await expect(provedor({ sistema: 'Contrato fictício', perguntaNaoConfiavel: 'Oi', fontes: [] }, new AbortController().signal)).rejects.toThrow('IA_INDISPONIVEL');
    expect(registrados).toEqual([{ provedor: 'anthropic', modelo: 'claude-sonnet-5-5', resultado: 'recusada', consumo: { observado: false, statusHttp: 401, erroTipo: 'authentication_error' } }]);
  });
});

describe('classificação e texto do motivo', () => {
  it.each([
    [{ statusHttp: 401, erroTipo: 'authentication_error' }, 'chave_recusada'],
    [{ statusHttp: 403, erroTipo: 'permission_error' }, 'sem_permissao'],
    [{ statusHttp: 402, erroTipo: 'billing_error' }, 'sem_credito'],
    [{ statusHttp: 429, erroTipo: 'insufficient_quota', erroCodigo: 'insufficient_quota' }, 'sem_credito'],
    [{ statusHttp: 429, erroTipo: 'rate_limit_error', erroCodigo: 'enforced_spend_limit_reached' }, 'limite_gasto'],
    [{ statusHttp: 429, erroTipo: 'rate_limit_error' }, 'limite_taxa'],
    [{ statusHttp: 404, erroTipo: 'not_found_error' }, 'modelo_indisponivel'],
    [{ statusHttp: 400, erroTipo: 'invalid_request_error' }, 'pedido_recusado'],
    [{ statusHttp: 413 }, 'pedido_recusado'],
    [{ statusHttp: 529, erroTipo: 'overloaded_error' }, 'sobrecarga'],
    [{ statusHttp: 500, erroTipo: 'api_error' }, 'erro_provedor'],
    [{ statusHttp: 504, erroTipo: 'timeout_error' }, 'sem_resposta'],
    [{}, 'sem_resposta'],
    [{ statusHttp: 200 }, 'resposta_invalida'],
    [{ statusHttp: 200, paradaMotivo: 'end_turn' }, 'resposta_invalida'],
    [{ statusHttp: 200, paradaMotivo: 'refusal' }, 'recusa_seguranca'],
  ] as const)('%o → %s', (erro, motivo) => expect(motivoFalhaIA(erro)).toBe(motivo));
  it('todo motivo tem frase e ação, com o nome do provedor', () => {
    for (const m of MOTIVOS_FALHA_IA) {
      const t = textoFalhaIA(m, 'anthropic');
      expect(t.motivo.length).toBeGreaterThan(10);
      expect(t.acao).toMatch(/\.$/);
    }
    expect(textoFalhaIA('chave_recusada', 'anthropic').motivo).toBe('a Anthropic recusou a chave da API');
    expect(textoFalhaIA('sem_credito', 'openai').acao).toContain('console da OpenAI');
    expect(textoFalhaIA('recusa_seguranca', 'anthropic').motivo).toBe('a Anthropic se recusou a responder por segurança');
  });
});

describe('falhas seguidas viram aviso', () => {
  const agora = Date.parse('2026-12-05T12:00:00.000Z');
  const em = (min: number) => new Date(agora - min * 60000);
  const chamada = (resultado: ChamadaIARegistrada['resultado'], min: number, statusHttp?: number): ChamadaIARegistrada => ({ resultado, em: em(min), provedor: 'anthropic', ...(statusHttp ? { statusHttp, erroTipo: 'authentication_error' } : {}) });
  it('três falhas depois da última resposta: avisa desde a primeira, com o motivo da mais nova', () => {
    expect(falhaSeguidaIA([chamada('recusada', 1, 401), chamada('incerta', 30), chamada('recusada', 60, 401), chamada('concluida', 90), chamada('recusada', 120, 401)], agora)).toEqual({ motivo: 'chave_recusada', provedor: 'anthropic', falhas: 3, desde: em(60).toISOString(), ultimaEm: em(1).toISOString(), statusHttp: 401 });
  });
  it('menos de três, ou uma resposta no meio, não avisa', () => {
    expect(falhaSeguidaIA([chamada('recusada', 1, 401), chamada('recusada', 2, 401)], agora)).toBeNull();
    expect(falhaSeguidaIA([chamada('concluida', 1), chamada('recusada', 2, 401), chamada('recusada', 3, 401), chamada('recusada', 4, 401)], agora)).toBeNull();
    expect(falhaSeguidaIA([chamada('recusada', 1, 401), chamada('truncada', 2), chamada('recusada', 3, 401), chamada('recusada', 4, 401)], agora)).toBeNull();
    expect(falhaSeguidaIA([], agora)).toBeNull();
  });
  it('a última falha com mais de um dia não avisa', () => {
    const dia = JANELA_FALHA_IA_MS / 60000;
    expect(falhaSeguidaIA([chamada('recusada', dia + 1, 401), chamada('recusada', dia + 2, 401), chamada('recusada', dia + 3, 401)], agora)).toBeNull();
    expect(falhaSeguidaIA([chamada('recusada', dia - 1, 401), chamada('recusada', dia + 2, 401), chamada('recusada', dia + 3, 401)], agora)?.falhas).toBe(3);
  });
});

describe('leitura do aviso no painel', () => {
  const valido = { motivo: 'chave_recusada', provedor: 'anthropic', falhas: 44, desde: '2026-12-04T21:22:00.000Z', ultimaEm: '2026-12-05T12:46:00.000Z', statusHttp: 401 };
  it('aceita o aviso no formato', () => expect(falhaIAOperacao(valido)).toEqual(valido));
  it.each([undefined, null, 'texto', [], { ...valido, motivo: 'outro' }, { ...valido, falhas: 0 }, { ...valido, desde: 'ontem' }, { ...valido, provedor: 'x'.repeat(41) }])('fora do formato vira nulo: %o', v => expect(falhaIAOperacao(v)).toBeNull());
});
