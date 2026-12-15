import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { aberturaGenerica, confirmacaoSemPedido, juntarMensagensSemResposta, mensagemSemLetras, pedeAtendente, prontaDoAnuncio, respondeQuantasPessoas, respostaAutomaticaDeEmpresa, saudacaoSimples } from '../../src/lib/atendimento/mensagem-solta';
import { mensagemReacaoOperacao, mensagemSemConteudoMetaOperacao } from '../../src/lib/atendimento/operacao-mensagem-recebida';
import { interpretarMensagemEntradaOperacao } from '../../src/lib/atendimento/operacao-mensagem-entrada';
import { estadoVenda, VENDA_LIVRE } from '../../src/lib/atendimento/encaminhamento-venda';
import { classificarNaConversa, temaComContexto, temaPergunta } from '../../src/lib/atendimento/repositorio-agente-pg';
import { fonteAbertura } from '../../src/lib/atendimento/operacao-agente';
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

describe('abertura sem pedido, como a mensagem pronta do anúncio', () => {
  it.each(['Olá *Grazing Table & Co*, podem me ajudar?', 'Olá! Tenho interesse e queria mais informações, por favor.', 'Oi, vocês podem me ajudar?', 'Boa tarde, preciso de ajuda', 'Grazing Table & Co', 'Gostaria de mais informações', 'Oi pessoal, tudo bem? Pode me ajudar?'])('ela se apresenta: %s', texto => {
    expect(aberturaGenerica(texto)).toBe('ajuda');
  });
  it.each(['Olá, Grazing Table & Co, gostaria de falar com um atendente', '☻ Olá, Grazing Table & Co, gostaria de falar com um atendente'])('pronta de atendente: %s', texto => {
    expect(aberturaGenerica(texto)).toBe('atendente');
  });
  it.each(['Quero falar com um atendente', 'Olá Grazing, podem me ajudar? Quero saber a diferença entre as tábuas', 'Oi', 'Gostaria de mais informações sobre a Grazing Natalina', 'Olá, vocês entregam em Osasco?', 'Bom dia! Gostaria de fazer um pedido pro Natal', ''])('não é abertura sem pedido: %s', texto => {
    expect(aberturaGenerica(texto)).toBeNull();
  });
  it('a pronta do anúncio não é pedido de pessoa, nem com uma pergunta junto', () => {
    const pronta = 'Olá, Grazing Table & Co, gostaria de falar com um atendente';
    for (const t of [pronta, `☻ ${pronta}`, `${pronta}.\n${pronta}`, `${pronta}\n?`, `${pronta}. Bom dia!`]) { expect(prontaDoAnuncio(t)).toBe('pura'); expect(pedeAtendente(t)).toBe(false); }
    const junto = `${pronta}.\n\nVocês aceitam pedido para o ano novo, dia 31/12?`;
    expect(prontaDoAnuncio(junto)).toBe('junto');
    expect(pedeAtendente(junto)).toBe(false);
  });
  it('pedido de pessoa com as próprias palavras continua valendo, mesmo depois da pronta', () => {
    for (const t of ['Quero falar com um atendente', 'Atendente', 'Oi, quero falar com um atendente', 'Olá, Grazing Table & Co, gostaria de falar com um atendente. Quero um humano, por favor']) expect(pedeAtendente(t)).toBe(true);
    expect(prontaDoAnuncio('Quero falar com um atendente')).toBeNull();
    expect(prontaDoAnuncio('Vocês entregam em Osasco?')).toBeNull();
  });
  it('ela recebe a apresentação como fonte; na pronta de atendente, assume sem oferecer a equipe', () => {
    const ajuda = fonteAbertura({ ...tarefa, pergunta: 'Olá *Grazing Table & Co*, podem me ajudar?' });
    expect(ajuda).toMatchObject({ id: 'donatella_abertura_v1', origem: 'conhecimento', estado: 'aprovado' });
    expect(ajuda?.conteudo).toMatch(/^Olá! Sou a Donatella, assistente virtual da Grazing Table & Co\..*o que você está procurando\?$/);
    expect(fonteAbertura({ ...tarefa, pergunta: 'Olá, Grazing Table & Co, gostaria de falar com um atendente' })?.conteudo).toMatch(/^Olá! Sou a Donatella(?!.*(?:atendente|equipe)).*o que você está procurando\?$/);
    expect(fonteAbertura({ ...tarefa, pergunta: 'Olá *Grazing Table & Co*, podem me ajudar?', tema: 'produto' })).toBeNull();
    expect(fonteAbertura({ ...tarefa, pergunta: 'Vocês entregam em Osasco?' })).toBeNull();
  });
  it('o nome da Grazing não faz a abertura virar conversa de produto', () => {
    expect(temaPergunta('Olá *Grazing Table & Co*, podem me ajudar?')).toBe('produto');
    expect(temaComContexto('Olá *Grazing Table & Co*, podem me ajudar?', null)).toBe('procedimento');
    expect(temaComContexto('Olá, Grazing Table & Co, gostaria de falar com um atendente', null)).toBe('procedimento');
    expect(temaComContexto('Olá Grazing, quero uma tábua para 10 pessoas', null)).toBe('produto');
  });
});

describe('resposta automática de outra empresa', () => {
  it.each([
    'Olá, seja bem-vindo(a) ao Estúdio Exemplo! Obrigada pelo contato 😉 Em que posso ajudar?',
    '📢 *FIQUE ATENTO AOS NOSSOS CANAIS DE ATENDIMENTO!* A Escola Exemplo possui números exclusivos para cada assunto.',
    'Olá, este é o telefone da Dra. Exemplo. Para garantir um atendimento ágil, nossa equipe responde em breve.',
    'Buffet Exemplo agradece seu contato! Como podemos ajudar? Para adiantar, nos informe o tipo de festa.',
    'Esta é uma mensagem automática. Retornaremos assim que possível.',
  ])('é reconhecida: %s', texto => {
    expect(respostaAutomaticaDeEmpresa(texto)).toBe(true);
  });
  it.each(['Obrigada pelo contato! Vou pensar e te aviso.', 'Vocês entregam em Osasco? Preciso para sábado.', 'Ok, obrigada', 'Bom dia! Gostaria de fazer um pedido pro Natal', 'Olá, seja bem-vinda a minha casa no sábado: entrega às 10h?'])('mensagem de cliente não é: %s', texto => {
    expect(respostaAutomaticaDeEmpresa(texto)).toBe(false);
  });
});

describe('a Donatella não abre caso para resposta automática nem para a pronta do anúncio', () => {
  it('resposta automática de empresa: fica quieta, sem chamar o modelo nem abrir caso', async () => {
    const a = ambiente({ selecoes: [{ id: fonte.id, versao: 1 }], texto: 'Olá!' });
    expect(await orquestrarIA({ ...tarefa, pergunta: 'Buffet Exemplo agradece seu contato! Como podemos ajudar? Para adiantar, nos informe o tipo de festa.' }, limites, a.portas)).toEqual({ estado: 'invalidado', motivo: MOTIVO_SEM_RESPOSTA_NECESSARIA, fontes: [], enviosReais: false });
    expect(a.provedor).not.toHaveBeenCalled();
    expect(a.solicitarApoio).not.toHaveBeenCalled();
  });
  it('a pronta de atendente do anúncio é respondida por ela; pedido escrito pelo cliente vai para a equipe', async () => {
    const texto = 'Olá! Sou a Donatella, assistente virtual da Grazing Table & Co. Me conta o que você precisa.';
    const a = ambiente({ selecoes: [{ id: fonte.id, versao: 1 }], texto });
    expect(await orquestrarIA({ ...tarefa, pergunta: 'Olá, Grazing Table & Co, gostaria de falar com um atendente' }, limites, a.portas)).toMatchObject({ estado: 'rascunho', texto });
    expect(a.solicitarApoio).not.toHaveBeenCalled();
    const b = ambiente({ selecoes: [{ id: fonte.id, versao: 1 }], texto });
    expect(await orquestrarIA({ ...tarefa, pergunta: 'Quero falar com um atendente' }, limites, b.portas)).toMatchObject({ estado: 'aguardando_apoio', motivo: 'HUMANO_SOLICITADO' });
    expect(b.provedor).not.toHaveBeenCalled();
  });
  it('na retomada da resposta do consultor, a resposta automática não é descartada', async () => {
    const a = ambiente({ selecoes: [{ id: fonte.id, versao: 1 }], texto: 'A Grazing atende pelo WhatsApp e pelo site.' });
    expect(await orquestrarIA({ ...tarefa, pergunta: 'Esta é uma mensagem automática. Retornaremos assim que possível.', retomada: { duvidaId: 'duvida_ficticia', casoId: 'caso_anterior', chamadasBase: 0, custoBase: 0 } }, limites, a.portas)).toMatchObject({ estado: 'rascunho' });
  });
});
