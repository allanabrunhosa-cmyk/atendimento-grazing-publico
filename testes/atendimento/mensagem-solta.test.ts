import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { confirmacaoSemPedido, juntarMensagensSemResposta, mensagemSemLetras, respondeQuantasPessoas, saudacaoSimples } from '../../src/lib/atendimento/mensagem-solta';
import { mensagemReacaoOperacao, mensagemSemConteudoMetaOperacao } from '../../src/lib/atendimento/operacao-mensagem-recebida';
import { interpretarMensagemEntradaOperacao } from '../../src/lib/atendimento/operacao-mensagem-entrada';
import { estadoVenda, VENDA_LIVRE } from '../../src/lib/atendimento/encaminhamento-venda';
import { classificarNaConversa, temaComContexto, temaPergunta } from '../../src/lib/atendimento/repositorio-agente-pg';
import { MOTIVO_SEM_RESPOSTA_NECESSARIA, orquestrarIA, type ContextoIA, type DecisaoIA, type FonteIA, type PortasIA, type TarefaIA } from '../../src/lib/atendimento/ia-orquestrador';

// Todos os textos são fictícios, escritos para o teste.
const PERGUNTA_PESSOAS = 'Que ocasião especial! ✨ Para quantas pessoas seria?';

describe('reação recebida', () => {
  it('é reconhecida pela projeção, e só ela', () => {
    const reacao = interpretarMensagemEntradaOperacao({ type: 'reaction', reaction: { emoji: '❤️', message_id: 'wamid.ficticio-alvo' } });
    expect(reacao.conteudo).toBe('Reagiu com ❤️');
    expect(mensagemReacaoOperacao(reacao.metadados)).toBe(true);
    expect(mensagemReacaoOperacao(interpretarMensagemEntradaOperacao({ type: 'reaction', reaction: { emoji: '', message_id: 'wamid.ficticio-alvo' } }).metadados)).toBe(true);
    expect(mensagemReacaoOperacao(interpretarMensagemEntradaOperacao({ type: 'text', text: { body: 'Reagiu com ❤️' } }).metadados)).toBe(false);
    const meta = interpretarMensagemEntradaOperacao({ type: 'unsupported', errors: [{ code: 131051 }] });
    expect(mensagemReacaoOperacao(meta.metadados)).toBe(false);
    expect(mensagemSemConteudoMetaOperacao(meta.metadados)).toBe(true);
  });
});

describe('saudação composta recebe a saudação fixa', () => {
  it.each(['Oi', 'Olá boa noite!', 'Oi, boa tarde', 'Boa noite.', 'Bom dia, tudo bem?', 'Olá 😊', 'Oiee', 'Obrigada!'])('%s', texto => {
    expect(saudacaoSimples(texto)).toBe(true);
  });
  it.each(['Olá, vocês entregam em Osasco?', 'Oi, quero uma tábua', 'Boa tarde gostaria do cardápio para orçamento', 'Olá Grazing, podem me ajudar?', ''])('não é só saudação: %s', texto => {
    expect(saudacaoSimples(texto)).toBe(false);
  });
});

describe('confirmação, agradecimento e emoji', () => {
  it.each(['Ok', 'ok', 'Obrigado', 'Ok,obrigada 😉', 'Tá bom', 'Muito obrigada!!', 'Perfeito, combinado', '👍', '❤️', 'kkkk valeu'])('sem pedido: %s', texto => {
    expect(confirmacaoSemPedido(texto)).toBe(true);
  });
  it.each(['Sim', 'Pode', 'Quero', 'Ok, e quanto custa?', 'Obrigado, vocês entregam em Osasco', '?', '2', '07/12', ''])('pede ou informa algo: %s', texto => {
    expect(confirmacaoSemPedido(texto)).toBe(false);
  });
});

describe('mensagem sem letras completa a anterior', () => {
  it.each(['?', '???', '2', '17', '07/12', '👍', '4,5,6'])('sem letras: %s', texto => expect(mensagemSemLetras(texto)).toBe(true));
  it.each(['Natal', 'somente pra 2', '25 pessoas', '', '   '])('com letras ou vazia: %s', texto => expect(mensagemSemLetras(texto)).toBe(false));
  it('junta na ordem de chegada e a pergunta vira de frete', () => {
    const junta = juntarMensagensSemResposta('?', ['Para consumo.', 'Vocês fazem entrega em Osasco,']);
    expect(junta).toBe('Para consumo.\nVocês fazem entrega em Osasco,\n?');
    expect(temaPergunta(junta)).toBe('frete');
    expect(temaPergunta('?')).toBe('procedimento');
  });
  it('sem anteriores fica como está; acima do limite descarta as mais antigas', () => {
    expect(juntarMensagensSemResposta('2', [])).toBe('2');
    expect(juntarMensagensSemResposta('?', ['a'.repeat(30), 'Entregam em Osasco'], 25)).toBe('Entregam em Osasco\n?');
  });
});

describe('número de pessoas depois da pergunta da Donatella', () => {
  it.each(['2', '17', 'somente pra 2', 'São 30', '10 pessoas', 'para 8 pessoas.'])('volta ao catálogo: %s', texto => {
    expect(respondeQuantasPessoas(texto, PERGUNTA_PESSOAS)).toBe(true);
    expect(temaComContexto(texto, null, VENDA_LIVRE, PERGUNTA_PESSOAS)).toBe('produto');
  });
  it('sem a pergunta ou com outra pergunta, o número não vira venda', () => {
    expect(respondeQuantasPessoas('2', undefined)).toBe(false);
    expect(respondeQuantasPessoas('2', 'Qual o número do pedido?')).toBe(false);
    expect(respondeQuantasPessoas('12345', PERGUNTA_PESSOAS)).toBe(false);
    expect(respondeQuantasPessoas('Natal', PERGUNTA_PESSOAS)).toBe(false);
    expect(temaComContexto('2', null)).toBe('procedimento');
    expect(temaComContexto('2', null, VENDA_LIVRE, 'Qual o número do pedido?')).toBe('procedimento');
  });
  it('"somos em 8" já é qualificação de produto', () => {
    expect(temaPergunta('para meus amigos somos em 8')).toBe('produto');
  });
  it('com a venda na equipe, o número segue para a equipe como antes', () => {
    const anuncio = 'Olá! Vi o anúncio da Grazing Table para eventos corporativos e gostaria de um orçamento.';
    expect(classificarNaConversa('30', 'procedimento', estadoVenda([anuncio]), PERGUNTA_PESSOAS)).toEqual({ tema: 'excecao', motivoEquipe: 'PEDIDO_CORPORATIVO' });
    const equipe = estadoVenda(['Evento da empresa', 'Ana Exemplo, Empresa Exemplo, 80 pessoas']);
    expect(classificarNaConversa('2', 'excecao', equipe, PERGUNTA_PESSOAS)).toEqual({ tema: 'excecao', motivoEquipe: 'PEDIDO_CORPORATIVO' });
  });
});

const tarefa: TarefaIA = { id: 'tarefa_ficticia', atorId: 'ia_ficticia', empresaId: 'empresa_ficticia', conversaId: 'conversa_ficticia', clienteId: 'cliente_ficticio', versao: 1, mensagemOrigemId: 'mensagem_ficticia', pergunta: 'Ok, obrigada 😉', tema: 'procedimento' };
const fonte: FonteIA = { id: 'fonte_ficticia', versao: 1, empresaId: tarefa.empresaId, tema: 'procedimento', origem: 'conhecimento', estado: 'aprovado', inicio: 1, fim: 1000000, conteudo: 'A Grazing atende pelo WhatsApp e pelo site.' };
const limites = { maxChamadas: 3, custoPorChamadaCentavos: 50, maxCustoCentavos: 150, maxDuracaoMs: 5000, timeoutChamadaMs: 1000 };
function ambiente(resposta: { selecoes: { id: string; versao: number }[]; pedirApoio?: boolean; texto?: string }) {
  let salva: DecisaoIA | undefined;
  const contexto: ContextoIA = { ...tarefa, estado: 'ia', modo: 'rascunho' };
  const solicitarApoio = vi.fn(async () => ({ id: 'caso_ficticio' })), provedor = vi.fn(async () => resposta);
  const portas: PortasIA = { respostaRedigida: true, agora: () => 1000, autorizar: async () => true, conhecimento: async () => [fonte], ferramenta: async () => [], revalidarFontes: async () => true, solicitarApoio, provedor,
    repositorio: { contexto: async () => contexto, reservar: async () => ({ lease: 'lease_ficticia', ...(salva ? { decisao: salva } : {}) }), reservarChamada: async () => true, preservarApoio: async (_t, _l, d) => { salva = d; return d; }, concluir: async (_t, _l, d) => { salva = d; return d; } } };
  return { portas, solicitarApoio, provedor };
}

describe('"ok" sem o que responder não abre caso', () => {
  it('modelo sem fonte para responder: fica quieta, sem caso nem dúvida', async () => {
    const a = ambiente({ selecoes: [], pedirApoio: false, texto: 'Imagina!' });
    expect(await orquestrarIA(tarefa, limites, a.portas)).toEqual({ estado: 'invalidado', motivo: MOTIVO_SEM_RESPOSTA_NECESSARIA, fontes: [], enviosReais: false });
    expect(a.provedor).toHaveBeenCalledTimes(1);
    expect(a.solicitarApoio).not.toHaveBeenCalled();
  });
  it('texto sem fundamento num agradecimento também fica quieto', async () => {
    const a = ambiente({ selecoes: [{ id: fonte.id, versao: 1 }], texto: 'Você paga R$ 1,00.' });
    expect(await orquestrarIA({ ...tarefa, pergunta: '👍' }, limites, a.portas)).toMatchObject({ estado: 'invalidado', motivo: MOTIVO_SEM_RESPOSTA_NECESSARIA });
    expect(a.solicitarApoio).not.toHaveBeenCalled();
  });
  it('quando o modelo pede a equipe (um "ok" a "posso passar para a equipe?"), o caso abre', async () => {
    const a = ambiente({ selecoes: [], pedirApoio: true });
    expect(await orquestrarIA({ ...tarefa, pergunta: 'Ok' }, limites, a.portas)).toMatchObject({ estado: 'aguardando_apoio', motivo: 'PROVEDOR_SOLICITOU_APOIO', casoId: 'caso_ficticio' });
    expect(a.solicitarApoio).toHaveBeenCalledTimes(1);
  });
  it('agradecimento com resposta fundamentada continua sendo respondido', async () => {
    const a = ambiente({ selecoes: [{ id: fonte.id, versao: 1 }], texto: 'Imagina! Fico à disposição. 💛' });
    expect(await orquestrarIA({ ...tarefa, pergunta: 'Obrigada!' }, limites, a.portas)).toMatchObject({ estado: 'rascunho', texto: 'Imagina! Fico à disposição. 💛' });
    expect(a.solicitarApoio).not.toHaveBeenCalled();
  });
  it('pergunta de verdade sem fundamento continua indo para a equipe', async () => {
    const a = ambiente({ selecoes: [], pedirApoio: false, texto: 'Não sei.' });
    expect(await orquestrarIA({ ...tarefa, pergunta: 'Vocês fazem tábua sem lactose?' }, limites, a.portas)).toMatchObject({ estado: 'aguardando_apoio', motivo: 'RESPOSTA_SEM_FUNDAMENTO' });
    expect(a.solicitarApoio).toHaveBeenCalledTimes(1);
  });
  it('na retomada da resposta do consultor, nada fica quieto', async () => {
    const a = ambiente({ selecoes: [], pedirApoio: false, texto: 'Imagina!' });
    expect(await orquestrarIA({ ...tarefa, retomada: { duvidaId: 'duvida_ficticia', casoId: 'caso_anterior', chamadasBase: 0, custoBase: 0 } }, limites, a.portas)).toMatchObject({ estado: 'aguardando_apoio', motivo: 'RESPOSTA_SEM_FUNDAMENTO' });
  });
});
