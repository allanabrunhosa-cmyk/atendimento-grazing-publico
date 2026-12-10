import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { conversarIA, INICIO_PARTE_DA_MENSAGEM, sistemaConversa, type PortasConversa } from '../../src/lib/atendimento/ia-conversa';
import { criarModeloConversaDireto } from '../../src/lib/atendimento/ia-orquestrador-direto';
import type { FonteIA } from '../../src/lib/atendimento/ia-orquestrador';
import type { RespostaIADireta } from '../../src/lib/atendimento/ia-provedor-tipos';

const fonte = (id: string, conteudo: string, extra: Partial<FonteIA> = {}): FonteIA => ({ id, versao: 1, empresaId: 'grazing', tema: 'procedimento', origem: 'ferramenta', estado: 'aprovado', inicio: 0, fim: Date.now() + 60000, conteudo, ...extra });
const site = [fonte('site_catalogo', 'Cesta de café da manhã para 2 · R$ 229,00 · https://loja.fixture.example/produto/cesta-2/'), fonte('site_checkout', 'Entrega: primeira janela 08:00–10:00.')];
const perfil = { promptCentral: 'Converse como gente.', regras: 'Nunca ofereça desconto.', cidades: ['São Paulo'] };
const fala = (conteudo: string): RespostaIADireta => ({ conteudo, chamadas: [], truncada: false, modelo: 'claude-sonnet-5-5', provedor: 'anthropic', consumo: { observado: false } });
const conferir: PortasConversa['conferir'] = () => null;
afterEach(() => vi.unstubAllEnvs());

describe('parte fixa do sistema em cache', () => {
  it('a parte fixa não muda entre mensagens; hora, conhecimento do assunto e resposta da equipe vêm depois', () => {
    const a = sistemaConversa({ ...perfil, agora: 'quinta-feira, 10 de dezembro de 2026 15:00' }, [...site, fonte('k1', 'Retirada na Vila Olímpia.', { origem: 'conhecimento' })]);
    const b = sistemaConversa({ ...perfil, agora: 'quinta-feira, 10 de dezembro de 2026 15:07' }, [...site, fonte('k2', 'Cartão de mensagem é gratuito.', { origem: 'conhecimento' }), fonte('e1', 'A equipe confirmou o horário.', { origem: 'apoio' })]);
    const corteA = a.indexOf(INICIO_PARTE_DA_MENSAGEM), corteB = b.indexOf(INICIO_PARTE_DA_MENSAGEM);
    expect(corteA).toBeGreaterThan(0);
    expect(a.slice(0, corteA)).toBe(b.slice(0, corteB));
    const fixa = a.slice(0, corteA);
    for (const trecho of ['Cesta de café da manhã para 2', 'primeira janela 08:00', 'Converse como gente.', 'Nunca ofereça desconto.', 'Cidades atendidas: São Paulo.']) expect(fixa).toContain(trecho);
    expect(fixa).not.toContain('15:00');
    expect(a.slice(corteA)).toContain('Agora são quinta-feira, 10 de dezembro de 2026 15:00');
    expect(a.slice(corteA)).toContain('Retirada na Vila Olímpia.');
    expect(b.slice(corteB)).toContain('A equipe confirmou o horário.');
  });

  it('a conversa avisa onde a parte fixa termina em todas as chamadas, inclusive depois de uma consulta', async () => {
    const sistema = sistemaConversa({ ...perfil, agora: 'quinta-feira' }, site);
    const pedidos: Parameters<PortasConversa['modelo']>[0][] = [];
    const respostas: RespostaIADireta[] = [{ ...fala(''), chamadas: [{ id: 'c1', type: 'function', function: { name: 'buscar_produtos', arguments: '{"consulta":"cesta"}' } }] }, fala('Temos a cesta para 2.')];
    const modelo = vi.fn(async (p: Parameters<PortasConversa['modelo']>[0]) => { pedidos.push(p); return respostas.shift()!; });
    await conversarIA({ sistema, historico: [], pergunta: 'tem cesta?', base: site, permitidas: ['buscar_produtos'], maxPassos: 6 }, { modelo, consultar: async () => [], conferir });
    expect(pedidos).toHaveLength(2);
    for (const p of pedidos) {
      expect(p.sistemaCacheAte).toBe(sistema.indexOf(INICIO_PARTE_DA_MENSAGEM));
      expect(p.sistema.slice(0, p.sistemaCacheAte)).toBe(sistema.slice(0, p.sistemaCacheAte));
    }
  });

  it('sem a marca, nada vai para cache', async () => {
    const pedidos: Parameters<PortasConversa['modelo']>[0][] = [];
    await conversarIA({ sistema: 'sistema', historico: [], pergunta: 'oi', base: [], permitidas: [], maxPassos: 2 }, { modelo: async p => { pedidos.push(p); return fala('Oi!'); }, consultar: async () => [], conferir });
    expect(pedidos[0].sistemaCacheAte).toBeUndefined();
  });

  it('a Anthropic recebe a parte fixa num bloco com cache e o resto num bloco comum', async () => {
    vi.stubEnv('ATENDIMENTO_IA_HABILITADA', 'true');
    const sistema = sistemaConversa({ ...perfil, agora: 'quinta-feira' }, site), corte = sistema.indexOf(INICIO_PARTE_DA_MENSAGEM);
    const corpos: Record<string, unknown>[] = [];
    const transporte = vi.fn(async (_url: string | URL | Request, opcoes?: RequestInit) => { corpos.push(JSON.parse(String(opcoes?.body))); return Response.json({ content: [{ type: 'text', text: 'Oi!' }], stop_reason: 'end_turn', usage: { input_tokens: 40, output_tokens: 3, cache_creation_input_tokens: 0, cache_read_input_tokens: 2000 } }); });
    const consumo: unknown[] = [];
    const modelo = criarModeloConversaDireto({ chave: 'somente-ficticia', modelo: 'claude-sonnet-5-5', maxTokens: 512, registrarConsumo: o => { consumo.push(o.consumo); } }, transporte as unknown as typeof fetch);
    await modelo({ sistema, mensagens: [{ role: 'user', content: 'oi' }], ferramentas: [], sistemaCacheAte: corte }, new AbortController().signal);
    expect(corpos[0].system).toEqual([{ type: 'text', text: sistema.slice(0, corte), cache_control: { type: 'ephemeral' } }, { type: 'text', text: sistema.slice(corte) }]);
    expect(consumo[0]).toMatchObject({ tokensCacheLeitura: 2000 });
    // Sem o corte, o sistema segue como texto único, como antes.
    await modelo({ sistema, mensagens: [{ role: 'user', content: 'oi' }], ferramentas: [] }, new AbortController().signal);
    expect(corpos[1].system).toBe(sistema);
  });

  it('corte fora do texto é recusado antes de chamar o provedor', async () => {
    vi.stubEnv('ATENDIMENTO_IA_HABILITADA', 'true');
    const transporte = vi.fn();
    const modelo = criarModeloConversaDireto({ chave: 'somente-ficticia', modelo: 'claude-sonnet-5-5', maxTokens: 512 }, transporte as unknown as typeof fetch);
    for (const sistemaCacheAte of [0, 7, 3.5]) await expect(modelo({ sistema: 'sistema', mensagens: [{ role: 'user', content: 'oi' }], ferramentas: [], sistemaCacheAte }, new AbortController().signal)).rejects.toThrow();
    expect(transporte).not.toHaveBeenCalled();
  });
});
