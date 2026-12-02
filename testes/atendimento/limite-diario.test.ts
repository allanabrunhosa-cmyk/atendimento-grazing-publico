import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { problemaLimiteDiario } from '../../apps/atendimento-chat-consulta/AgenteDonatella';

describe('limite diário de gasto no painel', () => {
  const p = { reservaPorChamadaCentavos: 50, tetoCentavos: 1000 };
  it('aceita dólares inteiros entre o mínimo de uma resposta e o teto do servidor', () => {
    for (const centavos of [100, 500, 1000]) expect(problemaLimiteDiario(centavos, p), String(centavos)).toBe('');
  });
  it('recusa acima do teto, abaixo do mínimo, centavos quebrados e campo vazio', () => {
    expect(problemaLimiteDiario(1100, p)).toContain('teto autorizado neste servidor');
    expect(problemaLimiteDiario(0, p)).toContain('O mínimo é');
    expect(problemaLimiteDiario(1050, p)).toBe('Use um valor inteiro em dólares.');
    expect(problemaLimiteDiario(Number.NaN, p)).toBe('Use um valor inteiro em dólares.');
  });
  it('o mínimo acompanha a reserva por resposta', () => {
    expect(problemaLimiteDiario(100, { reservaPorChamadaCentavos: 150, tetoCentavos: 1000 })).toContain('O mínimo é');
    expect(problemaLimiteDiario(200, { reservaPorChamadaCentavos: 150, tetoCentavos: 1000 })).toBe('');
  });
});
