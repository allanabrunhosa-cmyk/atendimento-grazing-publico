import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { orquestrarIA, type ContextoIA, type DecisaoIA, type FonteIA, type PortasIA, type TarefaIA } from '../../src/lib/atendimento/ia-orquestrador';
import { CIDADES_ENTREGA_PADRAO, linhaCidades } from '../../src/lib/atendimento/regras-grazing';
import { vetoQuebrado, type ContextoVetos } from '../../src/lib/atendimento/vetos-grazing';
import { validarRegrasGrazingAgente } from '../../src/lib/atendimento/repositorio-agente-pg';
import { CODIGO_VETO, ROTULOS_VETO } from '../../src/lib/atendimento/vetos-rotulos';
import { rotuloFaltouDuvida } from '../../src/lib/atendimento/operacao-duvida-consultor';
import { rotuloMotivoChamado } from '../../src/lib/atendimento/operacao-chamado-humano';
import { rotuloMotivo } from '../../apps/atendimento-chat-consulta/area-donatella-dados';

const base = { id: 'fonte_ficticia', versao: 1, empresaId: 'empresa_ficticia', tema: 'procedimento', origem: 'conhecimento', estado: 'aprovado', inicio: 1, fim: 1000000 } as const;
const fonte = (conteudo: string, extra: Partial<FonteIA> = {}): FonteIA => ({ ...base, conteudo, ...extra });
const contexto = (c: Partial<ContextoVetos> = {}): ContextoVetos => ({ fontes: [fonte('A Grazing monta tábuas de frios.')], cliente: ['Oi'], cidades: CIDADES_ENTREGA_PADRAO, ...c });
const veto = (texto: string, c: Partial<ContextoVetos> = {}) => vetoQuebrado(texto, contexto(c))?.veto ?? null;

describe('travas dos vetos', () => {
  it('palavra que só sai se a fonte usada falar do assunto', () => {
    expect(veto('Fazemos a troca sem problema.')).toBe(1);
    expect(veto('A troca é feita pelo suporte.', { fontes: [fonte('Troca só com o suporte, em até 24 horas.')] })).toBeNull();
    expect(veto('Posso te dar uma cortesia.')).toBe(1);
    expect(veto('Use o cupom do site.')).toBe(3);
    expect(veto('Use o cupom do site.', { fontes: [fonte('Primeira compra: cupom PRIMEIRA no site.')] })).toBeNull();
    expect(veto('Aceitamos sinal para reservar.')).toBe(5);
    expect(veto('Não aceitamos sinal.', { fontes: [fonte('Não aceitamos sinal: o pedido é pago por inteiro no site.')] })).toBeNull();
    expect(veto('Você pode pagar na entrega.')).toBe(5);
    expect(veto('Chega às onze em ponto.')).toBe(7);
    expect(veto('Siga @doces_da_maria para ver.')).toBe(10);
    expect(veto('Me manda seu CPF?')).toBe(12);
    expect(veto('Para o orçamento, me manda o CPF e o e-mail.', { fontes: [fonte('Para orçamento, pedimos nome, CPF e e-mail.')] })).toBeNull();
    expect(veto('Me passa o número do cartão.')).toBe(12);
    expect(veto('Qual a senha?')).toBe(12);
    expect(veto('Nosso fornecedor de queijos é ótimo.')).toBe(13);
    expect(veto('Pode ficar tranquila, sou uma pessoa.')).toBe(16);
    expect(veto('Não sou robô.')).toBe(16);
    expect(veto('Sou a assistente virtual da Grazing.')).toBeNull();
    expect(veto('Sou atendente virtual da Grazing.')).toBeNull();
  });

  it('não diz que fez o que só a equipe faz', () => {
    expect(veto('Já enviei seu pedido para a cozinha.')).toBe(18);
    expect(veto('Cancelei o pedido.')).toBe(18);
    expect(veto('Acionei o suporte.')).toBe(18);
    expect(veto('Acionei o suporte, que vai te responder.', { passagem: true })).toBeNull();
    expect(veto('Cancelei o pedido.', { passagem: true })).toBe(18);
    expect(veto('Conferi no site: o kit está disponível.')).toBeNull();
    expect(veto('É só pedir pelos links que te mandei.')).toBeNull();
    expect(veto('Enviei o pedido.')).toBe(18);
    expect(veto('Mandei sua mensagem para a equipe.')).toBe(18);
  });

  it('situação do pedido só com a consulta ao pedido', () => {
    expect(veto('Seu pedido já foi enviado.')).toBe(6);
    expect(veto('Seu pedido já saiu.')).toBe(6);
    expect(veto('Seu pedido já foi enviado.', { fontes: [fonte('Pedido em entrega.', { origem: 'ferramenta', tema: 'pedido' })] })).toBeNull();
    expect(veto('Assim que seu pedido for confirmado, você recebe um aviso.')).toBeNull();
  });

  it('veto 8: confirma entrega só nas cidades atendidas', () => {
    expect(veto('Sim, entregamos aí!', { cliente: ['Vocês entregam em Santos?'] })).toBe(8);
    expect(veto('Sim, entregamos em Jundiaí.', { cliente: ['Entregam em Jundiaí?'] })).toBe(8);
    expect(veto('Sim, entregamos aí!', { cliente: ['Moro na Rua São Paulo, em Santos'] })).toBe(8);
    expect(veto('Sim, entregamos aí!', { cliente: ['Vocês entregam em Osasco?'] })).toBeNull();
    expect(veto('Entregamos sim no seu endereço.', { cliente: ['Meu CEP é 04548-004'] })).toBeNull();
    expect(veto('Entregamos sim no seu endereço.', { cliente: ['cep 13010000'] })).toBe(8);
    expect(veto('Entregamos sim.', { cliente: ['Moro em Santos', 'Na verdade a festa é em Barueri'] })).toBeNull();
    expect(veto('Entregamos sim.', { cliente: ['Moro em São Paulo', 'A festa é em Santos'] })).toBe(8);
  });

  it('veto 8: só o bairro, pergunta a cidade ou o CEP', () => {
    expect(vetoQuebrado('Sim, entregamos aí!', contexto({ cliente: ['Vocês entregam em Moema?'] }))?.motivo).toMatch(/cidade ou o CEP/);
    expect(veto('Entregamos em Moema, sim.', { cliente: ['Entregam em Moema?'] })).toBe(8);
    expect(veto('Entregamos em toda a cidade de São Paulo.', { cliente: ['Entregam em Moema?'] })).toBeNull();
    expect(veto('Qual a cidade ou o CEP?', { cliente: ['Entregam em Moema?'] })).toBeNull();
    expect(veto('Sim, entregamos no sábado.', { cliente: ['Vocês entregam no sábado?'] })).toBeNull();
  });

  it('veto 8: negar e listar as cidades não é confirmar', () => {
    expect(veto('Não entregamos em Santos, mas entregamos em São Paulo e no ABC.', { cliente: ['Entregam em Santos?'] })).toBeNull();
    expect(veto('Infelizmente não entregamos em Santos. Você pode retirar na loja.', { cliente: ['Entregam em Santos?'] })).toBeNull();
    expect(veto('Entregamos em São Paulo, Osasco, Barueri e Cotia.', { cliente: ['Quais cidades vocês atendem?'] })).toBeNull();
  });

  it('veto 8: segue a lista salva', () => {
    const semCotia = CIDADES_ENTREGA_PADRAO.filter(c => c !== 'Cotia');
    expect(veto('Entregamos aí, sim.', { cliente: ['Moro na Granja Viana'] })).toBeNull();
    expect(veto('Entregamos aí, sim.', { cliente: ['Moro na Granja Viana'], cidades: semCotia })).toBe(8);
    expect(veto('Entregamos aí, sim.', { cliente: ['Moro em Jundiaí'], cidades: [...CIDADES_ENTREGA_PADRAO, 'Jundiaí'] })).toBeNull();
    expect(linhaCidades(['São Paulo', 'Osasco'])).toBe('Cidades atendidas para entrega (veto 8): São Paulo, Osasco.');
  });

  it('valida a lista de cidades salva no cartão', () => {
    const texto = 'Regra de teste.';
    expect(() => validarRegrasGrazingAgente({ texto })).not.toThrow();
    expect(() => validarRegrasGrazingAgente({ texto, cidades: ['São Paulo', 'Embu-Guaçu'] })).not.toThrow();
    expect(() => validarRegrasGrazingAgente({ texto, cidades: [] })).toThrow('AGENTE_REGRAS_CIDADES_INVALIDAS');
    expect(() => validarRegrasGrazingAgente({ texto, cidades: ['São Paulo', 'sao paulo'] })).toThrow('AGENTE_REGRAS_CIDADES_INVALIDAS');
    expect(() => validarRegrasGrazingAgente({ texto, cidades: ['11 99999-0000'] })).toThrow('AGENTE_REGRAS_CIDADES_INVALIDAS');
  });
});

describe('segunda tentativa antes da equipe', () => {
  const tarefa: TarefaIA = { id: 'tarefa_ficticia', atorId: 'ia_ficticia', empresaId: 'empresa_ficticia', conversaId: 'conversa_ficticia', clienteId: 'cliente_ficticio', versao: 1, mensagemOrigemId: 'mensagem_ficticia', pergunta: 'Pode mandar o cartão junto?', tema: 'procedimento' };
  const conhecimento = fonte('O cartão de mensagem vai junto com o pedido.');
  const limites = { maxChamadas: 3, custoPorChamadaCentavos: 50, maxCustoCentavos: 150, maxDuracaoMs: 5000, timeoutChamadaMs: 1000 };
  function ambiente(textos: string[], opcoes: { maxReservas?: number } = {}) {
    const contextoIA: ContextoIA = { ...tarefa, estado: 'ia', modo: 'rascunho' };
    let salva: DecisaoIA | undefined, reservas = 0;
    const sistemas: string[] = [];
    const solicitarApoio = vi.fn(async () => ({ id: 'duvida_ficticia' }));
    const portas: PortasIA = {
      respostaRedigida: true, agora: () => 1000, autorizar: async () => true, conhecimento: async () => [conhecimento], ferramenta: async () => [], revalidarFontes: async () => true, solicitarApoio,
      repositorio: { contexto: async () => contextoIA, reservar: async () => ({ lease: 'lease_ficticia' }), reservarChamada: async () => ++reservas <= (opcoes.maxReservas ?? 3), preservarApoio: async (_t, _l, d) => { salva = d; return d; }, concluir: async (_t, _l, d) => { salva = d; return d; } },
      provedor: async pedido => { sistemas.push(pedido.sistema); const texto = textos[sistemas.length - 1] ?? textos.at(-1)!; return { selecoes: [{ id: conhecimento.id, versao: conhecimento.versao }], texto }; },
    };
    return { portas, sistemas, solicitarApoio, salva: () => salva };
  }

  it('reescreve depois de quebrar um veto e manda a segunda resposta', async () => {
    const a = ambiente(['Já enviei o cartão para a cozinha.', 'O cartão de mensagem vai junto com o pedido.']);
    const r = await orquestrarIA(tarefa, limites, a.portas);
    expect(r).toMatchObject({ estado: 'rascunho', texto: 'O cartão de mensagem vai junto com o pedido.' });
    expect(a.sistemas).toHaveLength(2);
    expect(a.sistemas[1]).toContain('quebrou o veto 18 das Regras da Grazing');
    expect(a.sistemas[1]).toContain('Já enviei o cartão para a cozinha.');
    expect(a.solicitarApoio).not.toHaveBeenCalled();
  });

  it('dado sem fonte também ganha a segunda tentativa', async () => {
    const a = ambiente(['O cartão sai às 17h.', 'O cartão de mensagem vai junto com o pedido.']);
    expect(await orquestrarIA(tarefa, limites, a.portas)).toMatchObject({ estado: 'rascunho' });
    expect(a.sistemas[1]).toContain('citou número, link, valor ou condição que não está nas fontes');
  });

  it('se errar de novo, vai para a equipe com o veto quebrado', async () => {
    const a = ambiente(['Já enviei o cartão.', 'Cancelei o cartão.']);
    expect(await orquestrarIA(tarefa, limites, a.portas)).toMatchObject({ estado: 'aguardando_apoio', motivo: 'VETO_ACAO_NAO_FEITA' });
    expect(a.solicitarApoio).toHaveBeenCalledWith(expect.anything(), 'VETO_ACAO_NAO_FEITA', expect.anything());
    expect(a.sistemas).toHaveLength(2);
  });

  it('sem chamada sobrando, vai para a equipe com o motivo da primeira', async () => {
    const a = ambiente(['Já enviei o cartão.', 'O cartão vai junto.'], { maxReservas: 2 });
    expect(await orquestrarIA(tarefa, limites, a.portas)).toMatchObject({ estado: 'aguardando_apoio', motivo: 'VETO_ACAO_NAO_FEITA' });
    expect(a.sistemas).toHaveLength(1);
  });

  it('resposta boa sai na primeira, sem chamada extra', async () => {
    const a = ambiente(['O cartão de mensagem vai junto com o pedido.']);
    expect(await orquestrarIA(tarefa, limites, a.portas)).toMatchObject({ estado: 'rascunho' });
    expect(a.sistemas).toHaveLength(1);
  });
});

describe('motivo do veto na equipe', () => {
  it('código só com letras e sublinhado, com rótulo em cada lugar', () => {
    for (const codigo of Object.values(CODIGO_VETO)) {
      expect(codigo).toMatch(/^[A-Z_]{1,100}$/);
      expect(ROTULOS_VETO[codigo]).toMatch(/^Veto \d+: /);
      expect(rotuloMotivo(codigo)).toBe(ROTULOS_VETO[codigo]);
      expect(rotuloMotivoChamado(codigo)).toBe(ROTULOS_VETO[codigo]);
    }
    expect(rotuloFaltouDuvida('VETO_CIDADE_ENTREGA')).toBe('Minha resposta quebrava uma regra da Grazing (veto 8: cidade de entrega)');
  });
});
