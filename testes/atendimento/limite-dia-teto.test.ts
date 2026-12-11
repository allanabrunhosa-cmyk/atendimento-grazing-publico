import type { Pool, PoolClient } from 'pg';
import { describe, expect, it, vi } from 'vitest';
import type { ConfiguracaoPrivadaAgente } from '../../src/lib/atendimento/operacao-agente';
import type { RepositorioOperacaoPg } from '../../src/lib/atendimento/operacao-repositorio-pg';
import { limiteDiaEfetivoCentavos, RepositorioAgentePg, type ConfiguracaoAgente } from '../../src/lib/atendimento/repositorio-agente-pg';
vi.mock('server-only', () => ({}));
import { ServicoAgenteOperacional } from '../../src/lib/atendimento/operacao-agente';
import { pendenciasPainel } from '../../src/lib/atendimento/operacao-agente-painel';

/** O teto do servidor baixou depois de o painel salvar um limite maior (US$ 30 no painel,
 * US$ 10 no servidor). A Donatella segue respondendo, com o limite do teto. */
const modelo = 'claude-ficticio';
const configuracao: ConfiguracaoAgente = { modo: 'automatico', provedor: 'anthropic', moedaOrcamento: 'USD', modelo, maxTokens: 512, equipeApoio: 'apoio', limites: { maxChamadas: 3, custoPorChamadaCentavos: 50, maxCustoCentavos: 150, maxDuracaoMs: 45000, timeoutChamadaMs: 15000 }, custoCentavosDia: 3000, autoridadeAutomatica: true, grupoExterno: 'indisponivel' };
const privada = (teto: number): ConfiguracaoPrivadaAgente => ({ empresaId: 'grazing', anthropic: { chave: 'chave-ficticia', modelo, maxTokens: 512 }, custoVozCentavos: 0, orcamentoMaximoCentavosDia: teto, autoridadeAutomatica: true, inferenciaHabilitada: true, painelHabilitado: true, consumoOperacaoAutorizado: true, creditoApiConfirmado: true, capacidadesProvedores: [{ id: 'anthropic', disponivel: true, modelos: [{ id: modelo, nome: modelo, disponivel: true, testado: true }] }] });
const autorizada = (teto: number, c: ConfiguracaoAgente = configuracao) => {
  const agente = new ServicoAgenteOperacional({ operacao: { pool: {} } as unknown as RepositorioOperacaoPg, configuracao: privada(teto), carregarMidia: async () => null });
  return (agente as unknown as { configuracaoAutorizada(c: ConfiguracaoAgente): boolean }).configuracaoAutorizada(c);
};

describe('limite do dia acima do teto do servidor', () => {
  it('vale o menor dos dois, nunca abaixo de zero', () => {
    expect(limiteDiaEfetivoCentavos(3000, 1000)).toBe(1000);
    expect(limiteDiaEfetivoCentavos(500, 1000)).toBe(500);
    expect(limiteDiaEfetivoCentavos(3000, 0)).toBe(0);
  });

  it('painel em US$ 30 com teto de US$ 10 não bloqueia a Donatella', () => {
    expect(autorizada(1000)).toBe(true);
    expect(pendenciasPainel(configuracao, privada(1000), autorizada(1000))).toEqual([]);
  });

  it('bloqueia quando nem uma chamada cabe no teto', () => {
    expect(autorizada(49)).toBe(false);
    expect(autorizada(0)).toBe(false);
    expect(pendenciasPainel(configuracao, privada(49), autorizada(49))).toContain('Modelo, credencial ou reserva de consumo incompatível com o limite autorizado.');
  });

  it('salvar acima do teto continua recusado', async () => {
    const agente = new ServicoAgenteOperacional({ operacao: { pool: {} } as unknown as RepositorioOperacaoPg, configuracao: privada(1000), carregarMidia: async () => null });
    const identidade = { id: 'pessoa-ficticia', nome: 'Pessoa Fictícia', perfilId: 'fixture', sessaoVersao: 1, permissoes: [] };
    await expect(agente.configurar(identidade, { conteudo: configuracao, versao: 1, idempotencia: 'fixture' })).rejects.toThrow('AGENTE_CONFIGURACAO_NAO_AUTORIZADA');
  });
});

describe('reserva do gasto do dia', () => {
  const tarefaId = '00000000-0000-4000-a000-000000000001', lease = '00000000-0000-4000-a000-000000000002';
  function repositorio(teto?: number) {
    const consultas: { sql: string; params?: unknown[] }[] = [];
    const cliente = { release: vi.fn(), query: vi.fn(async (sql: string, params?: unknown[]) => {
      consultas.push({ sql, params });
      if (sql.includes('current_database()')) return { rows: [{ nome: 'donatella_ensaio_operacao' }] };
      if (sql.includes("WHERE a.chave='agente' FOR SHARE OF a")) return { rows: [{ conteudo: configuracao, versao: '4', tom: null }] };
      if (sql.startsWith('SELECT * FROM atendimento_operacao.agente_tarefa')) return { rows: [{ tarefa: { conversaId: 'conversa', versao: 2 }, lease, lease_ate: new Date(Date.now() + 60000), decisao: null, chamadas: 0, custo_reservado_centavos: '0', configuracao_versao: '4' }] };
      if (sql.startsWith('SELECT estado,versao FROM atendimento_operacao.conversa')) return { rows: [{ estado: 'ia', versao: '2' }] };
      if (sql.startsWith('UPDATE atendimento_operacao.agente_orcamento')) return { rows: [{ reservado_centavos: '50' }], rowCount: 1 };
      return { rows: [], rowCount: 1 };
    }) } as unknown as PoolClient;
    const repo = teto === undefined ? new RepositorioAgentePg({ connect: async () => cliente } as unknown as Pool, 'grazing') : new RepositorioAgentePg({ connect: async () => cliente } as unknown as Pool, 'grazing', teto);
    return { repo, reserva: () => consultas.find(c => c.sql.startsWith('UPDATE atendimento_operacao.agente_orcamento'))?.params };
  }

  it('reserva até o teto do servidor, não até o limite do painel', async () => {
    const r = repositorio(1000);
    expect(await r.repo.reservarChamada(tarefaId, lease, configuracao.limites, Date.now())).toBe(true);
    expect(r.reserva()?.[3]).toBe(1000);
  });

  it('sem teto informado, vale o limite do painel', async () => {
    const r = repositorio();
    expect(await r.repo.reservarChamada(tarefaId, lease, configuracao.limites, Date.now())).toBe(true);
    expect(r.reserva()?.[3]).toBe(3000);
  });

  it('teto abaixo de uma chamada não reserva nada', async () => {
    const r = repositorio(49);
    expect(await r.repo.reservarChamada(tarefaId, lease, configuracao.limites, Date.now())).toBe(false);
    expect(r.reserva()).toBeUndefined();
  });

  it('recusa teto inválido', () => {
    expect(() => new RepositorioAgentePg({} as Pool, 'grazing', -1)).toThrow('AGENTE_ORCAMENTO_INVALIDO');
    expect(() => new RepositorioAgentePg({} as Pool, 'grazing', Number.NaN)).toThrow('AGENTE_ORCAMENTO_INVALIDO');
  });
});
