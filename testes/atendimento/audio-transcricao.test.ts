import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { criarVozDireta } from '../../src/lib/atendimento/operacao-ferramentas';
import { credencialVozOperacao, CUSTO_TRANSCRICAO_CENTAVOS } from '../../src/lib/atendimento/operacao-voz-config';
import { transcricaoMensagemDTO } from '../../src/lib/atendimento/operacao-historico';
import { MAX_DURACAO_VOZ_SEGUNDOS, TEMPO_TRANSCRICAO_VOZ_MS } from '../../src/lib/atendimento/voz-duracao';
import { oggFicticio, wavFicticio } from './voz-fixtures';

describe('transcrição de áudio do cliente, com dados fictícios', () => {
  it('no modo painel, só liga com voz.transcricaoHabilitada=true', () => {
    const voz = { apiKey: 'chave-ficticia', voiceId: 'vozFicticia', model: 'eleven_turbo_v2_5' };
    expect(credencialVozOperacao(voz, true)).toBeUndefined();
    expect(credencialVozOperacao({ ...voz, transcricaoHabilitada: 'true' }, true)).toBeUndefined();
    expect(credencialVozOperacao({ ...voz, transcricaoHabilitada: true }, true)).toEqual({ chave: 'chave-ficticia', vozId: 'vozFicticia', modelo: 'eleven_turbo_v2_5' });
    // Fora do modo painel, segue a credencial salva, como antes.
    expect(credencialVozOperacao(voz, false)).toEqual({ chave: 'chave-ficticia', vozId: 'vozFicticia', modelo: 'eleven_turbo_v2_5' });
  });
  it('sem chave da ElevenLabs, não há transcrição', () => {
    for (const voz of [undefined, null, {}, { apiKey: '' }, { apiKey: 123 }]) expect(credencialVozOperacao(voz as never, false)).toBeUndefined();
    expect(credencialVozOperacao({ apiKey: '', transcricaoHabilitada: true }, true)).toBeUndefined();
    expect(credencialVozOperacao({ apiKey: 'chave-ficticia', voiceId: null, model: '', transcricaoHabilitada: true }, true)).toEqual({ chave: 'chave-ficticia', vozId: undefined, modelo: undefined });
  });
  it('reserva 2 centavos por áudio: cobre 3 minutos mesmo a US$ 0,40 por hora', () => {
    expect(CUSTO_TRANSCRICAO_CENTAVOS).toBe(2);
    expect(Math.ceil(0.40 * 100 * MAX_DURACAO_VOZ_SEGUNDOS / 3600)).toBeLessThanOrEqual(CUSTO_TRANSCRICAO_CENTAVOS);
  });
  it('aceita áudio de até 3 minutos e recusa o que passa disso antes de chamar a ElevenLabs', async () => {
    expect(MAX_DURACAO_VOZ_SEGUNDOS).toBe(180);
    const f = vi.fn<typeof fetch>(async () => Response.json({ text: 'Quero uma tábua para sábado.' }));
    const voz = criarVozDireta({ chave: 'fixture' }, f);
    // 9.000 quadros Opus de 20 ms: 180 s, o áudio de voz do WhatsApp.
    expect((await voz.transcrever(oggFicticio(9000), 'audio/ogg', new AbortController().signal)).texto).toBe('Quero uma tábua para sábado.');
    expect((await voz.transcrever(wavFicticio(180, 1, 8000), 'audio/wav', new AbortController().signal)).consumo.duracaoEntradaMs).toBe(180000);
    expect(f).toHaveBeenCalledTimes(2);
    await expect(voz.transcrever(oggFicticio(9001), 'audio/ogg', new AbortController().signal)).rejects.toThrow('VOZ_DURACAO_EXCEDIDA');
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('a transcrição espera até 30 s pela ElevenLabs', async () => {
    expect(TEMPO_TRANSCRICAO_VOZ_MS).toBe(30000);
    const espera = vi.spyOn(AbortSignal, 'timeout');
    await criarVozDireta({ chave: 'fixture' }, async () => Response.json({ text: 'Oi' })).transcrever(oggFicticio(), 'audio/ogg', new AbortController().signal);
    expect(espera).toHaveBeenCalledWith(30000); espera.mockRestore();
  });
  it('o chat mostra a transcrição só de áudio do cliente', () => {
    const audio = { autor: 'cliente', tipo: 'audio', metadados: { mediaId: '12345', transcricao: 'Vocês entregam domingo?' } };
    expect(transcricaoMensagemDTO(audio)).toEqual({ transcricao: 'Vocês entregam domingo?' });
    expect(transcricaoMensagemDTO({ ...audio, autor: 'humano' })).toEqual({});
    expect(transcricaoMensagemDTO({ ...audio, tipo: 'text' })).toEqual({});
    for (const metadados of [null, [], {}, { transcricao: '  ' }, { transcricao: 7 }]) expect(transcricaoMensagemDTO({ ...audio, metadados })).toEqual({});
    expect(transcricaoMensagemDTO({ ...audio, metadados: { transcricao: 'x'.repeat(5000) } }).transcricao).toHaveLength(4000);
  });
});

describe('limite de custo da tarefa com áudio transcrito', () => {
  it('a reserva do áudio não tira chamada do modelo', async () => {
    const { limitesTarefaAgente } = await import('../../src/lib/atendimento/operacao-agente');
    const lim = { maxChamadas: 3, custoPorChamadaCentavos: 50, maxCustoCentavos: 150, maxDuracaoMs: 30000, timeoutChamadaMs: 15000 };
    // Caminho de uma chamada: 2 do áudio + 3 chamadas de 50 = 152.
    expect(limitesTarefaAgente(lim, false, CUSTO_TRANSCRICAO_CENTAVOS)).toEqual({ ...lim, maxCustoCentavos: 152 });
    expect(limitesTarefaAgente(lim, false)).toEqual(lim);
    // Conversa: 6 chamadas de 50 + 2 do áudio = 302.
    expect(limitesTarefaAgente(lim, true, CUSTO_TRANSCRICAO_CENTAVOS)).toEqual({ maxChamadas: 6, custoPorChamadaCentavos: 50, maxCustoCentavos: 302, maxDuracaoMs: 90000, timeoutChamadaMs: 25000 });
  });
});
