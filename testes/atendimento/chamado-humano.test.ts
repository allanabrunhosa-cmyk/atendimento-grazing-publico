import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { equipeDoChamado, etapaDevidaChamado, lerConfiguracaoChamados, linhaVariavelChamado, resumoChamado, rotuloMotivoChamado, validarConfiguracaoChamados, variaveisAvisoChamado, ESCALADA_CHAMADO_MS, LIMITE_AVISOS_CHAMADO_MS, REAVISO_CHAMADO_MS } from '../../src/lib/atendimento/operacao-chamado-humano';
import { digitosTelefoneChamado, exibirTelefoneChamado, problemasPassagemHumano, telefoneChamadoValido } from '../../apps/atendimento-chat-consulta/PassagemHumano';
import { esperaChamado } from '../../apps/atendimento-chat-consulta/ChamadosDonatella';

const min = 60000;
const corpo = (texto: string, exemplo?: string[]) => [{ type: 'BODY', text: texto, ...(exemplo ? { example: { body_text: [exemplo] } } : {}) }];
const tresVariaveis = corpo('Novo chamado da Donatella para a equipe {{1}}.\n\nCliente: {{2}}\nMotivo: {{3}}\n\nAbra o painel para assumir.', ['Comercial', 'Ana', 'Pedido corporativo']);

describe('para qual equipe vai o chamado', () => {
  it('venda, orçamento e dificuldade no site vão para o Comercial, mesmo com pedido em andamento', () => {
    for (const motivo of ['PEDIDO_CORPORATIVO', 'ORCAMENTO', 'DIFICULDADE_NO_SITE']) expect(equipeDoChamado({ motivo, tema: 'pedido', pedidoEmAndamento: true })).toBe('comercial');
  });
  it('pedido, alergia, reclamação ou cliente com pedido em andamento vão para o Suporte', () => {
    for (const tema of ['pedido', 'alergia', 'excecao'] as const) expect(equipeDoChamado({ motivo: 'SEM_FONTE_VIGENTE', tema, pedidoEmAndamento: false })).toBe('suporte');
    expect(equipeDoChamado({ motivo: 'HUMANO_SOLICITADO', tema: 'procedimento', pedidoEmAndamento: true })).toBe('suporte');
  });
  it('dúvida sem resposta, sem pedido em andamento, vai para o Comercial', () => {
    expect(equipeDoChamado({ motivo: 'SEM_FONTE_VIGENTE', tema: 'produto', pedidoEmAndamento: false })).toBe('comercial');
    expect(equipeDoChamado({ motivo: 'PROVEDOR_SOLICITOU_APOIO', tema: 'procedimento', pedidoEmAndamento: false })).toBe('comercial');
  });
});

describe('quando sai cada aviso', () => {
  it('aviso na hora, novo aviso aos 15 min e gestor aos 30', () => {
    expect(etapaDevidaChamado({ idadeMs: 0, etapas: [] })).toBe('aviso');
    expect(etapaDevidaChamado({ idadeMs: 14 * min, etapas: ['aviso'] })).toBeNull();
    expect(etapaDevidaChamado({ idadeMs: REAVISO_CHAMADO_MS, etapas: ['aviso'] })).toBe('reaviso');
    expect(etapaDevidaChamado({ idadeMs: 29 * min, etapas: ['aviso', 'reaviso'] })).toBeNull();
    expect(etapaDevidaChamado({ idadeMs: ESCALADA_CHAMADO_MS, etapas: ['aviso', 'reaviso'] })).toBe('escalada');
    expect(etapaDevidaChamado({ idadeMs: 2 * ESCALADA_CHAMADO_MS, etapas: ['aviso', 'reaviso', 'escalada'] })).toBeNull();
  });
  it('serviço parado não gera rajada: a equipe recebe um aviso e o gestor vem em seguida, sem repetir', () => {
    expect(etapaDevidaChamado({ idadeMs: 40 * min, etapas: [] })).toBe('reaviso');
    expect(etapaDevidaChamado({ idadeMs: 40 * min, etapas: ['reaviso'] })).toBe('escalada');
    expect(etapaDevidaChamado({ idadeMs: 40 * min, etapas: ['aviso', 'escalada'] })).toBeNull();
  });
  it('chamado muito antigo ou com relógio no futuro não recebe aviso', () => {
    expect(etapaDevidaChamado({ idadeMs: LIMITE_AVISOS_CHAMADO_MS, etapas: [] })).toBeNull();
    expect(etapaDevidaChamado({ idadeMs: -1, etapas: [] })).toBeNull();
  });
});

describe('texto do aviso', () => {
  it('template com 3 variáveis recebe equipe, cliente e motivo em uma linha cada', () => {
    const v = variaveisAvisoChamado(tresVariaveis, { etapa: 'aviso', equipe: 'comercial', cliente: 'Ana\nSouza', resumo: 'Pedido corporativo: “40 pessoas\n\tdia 12”' });
    expect(v).toEqual(['Comercial', 'Ana Souza', 'Pedido corporativo: “40 pessoas dia 12”']);
    expect(v!.some(s => /[\n\t]| {5}/.test(s))).toBe(false);
    expect(variaveisAvisoChamado(tresVariaveis, { etapa: 'escalada', equipe: 'suporte', cliente: '', resumo: 'x' })![0]).toBe('Suporte (30 min sem ninguém assumir)');
    expect(variaveisAvisoChamado(tresVariaveis, { etapa: 'reaviso', equipe: 'suporte', cliente: '', resumo: 'x' })![1]).toBe('Cliente sem nome');
  });
  it('template sem variáveis serve; com outra quantidade, não', () => {
    expect(variaveisAvisoChamado(corpo('Há um novo chamado da Donatella no painel.'), { etapa: 'aviso', equipe: 'comercial', cliente: 'Ana', resumo: 'x' })).toEqual([]);
    expect(variaveisAvisoChamado(corpo('Olá {{1}}, {{2}}.', ['a', 'b']), { etapa: 'aviso', equipe: 'comercial', cliente: 'Ana', resumo: 'x' })).toBeNull();
  });
  it('resumo diz o motivo em português e corta textos longos', () => {
    expect(rotuloMotivoChamado('PEDIDO_CORPORATIVO')).toBe('Pedido corporativo');
    expect(rotuloMotivoChamado('FERRAMENTA_OU_LIMITE_INDISPONIVEL')).toBe('Ferramenta fora do ar');
    expect(rotuloMotivoChamado('SEM_FONTE_VIGENTE')).toBe('Dúvida sem resposta');
    expect(resumoChamado('ORCAMENTO', '  ')).toBe('Orçamento');
    const longo = resumoChamado('SEM_FONTE_VIGENTE', 'a'.repeat(1000));
    expect(longo.length).toBeLessThanOrEqual(300);
    expect(linhaVariavelChamado('abc', 2)).toBe('a…');
  });
});

describe('configuração dos plantões', () => {
  const valida = { habilitado: true, modeloNome: 'chamado_donatella', telefones: { comercial: '5511900000001', suporte: '5511900000002', gestor: '' } };
  it('aceita a configuração completa, com gestor opcional', () => {
    expect(() => validarConfiguracaoChamados(valida)).not.toThrow();
    expect(() => validarConfiguracaoChamados({ ...valida, habilitado: false, modeloNome: '', telefones: { comercial: '', suporte: '', gestor: '' } })).not.toThrow();
  });
  it('ligar exige template e os dois plantões; telefone e campos estranhos são recusados', () => {
    expect(() => validarConfiguracaoChamados({ ...valida, modeloNome: '' })).toThrow('OPERACAO_CHAMADOS_INCOMPLETO_INVALIDO');
    expect(() => validarConfiguracaoChamados({ ...valida, telefones: { ...valida.telefones, suporte: '' } })).toThrow('OPERACAO_CHAMADOS_INCOMPLETO_INVALIDO');
    expect(() => validarConfiguracaoChamados({ ...valida, telefones: { ...valida.telefones, gestor: '+55 11 9' } })).toThrow('OPERACAO_CHAMADOS_INVALIDO');
    expect(() => validarConfiguracaoChamados({ ...valida, telefones: { ...valida.telefones, gestor: '551190000000' } })).toThrow('OPERACAO_CHAMADOS_INVALIDO');
    expect(() => validarConfiguracaoChamados({ ...valida, telefones: { ...valida.telefones, gestor: '551133334444' } })).not.toThrow();
    expect(() => validarConfiguracaoChamados({ ...valida, extra: 1 })).toThrow('OPERACAO_CHAMADOS_INVALIDO');
    expect(() => validarConfiguracaoChamados({ ...valida, modeloNome: 'Template Com Espaço' })).toThrow('OPERACAO_CHAMADOS_INVALIDO');
  });
  it('leitura tolera configuração ausente ou corrompida', () => {
    expect(lerConfiguracaoChamados(undefined)).toEqual({ habilitado: false, modeloNome: '', telefones: { comercial: '', suporte: '', gestor: '' } });
    expect(lerConfiguracaoChamados({ habilitado: 'sim', telefones: { comercial: 'abc', suporte: '5511900000002' } }).telefones).toEqual({ comercial: '', suporte: '5511900000002', gestor: '' });
  });
});

describe('telefones no painel', () => {
  it('guarda só dígitos com DDI; número brasileiro sem DDI ganha 55', () => {
    expect(digitosTelefoneChamado('(11) 90000-0001')).toBe('5511900000001');
    expect(digitosTelefoneChamado('+55 (11) 90000-0001')).toBe('5511900000001');
    expect(digitosTelefoneChamado('+1 415 555 0100')).toBe('14155550100');
    expect(exibirTelefoneChamado('5511900000001')).toBe('+55 (11) 90000-0001');
  });
  it('celular com 9 precisa de 9 dígitos; fixo começa de 2 a 5', () => {
    expect(telefoneChamadoValido('(11) 90000-0001')).toBe(true);
    expect(telefoneChamadoValido('(11) 3333-4444')).toBe(true);
    expect(telefoneChamadoValido('(11) 90000-000')).toBe(false);
    expect(telefoneChamadoValido('(11) 7000-0000')).toBe(false);
    expect(telefoneChamadoValido('+1 415 555 0100')).toBe(true);
  });
  it('mostra o que falta antes de salvar', () => {
    const r = { habilitado: true, modeloNome: '', comercial: '(11) 90000-0001', suporte: '(11) 90000-000', gestor: '' };
    const p = problemasPassagemHumano(r);
    expect(p.some(s => s.startsWith('Celular do plantão Suporte: número incompleto'))).toBe(true);
    expect(p).toContain('Escolha o template do aviso para ligar.');
    expect(problemasPassagemHumano({ ...r, habilitado: false, suporte: '' })).toEqual([]);
  });
  it('tempo de espera do chamado', () => {
    const t = Date.parse('2026-11-30T12:00:00Z');
    expect(esperaChamado('2026-11-30T12:00:00Z', t + 20000)).toBe('agora');
    expect(esperaChamado('2026-11-30T12:00:00Z', t + 18 * min)).toBe('há 18 min');
    expect(esperaChamado('2026-11-30T12:00:00Z', t + 75 * min)).toBe('há 1 h 15 min');
  });
});
