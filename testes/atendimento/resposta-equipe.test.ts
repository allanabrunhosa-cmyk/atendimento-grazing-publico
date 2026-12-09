import { describe, expect, it } from 'vitest';
import { lerRespostaEquipe, mensagemEnsina, respostaDaEquipe, type MensagemEquipe } from '../../src/lib/atendimento/resposta-equipe';

// Todos os textos são fictícios, escritos para o teste.
const m = (conteudo: string, minuto = 0, autorNome: string | null = 'Ana Exemplo'): MensagemEquipe => ({ conteudo, autorNome, criadaEm: new Date(Date.UTC(2026, 11, 9, 12, minuto)).toISOString() });

describe('o que a equipe respondeu e pode ensinar', () => {
  it.each(['Seria importante deixar tudo na geladeira, menos o pão de queijo!', 'Não fazemos catering, os produtos vão montados.'])('ensina: %s', texto => {
    expect(mensagemEnsina(texto)).toBe(true);
  });
  it.each(['Sem problemas!', 'Perfeito 😊', 'Obrigada!', 'Boa tarde!', '→ Grazing para 10: https://exemplo.invalid/produto', 'Para quantas pessoas seria?', 'Ok, combinado', ''])('não ensina: %s', texto => {
    expect(mensagemEnsina(texto)).toBe(false);
  });
  it('junta até 3 mensagens úteis, na ordem, e guarda quem respondeu e quando', () => {
    const r = respostaDaEquipe([m('Boa tarde!', 1), m('Entregamos até as 16h no dia 24/12.', 2), m('Veja: https://exemplo.invalid', 3), m('A retirada vai até as 15h.', 4), m('Pode fazer pelo site com antecedência.', 5), m('Os pedidos fecham dia 22/12 à noite.', 6)]);
    expect(r).toEqual({ texto: 'Entregamos até as 16h no dia 24/12.\nA retirada vai até as 15h.\nPode fazer pelo site com antecedência.', autorNome: 'Ana Exemplo', em: m('', 2).criadaEm });
  });
  it('sem mensagem que ensine, não há proposta', () => {
    expect(respostaDaEquipe([m('Sem problemas!'), m('Qual o endereço?')])).toBeNull();
    expect(respostaDaEquipe([])).toBeNull();
  });
  it('confere o que veio do servidor', () => {
    expect(lerRespostaEquipe({ texto: 'Entregamos até as 16h.', autorNome: null, em: '2026-12-09T12:00:00.000Z' })).toEqual({ texto: 'Entregamos até as 16h.', autorNome: null, em: '2026-12-09T12:00:00.000Z' });
    for (const v of [null, 'texto', { texto: '', autorNome: null, em: '2026-12-09T12:00:00.000Z' }, { texto: 'x'.repeat(1501), autorNome: null, em: '2026-12-09T12:00:00.000Z' }, { texto: 'ok', autorNome: 3, em: '2026-12-09T12:00:00.000Z' }, { texto: 'ok', autorNome: null, em: 'ontem' }]) expect(lerRespostaEquipe(v)).toBeUndefined();
  });
});
