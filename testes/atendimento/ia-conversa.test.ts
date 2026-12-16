import { describe, expect, it, vi } from 'vitest';
vi.mock('server-only', () => ({}));
import { conversarIA, ferramentasConversa, mensagensDaConversa, sistemaConversa, MOTIVO_RESPOSTA_CONVERSA, type ConsultaConversa, type PortasConversa } from '../../src/lib/atendimento/ia-conversa';
import { problemaRespostaConversa } from '../../src/lib/atendimento/ia-resposta-fundamentada';
import { orquestrarIA, type ContextoIA, type DecisaoIA, type FonteIA, type PortasIA, type TarefaIA } from '../../src/lib/atendimento/ia-orquestrador';
import { vetoQuebrado } from '../../src/lib/atendimento/vetos-grazing';
import { AVISO_HUMANO, AVISO_VERIFICANDO } from '../../src/lib/atendimento/passagem-avisada';
import { TEXTO_ABERTURA_ANUNCIO } from '../../src/lib/atendimento/mensagem-solta';
import type { RespostaIADireta } from '../../src/lib/atendimento/ia-provedor-tipos';
import { conversaId, contatoId } from './comercial-fixtures';

const fonte = (id: string, conteudo: string, extra: Partial<FonteIA> = {}): FonteIA => ({ id, versao: 1, empresaId: 'grazing', tema: 'procedimento', origem: 'ferramenta', estado: 'aprovado', inicio: 0, fim: Date.now() + 60000, conteudo, ...extra });
const cesta = fonte('hub_comercial_cesta', 'Produto: Cesta de café da manhã para 2\nDescrição: pães, frios e sucos.\nPreço no site: R$ 229,00\nLink oficial: https://loja.fixture.example/produto/cesta-2/', { compra: { nome: 'Cesta de café da manhã para 2', url: 'https://loja.fixture.example/produto/cesta-2/', preco: 'R$ 229,00' } });
const fala = (conteudo: string): RespostaIADireta => ({ conteudo, chamadas: [], truncada: false, modelo: 'claude-sonnet-5-5', provedor: 'anthropic', consumo: { observado: false } });
const chama = (nome: string, args: Record<string, unknown>, id = 'c1'): RespostaIADireta => ({ ...fala(''), chamadas: [{ id, type: 'function', function: { name: nome, arguments: JSON.stringify(args) } }] });
const conferir: PortasConversa['conferir'] = (texto, fontes, passagem) => problemaRespostaConversa(texto, fontes) ?? (vetoQuebrado(texto, { fontes, cliente: [], cidades: ['São Paulo'], ...(passagem ? { passagem: true as const } : {}) })?.motivo ?? null);
const entrada = (pergunta: string, historico: { autor: 'cliente' | 'humano' | 'ia'; texto: string }[] = []) => ({ sistema: 'sistema', historico, pergunta, base: [], permitidas: ['buscar_produtos', 'consultar_pedido', 'consultar_conhecimento'] as const, maxPassos: 6 });
function portas(respostas: RespostaIADireta[], consultar: PortasConversa['consultar'] = async () => [cesta]) {
  const pedidos: Parameters<PortasConversa['modelo']>[0][] = [];
  const modelo = vi.fn(async (p: Parameters<PortasConversa['modelo']>[0]) => { pedidos.push(p); const r = respostas.shift(); if (!r) throw Error('SEM_RESPOSTA'); return r; });
  return { pedidos, p: { modelo, consultar: vi.fn(consultar), conferir } };
}

describe('conversa da Donatella: o modelo lê o diálogo e decide as consultas', () => {
  it('entrega o histórico como diálogo, com a pergunta atual uma vez só no fim', () => {
    const m = mensagensDaConversa([{ autor: 'ia', texto: 'Oi!' }, { autor: 'cliente', texto: 'Quero uma cesta' }, { autor: 'ia', texto: 'Para quantas pessoas?' }, { autor: 'humano', texto: 'Temos para 2.' }, { autor: 'cliente', texto: 'pra 2' }], 'pra 2');
    expect(m).toEqual([{ role: 'user', content: '[Antes, a Grazing tinha enviado: "Oi!"]\nQuero uma cesta' }, { role: 'assistant', content: 'Para quantas pessoas?\nTemos para 2.' }, { role: 'user', content: 'pra 2' }]);
  });
  it('conversa simples sai sem consulta nem fonte: agradecimento recebe resposta', async () => {
    const { p } = portas([fala('Que alegria ler isso, Thiago! Esperamos que sua esposa adore.')]);
    const r = await conversarIA(entrada('Muitíssimo obrigado, minha esposa está feliz!!'), p);
    expect(r).toMatchObject({ tipo: 'resposta', consultas: [] });
    expect(p.consultar).not.toHaveBeenCalled();
  });
  it('busca o produto com as palavras que o modelo escolheu e responde com preço e link da consulta', async () => {
    const { p, pedidos } = portas([chama('buscar_produtos', { consulta: 'cesta café da manhã 2 pessoas' }), fala('Temos a Cesta de café da manhã para 2 por R$ 229,00:\nhttps://loja.fixture.example/produto/cesta-2/')]);
    const r = await conversarIA(entrada('Gostaria de saber sobre o valor da segunda cesta', [{ autor: 'cliente', texto: 'cesta para 2' }, { autor: 'ia', texto: 'Temos a opção abaixo.' }]), p);
    expect(p.consultar).toHaveBeenCalledWith({ nome: 'buscar_produtos', argumento: 'cesta café da manhã 2 pessoas' });
    expect(r).toMatchObject({ tipo: 'resposta', consultas: [{ nome: 'buscar_produtos', argumento: 'cesta café da manhã 2 pessoas' }] });
    expect(pedidos[1].mensagens.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'c1' });
    expect(String(pedidos[1].mensagens.at(-1)?.content)).toContain('R$ 229,00');
  });
  it('preço fora das consultas é recusado, o modelo corrige e a resposta certa sai', async () => {
    const { p, pedidos } = portas([chama('buscar_produtos', { consulta: 'cesta' }), fala('A cesta sai por R$ 199,90.'), fala('A cesta sai por R$ 229,00.')]);
    const r = await conversarIA(entrada('quanto é a cesta?'), p);
    expect(r).toMatchObject({ tipo: 'resposta', texto: 'A cesta sai por R$ 229,00.' });
    expect(String(pedidos[2].mensagens.at(-1)?.content)).toContain('R$ 199,90');
  });
  it('três respostas recusadas: a equipe assume e o cliente recebe o aviso, não o silêncio', async () => {
    const { p } = portas([fala('Sai por R$ 10,00.'), fala('Sai por R$ 12,00.'), fala('Sai por R$ 13,00.')]);
    expect(await conversarIA(entrada('quanto é?'), p)).toMatchObject({ tipo: 'equipe', motivo: 'RESPOSTA_REDIGIDA_SEM_FUNDAMENTO', texto: AVISO_VERIFICANDO });
  });
  it('chamar a equipe leva o motivo para o caso e a mensagem do modelo para o cliente', async () => {
    const { p } = portas([chama('chamar_equipe', { motivo: 'caso_de_pedido', mensagem_ao_cliente: 'Obrigada por avisar, Thiago! Vou verificar isso e já te retorno por aqui.' })]);
    expect(await conversarIA(entrada('A portaria fecha às 22h, se passarem deste horário posso passar a outra rua?'), p)).toEqual({ tipo: 'equipe', motivo: 'REVISAO_HUMANA_OBRIGATORIA', texto: 'Obrigada por avisar, Thiago! Vou verificar isso e já te retorno por aqui.', fontes: [] });
  });
  it('"não achei" sem ter procurado: ela volta, tenta com o site e responde sem chamar a equipe', async () => {
    const registros: string[] = [];
    const { p, pedidos } = portas([chama('chamar_equipe', { motivo: 'orcamento', o_que_falta: 'composição para 14 pessoas', mensagem_ao_cliente: 'Vou pedir apoio da nossa especialista.' }), fala('Para 14 pessoas dá para combinar duas tábuas. Me conta a ocasião?')]);
    const r = await conversarIA(entrada('para 14 pessoas! O que me indica?'), { ...p, registrar: e => registros.push(e.tipo) });
    expect(r).toMatchObject({ tipo: 'resposta' });
    expect(String(pedidos[1].mensagens.at(-1)?.content)).toContain('A equipe ainda não foi chamada');
    expect(registros).toEqual(['equipe_adiada']);
  });
  it('insistiu em chamar a equipe: o caso abre e o cliente não lê "especialista" nem "equipe"', async () => {
    const pedir = () => chama('chamar_equipe', { motivo: 'falta_informacao', o_que_falta: 'valor do frete', mensagem_ao_cliente: 'Vou pedir apoio da nossa especialista, ela continua com você.' });
    const { p } = portas([pedir(), pedir()]);
    expect(await conversarIA(entrada('quanto fica o frete?'), p)).toMatchObject({ tipo: 'equipe', motivo: 'PROVEDOR_SOLICITOU_APOIO', texto: AVISO_VERIFICANDO });
  });
  it('quando o cliente pede uma pessoa, o aviso pode citar a equipe', async () => {
    const { p } = portas([chama('chamar_equipe', { motivo: 'cliente_pediu', o_que_falta: 'cliente quer falar com uma pessoa', mensagem_ao_cliente: 'Claro! Nossa equipe continua com você por aqui.' })]);
    expect(await conversarIA(entrada('me passa para alguém'), p)).toMatchObject({ tipo: 'equipe', motivo: 'HUMANO_SOLICITADO', texto: 'Claro! Nossa equipe continua com você por aqui.' });
  });
  it('consulta fora do ar vira "indisponível" para o modelo, que segue a conversa', async () => {
    const { p, pedidos } = portas([chama('consultar_pedido', { numero: '' }), fala('Não consegui consultar agora. Me passa o número do pedido?')], async () => { throw Error('WOO_LEITURA_INDISPONIVEL'); });
    expect(await conversarIA(entrada('cadê meu pedido?'), p)).toMatchObject({ tipo: 'resposta', consultas: [] });
    expect(String(pedidos[1].mensagens.at(-1)?.content)).toContain('indisponível');
  });
  it('consulta que a skill não libera não é executada', async () => {
    const { p } = portas([chama('condicoes_entrega', {}), fala('Posso te ajudar com outra coisa?')]);
    await conversarIA(entrada('entregam?'), p);
    expect(p.consultar).not.toHaveBeenCalled();
  });
  it('na última chamada permitida ela responde com o que achou, em vez de consultar de novo', async () => {
    const { p, pedidos } = portas([chama('buscar_produtos', { consulta: 'natal' }), chama('buscar_produtos', { consulta: 'ceia' }, 'c2'), fala('Para o Natal temos a cesta por R$ 229,00.')]);
    const r = await conversarIA({ ...entrada('o que vocês têm de natal?'), maxPassos: 3 }, p);
    expect(r).toMatchObject({ tipo: 'resposta' });
    expect(pedidos[2].ferramentas.map(f => f.function.name)).toEqual(['chamar_equipe']);
    expect(pedidos[2].sistema).toContain('Responda agora');
  });
  it('oferece só as consultas liberadas, mais a passagem para a equipe', () => {
    expect(ferramentasConversa(['buscar_produtos']).map(f => f.function.name)).toEqual(['buscar_produtos', 'chamar_equipe']);
  });
  it('as instruções levam o jeito de atender, o conhecimento e as regras da equipe', () => {
    const s = sistemaConversa({ promptCentral: '<como_funciona>\n- O sistema já buscou as fontes.\n</como_funciona>\nSeja breve.', regras: 'Nunca ofereça desconto.', cidades: ['São Paulo'], agora: 'quarta-feira' }, [fonte('k1', 'Pedidos com 24 horas de antecedência.', { origem: 'conhecimento' })]);
    for (const trecho of ['Seja breve.', 'Nunca ofereça desconto.', 'Cidades atendidas: São Paulo.', 'Pedidos com 24 horas de antecedência.', 'chamar_equipe', 'O cliente conversa só com a Donatella', 'uma Grazing para 10 e uma Grazing para 4', 'é o último recurso']) expect(s).toContain(trecho);
    expect(s).not.toContain('já buscou as fontes');
  });
});

describe('conferência da resposta: só dinheiro, link e promessa', () => {
  it('repetir o horário e o endereço que o cliente disse não barra a resposta', () => {
    expect(problemaRespostaConversa('Anotado: portaria até as 22h, na Rua das Flores, 120.', [])).toBeNull();
  });
  it('valor e link precisam ter vindo de uma consulta', () => {
    expect(problemaRespostaConversa('Sai por R$ 229.', [cesta])).toBeNull();
    expect(problemaRespostaConversa('Sai por 229 reais.', [cesta])).toBeNull();
    expect(problemaRespostaConversa('Sai por R$ 199,90.', [cesta])).toContain('199,90');
    expect(problemaRespostaConversa('Veja em https://outro.example/x', [cesta])).toContain('outro.example');
  });
  it('soma de preços citados vale; total inventado não', () => {
    const dez = fonte('site_produto_10', 'Produto: Grazing para 10\nPreço no site: R$ 959,00'), quatro = fonte('site_produto_4', 'Produto: Grazing para 4\nPreço no site: R$ 399,00');
    expect(problemaRespostaConversa('Grazing para 10 por R$ 959,00 e Grazing para 4 por R$ 399,00. Juntas ficam R$ 1.358,00.', [dez, quatro])).toBeNull();
    expect(problemaRespostaConversa('Duas Grazing para 4 por R$ 399,00 cada: R$ 798,00.', [quatro])).toBeNull();
    expect(problemaRespostaConversa('Grazing para 10 por R$ 959,00 e Grazing para 4 por R$ 399,00. Juntas ficam R$ 1.300,00.', [dez, quatro])).toContain('1.300,00');
  });
  it('desconto, frete grátis e garantia só com fonte', () => {
    expect(problemaRespostaConversa('Consigo um desconto para você.', [cesta])).toContain('desconto');
    expect(problemaRespostaConversa('A entrega é gratuita.', [fonte('k', 'Entrega gratuita acima de R$ 500.')])).toBeNull();
  });
  it('situação do pedido vale com a consulta ao pedido, em qualquer assunto da conversa', () => {
    const pedido = fonte('woo_pedido_abc', 'Pedido #71: em rota.');
    expect(vetoQuebrado('Seu pedido já saiu para entrega.', { fontes: [pedido], cliente: [], cidades: [] })).toBeNull();
    expect(vetoQuebrado('Seu pedido já saiu para entrega.', { fontes: [cesta], cliente: [], cidades: [] })).toMatchObject({ veto: 6 });
  });
});

const tarefa: TarefaIA = { id: 'tarefa_ficticia', atorId: 'service:donatella-ia', empresaId: 'grazing', conversaId, clienteId: contatoId, versao: 1, mensagemOrigemId: 'mensagem_ficticia', pergunta: 'Quanto é a cesta para 2?', tema: 'preco' };
const limites = { maxChamadas: 6, custoPorChamadaCentavos: 50, maxCustoCentavos: 300, maxDuracaoMs: 60000, timeoutChamadaMs: 20000 };
function ambienteIA(respostas: RespostaIADireta[], t: TarefaIA = tarefa) {
  const contexto: ContextoIA = { empresaId: t.empresaId, conversaId: t.conversaId, clienteId: t.clienteId, versao: 1, estado: 'ia', modo: 'rascunho' };
  let decisao: DecisaoIA | undefined; const apoios: { motivo: string }[] = [];
  const antigo = vi.fn(async () => { throw Error('CAMINHO_ANTIGO'); });
  const p: PortasIA = {
    repositorio: { contexto: async () => contexto, reservar: async () => ({ lease: 'l' }), reservarChamada: async () => true, preservarApoio: async (_t, _l, v) => v, concluir: async (_t, _l, v) => { decisao = v; return v; } },
    autorizar: async () => true, conhecimento: async () => [], ferramenta: antigo, provedor: antigo, revalidarFontes: async () => true,
    solicitarApoio: async (_t, motivo) => { apoios.push({ motivo }); return { id: 'caso_1' }; },
    contextoRecente: async () => [{ autor: 'cliente', texto: t.pergunta }],
    conversa: { sistema: () => 'sistema', permitidas: ['buscar_produtos'], consultar: async () => [{ ...cesta, empresaId: t.empresaId, tema: t.tema }], modelo: async () => { const r = respostas.shift(); if (!r) throw Error('SEM_RESPOSTA'); return r; } },
  };
  return { p, antigo, apoios, decisao: () => decisao };
}
describe('orquestrador com o núcleo de conversa ligado', () => {
  it('a resposta sai como rascunho, com as consultas guardadas e a fonte do produto como prova', async () => {
    const a = ambienteIA([chama('buscar_produtos', { consulta: 'cesta 2' }), fala('A Cesta de café da manhã para 2 sai por R$ 229,00.')]);
    const r = await orquestrarIA(tarefa, limites, a.p);
    expect(r).toMatchObject({ estado: 'rascunho', motivo: MOTIVO_RESPOSTA_CONVERSA, fontes: [{ id: 'hub_comercial_cesta', versao: 1 }], consultas: [{ nome: 'buscar_produtos', argumento: 'cesta 2' }] satisfies ConsultaConversa[] });
    expect(a.antigo).not.toHaveBeenCalled();
  });
  it('o assunto por palavra-chave não escolhe mais a consulta: "horário" não vai para a agenda', async () => {
    const a = ambienteIA([fala('Obrigada por avisar! Fica anotado.')], { ...tarefa, pergunta: 'A portaria fica aberta até as 22h, se passarem deste horário aviso a outra rua', tema: 'agenda' });
    expect(await orquestrarIA({ ...tarefa, pergunta: 'A portaria fica aberta até as 22h, se passarem deste horário aviso a outra rua', tema: 'agenda' }, limites, a.p)).toMatchObject({ estado: 'rascunho', fontes: [] });
  });
  it('falha do modelo: a equipe assume e o cliente é avisado', async () => {
    const a = ambienteIA([]);
    expect(await orquestrarIA(tarefa, limites, a.p)).toMatchObject({ estado: 'aguardando_apoio', motivo: 'PROVEDOR_OU_LIMITE_INDISPONIVEL', texto: AVISO_VERIFICANDO });
  });
  it('pedido de atendente continua indo direto para a equipe, agora com aviso ao cliente', async () => {
    const a = ambienteIA([]), t = { ...tarefa, pergunta: 'Quero falar com um atendente', tema: 'procedimento' as const };
    expect(await orquestrarIA(t, limites, a.p)).toMatchObject({ estado: 'aguardando_apoio', motivo: 'HUMANO_SOLICITADO', texto: AVISO_HUMANO });
  });
  describe('a pronta de atendente do anúncio: ela assume a conversa', () => {
    const pronta = 'Olá, Grazing Table & Co, gostaria de falar com um atendente';
    const passar = () => chama('chamar_equipe', { motivo: 'cliente_pediu', o_que_falta: 'pediu atendente', mensagem_ao_cliente: 'Claro! Já deixei seu pedido de atendimento registrado. Nosso atendimento humano funciona de segunda a sexta.' });
    const rodar = async (pergunta: string, respostas: RespostaIADireta[], historico?: { autor: 'cliente' | 'humano' | 'ia'; texto: string }[]) => {
      const t = { ...tarefa, pergunta, tema: 'procedimento' as const }, a = ambienteIA(respostas, t);
      if (historico) a.p.contextoRecente = async () => historico;
      return { r: await orquestrarIA(t, limites, a.p), apoios: a.apoios, sobra: respostas.length };
    };
    it('o modelo tenta chamar a equipe, volta e se apresenta, sem abrir caso', async () => {
      const oi = 'Olá! Sou a Donatella, da Grazing. Me conta: o que você está procurando?';
      expect(await rodar(pronta, [passar(), fala(oi)])).toMatchObject({ r: { estado: 'rascunho', texto: oi }, apoios: [], sobra: 0 });
    });
    it('o modelo insiste: sai a apresentação padrão, sem abrir caso', async () => {
      expect(await rodar(pronta, [passar(), passar()])).toMatchObject({ r: { estado: 'rascunho', texto: TEXTO_ABERTURA_ANUNCIO }, apoios: [] });
      expect(conferir(TEXTO_ABERTURA_ANUNCIO, [], false)).toBeNull();
    });
    it('resposta que promete atendente sem chamar ninguém é recusada', async () => {
      const promete = () => fala('Claro! Já deixei seu pedido de atendimento registrado.');
      expect(await rodar(pronta, [promete(), fala('Oi! Sou a Donatella. O que você procura?')])).toMatchObject({ r: { texto: 'Oi! Sou a Donatella. O que você procura?' }, apoios: [] });
      expect(await rodar(pronta, [promete(), promete(), promete()])).toMatchObject({ r: { estado: 'rascunho', texto: TEXTO_ABERTURA_ANUNCIO }, apoios: [] });
    });
    it('com uma pergunta junto, ela responde à pergunta', async () => {
      const sim = 'Oi! Sou a Donatella. Me conta para quantas pessoas é o seu ano novo?';
      expect(await rodar(`${pronta}.\nVocês aceitam pedido para o ano novo?`, [passar(), fala(sim)])).toMatchObject({ r: { estado: 'rascunho', texto: sim }, apoios: [] });
    });
    it('quem já tinha pedido uma pessoa com as próprias palavras continua indo para a equipe', async () => {
      expect(await rodar(pronta, [passar()], [{ autor: 'cliente', texto: 'Quero falar com um atendente' }, { autor: 'ia', texto: 'Claro!' }, { autor: 'cliente', texto: pronta }])).toMatchObject({ r: { estado: 'aguardando_apoio', motivo: 'HUMANO_SOLICITADO' }, apoios: [{ motivo: 'HUMANO_SOLICITADO' }] });
    });
  });
  it('alergia continua indo para a equipe sem resposta do modelo', async () => {
    const a = ambienteIA([fala('não deveria responder')]), t = { ...tarefa, pergunta: 'Tenho alergia a nozes, posso comer?', tema: 'alergia' as const };
    expect(await orquestrarIA(t, limites, a.p)).toMatchObject({ estado: 'aguardando_apoio', motivo: 'REVISAO_HUMANA_OBRIGATORIA' });
  });
});

describe('ferramentas da conversa e o provedor', () => {
  it('toda ferramenta oferecida na conversa é aceita pelo provedor', async () => {
    const { ferramentasConhecidasIA } = await import('../../src/lib/atendimento/ia-provedor-comum');
    const { ferramentasConversa, CONSULTAS_CONVERSA } = await import('../../src/lib/atendimento/ia-conversa');
    const oferecidas = ferramentasConversa([...CONSULTAS_CONVERSA]).map(f => f.function.name);
    expect(oferecidas.filter(n => !ferramentasConhecidasIA.has(n))).toEqual([]);
    expect(oferecidas.length).toBeLessThanOrEqual(8);
  });
});
