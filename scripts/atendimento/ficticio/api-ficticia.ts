import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { ServicoDuvidas, type AtorDuvidas } from '../../../src/lib/atendimento/duvidas-aprendizagem';
import { validarConfiguracaoChamados, type ConfiguracaoChamados } from '../../../src/lib/atendimento/operacao-chamado-humano';
import { validarEntradaDuvidas, type EntradaDuvidas } from '../../../src/lib/atendimento/operacao-duvida-consultor';
import { criarExtensaoAgenteOperacional } from '../../../src/lib/atendimento/operacao-agente-http';
import { validarCondicoesEntrega, type ServicoAgenteOperacional } from '../../../src/lib/atendimento/operacao-agente';
import { estadoVenda, ORIENTACAO_COLETA_CORPORATIVA, pedidoOrcamento, type MotivoVendaEquipe } from '../../../src/lib/atendimento/encaminhamento-venda';
import { escolherCatalogo, fonteSiteOficial, fontesProdutosComerciais, podeSugerirProdutos, quantidadeComercial } from '../../../src/lib/atendimento/operacao-comercial';
import type { ProdutoHubLeitura } from '../../../src/lib/atendimento/operacao-hub-produtos';
import type { ProdutoComercial } from '../../../src/lib/atendimento/comercial-tipos';
import { SKILL_CONSULTORA_VENDAS } from '../../../src/lib/atendimento/skill-consultora-vendas';
import { cidadesDasRegras, REGRAS_GRAZING_PADRAO, type RegrasGrazingAgente } from '../../../src/lib/atendimento/regras-grazing';
import { SKILLS_AGENTE_PADRAO, TOM_AGENTE_PADRAO, PROMPT_CENTRAL_PADRAO, validarPromptCentralAgente, validarRegrasGrazingAgente, skillPermiteAgente, classificarNaConversa, temaPergunta, validarConfiguracaoAgente, validarSkillsAgente, validarTomAgente, type ConfiguracaoAgente, type ConfiguracaoSkillsAgente, type FerramentaSkillAgente, type TomAgente } from '../../../src/lib/atendimento/repositorio-agente-pg';
import { validarConfiguracaoFollowup, type ConfiguracaoFollowup } from '../../../src/lib/atendimento/operacao-followup';
import { statusErroOperacao } from '../../../src/lib/atendimento/operacao-status-erro';
import { resumirHistorico } from '../../../src/lib/atendimento/operacao-historico-cliente';
import { ETAPAS_QUADRO, type ChaveEtapaQuadro } from '../../../src/lib/atendimento/operacao-pipeline';
import { VALOR_EM_DINHEIRO, type FerramentaIA, type FonteIA, type TarefaIA, type TemaIA } from '../../../src/lib/atendimento/ia-orquestrador';
import { criarConversaIA, MODELOS_CONVERSA, type IaFicticia } from './conversa-ia';
import { FONTES_PARA_MODELO, selecionarFontesParaModelo } from '../../../src/lib/atendimento/conhecimento-relevancia';
import type { IdentidadeOperacao } from '../../../src/lib/atendimento/operacao-tipos';
import { CAPACIDADES_ATENDIMENTO } from '../../../src/lib/permissoes/atendimento';
import { RepositorioDuvidasMemoria } from './repositorio-duvidas-memoria';
import { criarDisparosFicticios } from './disparos-ficticios';
import { criarEmailFicticio } from './disparos-email-ficticios';
import { criarResultadosFicticios } from './resultados-ficticios';
import { saudacaoSimples } from '../../../src/lib/atendimento/mensagem-solta';
import { MOTIVOS_FALHA_IA, type FalhaSeguidaIA, type MotivoFalhaIA } from '../../../src/lib/atendimento/ia-falhas';
import { COLEGA_FICTICIO, EMPRESA_FICTICIA, EQUIPE_FICTICIA, FONTES_FICTICIAS, PRODUTOS_FICTICIOS, SITE_FICTICIO, USUARIO_FICTICIO, conversasFicticias, historicosFicticios, type ProdutoFicticio, type ConversaFicticia, type MensagemFicticia } from './dados-ficticios';

/** API do painel para o ambiente fictício local (npm run dev:ficticio).
 * Tudo fica em memória e some ao reiniciar. Não há banco, login do HUB, IA,
 * WhatsApp, WooCommerce nem rede: nenhuma rota abre conexão externa. A exceção é
 * opcional: com a chave de quem testa, /ficticio/conversa chama a Anthropic.
 * Conhecimento, dúvidas e condições de entrega usam as mesmas regras e as
 * mesmas rotas HTTP do servidor real. */
export type ApiFicticia = { atender(req: IncomingMessage, res: ServerResponse): Promise<boolean>; encerrar(): void };

const PREFIXO = '/api/atendimento/operacao';
const LIMITE_CORPO = 65536;
/** Lista de contatos e foto do e-mail passam do limite comum. */
const LIMITE_CORPO_DISPAROS = 1024 * 1024;
const hostLocal = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/;
const origemLocal = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/;
const POR_PAGINA = 30;
/** Mesma escolha de fonte por assunto da Donatella real. */
const FERRAMENTA_POR_TEMA: Partial<Record<TemaIA, FerramentaSkillAgente>> = { produto: 'search_products', preco: 'search_products', estoque: 'search_products', pedido: 'get_order', frete: 'delivery_conditions', agenda: 'available_slots' };
/** Valores que o painel envia no filtro de estado; vazio são as abertas. */
const ESTADOS_FILTRO: Record<string, ConversaFicticia['estado'][]> = { '': ['ia', 'humano', 'pausado'], ia: ['ia'], humano: ['humano'], pausado: ['pausado'], encerrada: ['encerrada'] };
const INDISPONIVEIS = ['/anexos', '/templates/salvar', '/templates/excluir', '/templates/sincronizar', '/contatos/criar', '/contatos/editar', '/contatos/iniciar-conversa', '/mensagens/tentar-novamente'];

const falha = (codigo: string): never => { throw Error(codigo); };
const normalizar = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
function enviar(res: ServerResponse, status: number, dados: unknown) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(dados)); }
function conferir(atual: number, pedida: unknown) { if (pedida !== atual) falha('OPERACAO_CONFLITO'); }
function texto(v: unknown, max: number, vazio = false): string { if (typeof v !== 'string' || v.length > max || (!vazio && !v.trim()) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)) falha('OPERACAO_ENTRADA_INVALIDA'); return v as string; }
function instanteIso(v: unknown) { const s = texto(v, 64); const t = Date.parse(s); if (!Number.isFinite(t)) falha('OPERACAO_ENTRADA_INVALIDA'); return new Date(t).toISOString(); }
async function lerCorpo(req: IncomingMessage, limite = LIMITE_CORPO): Promise<Record<string, unknown>> {
  if (!/^application\/json(?:;|$)/i.test(String(req.headers['content-type'] ?? ''))) falha('OPERACAO_JSON_INVALIDO');
  const partes: Buffer[] = []; let total = 0;
  for await (const parte of req) { const b = Buffer.from(parte as Buffer); total += b.length; if (total > limite) falha('OPERACAO_CORPO_GRANDE'); partes.push(b); }
  let valor: unknown; try { valor = JSON.parse(Buffer.concat(partes).toString('utf8')); } catch { falha('OPERACAO_JSON_INVALIDO'); }
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) falha('OPERACAO_ENTRADA_INVALIDA');
  return valor as Record<string, unknown>;
}

/** Catálogo local de quem testa, fora do projeto. Sem ele, valem os exemplos. */
export type CatalogoLocal = { site: string; produtos: ProdutoFicticio[] };

export async function criarApiFicticia(o: { agora?: () => Date; ia?: IaFicticia; catalogo?: CatalogoLocal } = {}): Promise<ApiFicticia> {
  const agora = o.agora ?? (() => new Date());
  const site = o.catalogo?.site ?? SITE_FICTICIO, catalogo = o.catalogo?.produtos ?? PRODUTOS_FICTICIOS;
  const csrf = randomUUID();
  const identidade: IdentidadeOperacao = { ...USUARIO_FICTICIO, sessaoVersao: 1, permissoes: Object.keys(CAPACIDADES_ATENDIMENTO), tipo: 'usuario' };
  const ator: AtorDuvidas = { id: identidade.id, empresaId: EMPRESA_FICTICIA, versaoSessao: 1 };
  const { conversas, mensagens } = conversasFicticias(agora());
  const disparosEmail = criarEmailFicticio(agora);
  const disparos = criarDisparosFicticios(agora, { envio: process.env.DONATELLA_FICTICIA_DISPAROS_ENVIO !== 'desligado' });
  const resultados = criarResultadosFicticios(agora);
  const sse = new Set<ServerResponse>();
  const avisar = (novaMensagem = false) => { for (const r of sse) r.write(`event: alteracao\ndata: ${JSON.stringify({ novaMensagem })}\n\n`); };
  const conversa = (id: unknown) => conversas.find(c => c.id === id) ?? falha('OPERACAO_CONVERSA_AUSENTE');

  const depsDuvidas: ConstructorParameters<typeof ServicoDuvidas>[0] = {
    repositorio: new RepositorioDuvidasMemoria(),
    autorizar: async (_tx, a, _permissao, escopo) => a.empresaId === EMPRESA_FICTICIA && escopo.empresaId === EMPRESA_FICTICIA && [identidade.id, 'donatella'].includes(a.id),
    contextoConversa: async (_tx, empresaId, conversaId) => {
      const c = conversas.find(v => v.id === conversaId);
      if (empresaId !== EMPRESA_FICTICIA || !c) return null;
      return { empresaId, conversaId, clienteId: c.contatoId, versao: c.versao, estado: c.estado === 'encerrada' ? 'encerrada' : 'aberta', autoridade: c.estado === 'ia' ? 'ia' : 'humano', janelaClienteAte: new Date(agora().getTime() + 20 * 3600000).toISOString(), revisaoRegras: 1 };
    },
    // A resposta aprovada de uma dúvida aparece na conversa como envio simulado.
    enfileirarResposta: async (_tx, _a, caso) => {
      const c = conversa(caso.conversaId), intencaoId = randomUUID();
      mensagens.push({ id: 'demo-msg-' + intencaoId, conversaId: c.id, autor: 'ia', autorId: 'donatella', autorNome: 'Donatella', conteudo: caso.respostaPreparada?.texto ?? '', tipo: 'text', estado: 'aceito_simulado', criadaEm: agora().toISOString(), anexoId: null, citadaId: null });
      c.pendentesResposta = 0; queueMicrotask(() => avisar(true));
      return { intencaoId };
    },
    agora,
  };
  const duvidas = new ServicoDuvidas(depsDuvidas);

  // Fontes de exemplo entram pelas mesmas regras do painel.
  const vigenteDe = new Date(agora().getTime() - 86400000).toISOString(), vigenteAte = new Date(agora().getTime() + 365 * 86400000).toISOString();
  for (const f of FONTES_FICTICIAS) {
    const c = await duvidas.cadastrarConhecimento(ator, { pergunta: f.pergunta, resposta: f.resposta, categoria: f.categoria, condicoes: '', vigenteDe, vigenteAte, responsavelId: identidade.id, origem: 'importacao' });
    if (f.aprovada) await duvidas.revisarConhecimento(ator, { id: c.id, revisao: c.revisao, decisao: 'aprovar', motivo: 'Fonte de exemplo do ambiente fictício.', minimizacaoRevisada: true, conflitosResolvidos: true });
  }
  await duvidas.solicitarApoio({ id: 'donatella', empresaId: EMPRESA_FICTICIA, versaoSessao: 1 }, { empresaId: EMPRESA_FICTICIA, conversaId: 'demo-conversa-rafael', versaoConversa: 1, mensagemOrigemId: 'demo-msg-rafael-3', pergunta: 'Vocês fazem versão sem lactose?', contextoFactual: '', dadosNecessarios: 'Confirmar se existe opção sem lactose e como o cliente pede.', fontes: [], motivo: 'fonte_insuficiente', equipeId: EQUIPE_FICTICIA.id, prioridade: 'normal', expiraEm: new Date(agora().getTime() + 2 * 86400000).toISOString() });
  // Mais dúvidas de exemplo para a aba Dúvidas: uma sobre data (31/12), uma com a
  // conversa já na equipe, uma antiga e uma respondida sem guardar. O caso só nasce
  // em conversa com a Donatella, então a conversa fica com ela só durante a criação.
  const donatella: AtorDuvidas = { id: 'donatella', empresaId: EMPRESA_FICTICIA, versaoSessao: 1 };
  const semear = async (dias: number, id: string, pergunta: string, mensagem: string, tema: string) => {
    const c = conversa('demo-conversa-' + id), estado = c.estado; c.estado = 'ia';
    try {
      const servico = dias ? new ServicoDuvidas({ ...depsDuvidas, agora: () => new Date(agora().getTime() - dias * 86400000) }) : duvidas;
      return await servico.solicitarApoio(donatella, { empresaId: EMPRESA_FICTICIA, conversaId: c.id, versaoConversa: c.versao, mensagemOrigemId: mensagem, pergunta, contextoFactual: `Tema: ${tema}. Motivo: PROVEDOR_SOLICITOU_APOIO. Contexto disponível no histórico da conversa.`, dadosNecessarios: 'Resposta humana conferida para este atendimento.', fontes: [], motivo: 'fonte_insuficiente', equipeId: EQUIPE_FICTICIA.id, prioridade: 'normal', expiraEm: new Date(agora().getTime() - dias * 86400000 + 2 * 86400000).toISOString() });
    } finally { c.estado = estado; }
  };
  // Rajada: as três mensagens da Carla pedem apoio uma depois da outra e viram uma dúvida só.
  for (const [i, [pergunta, tema]] of [['Olá bom dia Tem encomenda para o dia 31/12', 'procedimento'], ['Somos 12 pessoas', 'produto'], ['Vocês entregam em Moema?', 'frete']].entries()) {
    if (i) conversa('demo-conversa-carla').versao++;
    await semear(0, 'carla', pergunta, `demo-msg-carla-${i + 1}`, tema);
  }
  await semear(0, 'marina', 'É no centro. Dá para receber até as 11h?', 'demo-msg-marina-3', 'frete');
  await semear(3, 'bruno', 'Vocês aceitam vale-refeição?', 'demo-msg-bruno-1', 'procedimento');
  const notaFiscal = await semear(2, 'joana', 'Vocês emitem nota fiscal?', 'demo-msg-joana-1', 'procedimento');
  await duvidas.responder(ator, { casoId: notaFiscal.id, revisao: notaFiscal.revisao, mensagemId: 'demo-resposta-nota-fiscal', texto: 'Emitimos, sim! A nota fiscal de exemplo sai junto com o pedido; é só informar o documento na finalização do pedido no site.' });

  // Configuração da Donatella, com as validações reais.
  let configuracaoAgente: ConfiguracaoAgente = { modo: 'desligado', provedor: 'anthropic', modelo: 'claude-sonnet-4-5-20250929', maxTokens: 512, equipeApoio: EQUIPE_FICTICIA.id, limites: { maxChamadas: 2, custoPorChamadaCentavos: 50, maxCustoCentavos: 100, maxDuracaoMs: 30000, timeoutChamadaMs: 20000 }, custoCentavosDia: process.env.DONATELLA_FICTICIA_LIMITE_ACIMA_DO_TETO === '1' ? 3000 : 500, moedaOrcamento: 'USD', autoridadeAutomatica: false, grupoExterno: 'indisponivel' };
  validarConfiguracaoAgente(configuracaoAgente);
  let skills: ConfiguracaoSkillsAgente = structuredClone(SKILLS_AGENTE_PADRAO), tom: TomAgente = structuredClone(TOM_AGENTE_PADRAO), followup: ConfiguracaoFollowup = { habilitado: false, minutos: 60, texto: '' }, entrega = { texto: '', aprovada: false }, prompt = structuredClone(PROMPT_CENTRAL_PADRAO);
  let versaoAgente = 1, versaoSkills = 1, versaoTom = 1, versaoFollowup = 1, versaoEntrega = 1, versaoPrompt = 0;
  // Regras da Grazing: sem versão salva, vale a lista padrão, como no servidor.
  let regras: RegrasGrazingAgente = structuredClone(REGRAS_GRAZING_PADRAO), versaoRegras = 0;
  // Passagem para humano: telefones e template fictícios; os chamados abertos acompanham o estado das conversas.
  let chamadosCfg: ConfiguracaoChamados = { habilitado: false, modeloNome: '', telefones: { comercial: '', suporte: '', gestor: '' } }, versaoChamados = 0;
  const modelosChamado = [{ nome: 'chamado_donatella', categoria: 'UTILITY', variaveis: 3 }, { nome: 'ola', categoria: 'MARKETING', variaveis: 2 }].filter(m => m.variaveis === 0 || m.variaveis === 3);
  // Teto fictício do limite diário (o real vem da configuração privada do servidor).
  const TETO_DIA_FICTICIO = 1000;
  const reiniciaDiaUTC = () => { const d = agora(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1)).toISOString(); };
  /** Para ver o aviso de IA falhando no painel fictício: DONATELLA_FICTICIA_FALHA_IA=chave_recusada (ou outro motivo). */
  const falhaIAFicticia = (): FalhaSeguidaIA | null => {
    const motivo = process.env.DONATELLA_FICTICIA_FALHA_IA as MotivoFalhaIA | undefined;
    if (!motivo || !MOTIVOS_FALHA_IA.includes(motivo)) return null;
    const ultima = agora().getTime();
    return { motivo, provedor: 'anthropic', falhas: 3, desde: new Date(ultima - 3600000).toISOString(), ultimaEm: new Date(ultima).toISOString() };
  };
  const estadoAgente = () => ({ falhaIA: falhaIAFicticia(), ...configuracaoAgente, provedor: configuracaoAgente.provedor ?? 'anthropic', versao: versaoAgente, moedaOrcamento: 'USD', consumo: { moeda: 'USD' as const, reservaDiaCentavos: 0, totalReservadoCentavos: 0, limiteDiaCentavos: Math.min(configuracaoAgente.custoCentavosDia, TETO_DIA_FICTICIO), tetoDiaCentavos: TETO_DIA_FICTICIO, reiniciaDiaEm: reiniciaDiaUTC(), cobrancaConciliada: false as const }, inferenciaHabilitada: false, credenciais: { anthropic: false, woo: false, voz: false }, enviosReais: false, prontoParaLigar: false, pendencias: ['Ambiente fictício: a Donatella não chama a IA, não consulta o site e não envia mensagens.'], estadoEfetivo: 'desligada', enviosHumanosHabilitados: false, idioma: 'pt-BR', fusoHorario: 'America/Sao_Paulo', horario: null, controle: { habilitada: false, ativadaEm: null }, teste: { disponivel: true, pendencias: [], limiteTotalCentavos: 0, reservadoCentavos: 0 } });

  /** "Testar pergunta" sem IA: mostra o assunto e as fontes que a Donatella
   * receberia, seguindo a mesma escolha de fonte por assunto. */
  const produtoHubFicticio = (p: ProdutoFicticio): ProdutoHubLeitura => ({ id: p.id, nome: p.nome, especificacao: p.especificacao, sku: null, versao: '1', wooProdutoId: null, wooVariacaoId: null, consultadoEm: agora().toISOString() });
  const produtoComercialFicticio = (p: ProdutoFicticio): ProdutoComercial => {
    const consultadoEm = agora().toISOString();
    return { hubId: p.id, nome: p.nome, especificacao: p.especificacao, motivo: 'Informações do HUB: ' + p.especificacao, fonteHub: { id: p.id, versao: '1', consultadoEm }, vinculo: { estado: 'confirmado', motivo: null },
      oferta: { produtoId: catalogo.indexOf(p) + 1, variacaoId: null, sku: 'DEMO-' + p.slug.toUpperCase(), url: p.url ?? `${site}/produto/${p.slug}`, imagemUrl: null, tipo: 'simples', preco: { moeda: 'BRL', valor: p.preco, tipo: 'fixo' }, compravel: true, disponibilidade: 'à venda no site de exemplo', consultadoEm } };
  };

  const produtosFicticios = async (busca: string, composicoes: () => Promise<readonly string[]>): Promise<ProdutoComercial[]> => {
    const todos = catalogo.map(produtoHubFicticio);
    return (await escolherCatalogo(busca, async () => todos, composicoes)).map(({ produto, grupo }) => ({ ...produtoComercialFicticio(catalogo.find(f => f.id === produto.id)!), ...(grupo ? { grupo } : {}) }));
  };

  async function simularTeste(entrada: string) {
    // Cada linha conta como uma mensagem do cliente; a última é a que ela responde.
    const linhas = entrada.split('\n').map(l => l.trim()).filter(Boolean), pergunta = linhas.at(-1) ?? entrada.trim();
    let tema: TemaIA | null = null;
    let motivoEquipe: MotivoVendaEquipe | undefined, coletaCorporativa = false;
    linhas.forEach((linha, i) => { const c = classificarNaConversa(linha, tema, estadoVenda(linhas.slice(0, i))); tema = c.tema; motivoEquipe = c.motivoEquipe; coletaCorporativa = c.coletaCorporativa === true; });
    tema ??= temaPergunta(pergunta);
    const ferramenta = FERRAMENTA_POR_TEMA[tema];
    const base = { provedor: 'anthropic', modelo: 'simulacao-local', versao: versaoAgente, enviosReais: false, reservaCentavos: 0 };
    const conversaTexto = linhas.length > 1 ? ` Conversa de ${linhas.length} mensagens; respondendo à última.` : '';
    const aviso = `Simulação local: nenhuma IA foi chamada e nada foi enviado. Assunto identificado: ${tema}.${conversaTexto}`;
    const apoio = (motivo: string) => ({ ...base, estado: 'apoio', texto: `${aviso} ${motivo} A Donatella pediria apoio à equipe.`, motivo, fontes: [] });
    const jaComEquipe = !!motivoEquipe && estadoVenda(linhas.slice(0, -1)).motivo === motivoEquipe;
    const porQue: Record<MotivoVendaEquipe, string> = { PEDIDO_CORPORATIVO: 'Pedido corporativo vai para um atendente.', DIFICULDADE_NO_SITE: 'O cliente não conseguiu pedir pelo site: vai para um atendente.', ORCAMENTO: 'O cliente mandou os dados do orçamento: vai para um atendente.' };
    if (tema === 'alergia' || tema === 'excecao') return apoio(!motivoEquipe ? 'Este assunto é sempre tratado pela equipe.' : jaComEquipe ? 'A venda já está com a equipe.' : porQue[motivoEquipe]);
    if (!skillPermiteAgente(skills, tema, ferramenta ?? 'consultar_conhecimento') && !(tema === 'produto' && skillPermiteAgente(skills, 'produto', 'consultar_conhecimento'))) return apoio('A habilidade deste assunto está desligada em Habilidades.');
    if (coletaCorporativa) return { ...base, estado: 'concluido', texto: `${aviso} Pedido corporativo: ela pede os dados do evento numa mensagem só, e a próxima mensagem com eles vai para um atendente. Orientação que iria para o modelo:\n\n${ORIENTACAO_COLETA_CORPORATIVA.conteudo}`, fontes: [{ id: ORIENTACAO_COLETA_CORPORATIVA.id, versao: ORIENTACAO_COLETA_CORPORATIVA.versao }] };
    if (ferramenta === 'delivery_conditions') {
      if (!entrega.aprovada) return apoio('As condições de entrega ainda não foram aprovadas.');
      return { ...base, estado: 'concluido', texto: `${aviso} A Donatella usaria as condições de entrega aprovadas:\n\n${entrega.texto}`, fontes: [{ id: 'condicoes-entrega', versao: versaoEntrega }] };
    }
    if (ferramenta && ferramenta !== 'search_products') return apoio(`A resposta depende de consulta ao site (${ferramenta}), que o ambiente fictício não faz.`);
    // Mesmo caminho da agente: busca, teto de caracteres e, em produto, só o que não cita preço, estoque ou prazo.
    const conhecimentoPermitido = skillPermiteAgente(skills, tema, 'consultar_conhecimento');
    const relevantes = !ferramenta || tema === 'produto' && conhecimentoPermitido ? selecionarFontesParaModelo(await duvidas.consultarConhecimentoRelevante(ator, { empresaId: EMPRESA_FICTICIA, tema, pergunta, limite: FONTES_PARA_MODELO.maximo })) : [];
    const conhecimento = ferramenta ? relevantes.filter(f => !VALOR_EM_DINHEIRO.test(f.conteudo)) : relevantes;
    // Catálogo fictício pela mesma escolha do HUB e o mesmo texto de fonte da operação.
    const busca = linhas.slice(-5).join(' ').slice(-1000);
    const produtos = ferramenta ? await produtosFicticios(busca, async () => relevantes.map(f => f.conteudo)) : [];
    const composicao = produtos[0]?.grupo?.tipo === 'composicao' ? produtos[0].grupo : null;
    const tarefa: TarefaIA = { id: 'simulacao-local', atorId: identidade.id, empresaId: EMPRESA_FICTICIA, conversaId: 'ensaio-ficticio', clienteId: 'cliente-ficticio', versao: 1, mensagemOrigemId: 'ensaio-ficticio', pergunta, tema };
    const atuais = ferramenta ? [...fontesProdutosComerciais(tarefa, produtos, agora().getTime()), fonteSiteOficial(tarefa, site, agora().getTime())] : [];
    if (!atuais.length && !conhecimento.length) return apoio('Nenhuma fonte aprovada e vigente serve para a pergunta.');
    const quantidade = ferramenta ? quantidadeComercial(busca) : null;
    const vendas = skills.skills.find(s => s.habilitada && s.escopo.includes(tema!) && s.id === SKILL_CONSULTORA_VENDAS.id);
    const partes = [aviso];
    if (pedidoOrcamento(pergunta)) partes.push('Pedido de orçamento: ela solicita os dados, e a próxima mensagem com eles vai para um atendente.');
    if (quantidade) partes.push(`Quantidade entendida: ${quantidade} pessoas.`);
    if (composicao) partes.push(`Nenhuma opção única atende o grupo: ela sugere a composição de referência para ${composicao.pessoas} pessoas.`);
    else if (produtos[0]?.grupo) partes.push('Nenhuma opção exata para o grupo: ela sugere as mais próximas.');
    if (ferramenta) partes.push(produtos.length ? `Produtos do catálogo de exemplo que iriam para o modelo:\n${produtos.map((p, i) => `${i + 1}. ${p.grupo?.tipo === 'composicao' ? `${p.grupo.quantidade}× ` : ''}${p.nome} — ${p.oferta?.preco ? `R$ ${p.oferta.preco.valor.replace('.', ',')}` : 'sem preço'} — ${p.oferta?.url ?? 'sem link'}`).join('\n')}` : `Nenhum produto do catálogo de exemplo serve: ela indicaria o site, ${site}.`);
    if (conhecimento.length) partes.push(`${ferramenta ? 'Orientações do conhecimento' : 'Fontes aprovadas que iriam para o modelo'}, da mais para a menos relevante:\n${conhecimento.map((f, i) => `${i + 1}. ${f.pergunta.slice(0, 200)} — ${f.conteudo.slice(0, 300)}`).join('\n')}`);
    if (vendas) partes.push(`Habilidade ativa: ${vendas.nome}. Ela pergunta só o que falta (ocasião, pessoas, preferências), uma coisa por vez, sugere até três opções com nome, preço e link e orienta a fazer o pedido pelo site.`);
    const fontes = [...atuais, ...conhecimento];
    return { ...base, estado: 'concluido', texto: partes.join('\n\n').slice(0, 7900), fontes: fontes.map(f => ({ id: f.id, versao: f.versao })) };
  }

  // Conversa de teste: as mesmas fontes do simulador, agora entregues ao modelo.
  const conversaIA = criarConversaIA({
    ia: o.ia, catalogoLocal: !!o.catalogo, empresaId: EMPRESA_FICTICIA, atorId: identidade.id, maxTokens: configuracaoAgente.maxTokens, limites: configuracaoAgente.limites, modeloPadrao: () => configuracaoAgente.modelo, esforco: () => configuracaoAgente.esforco,
    configuracao: () => ({ skills, tom, prompt }),
    async conhecimento(t) {
      const fonte = (id: string, versao: number, fim: number, conteudo: string, titulo: string): FonteIA & { titulo: string } => ({ id, versao, empresaId: t.empresaId, clienteId: t.clienteId, tema: t.tema, origem: 'conhecimento', estado: 'aprovado', inicio: 0, fim, conteudo, titulo });
      // Mesma orientação fixa da operação para pedir os dados do evento corporativo.
      if (t.coletaCorporativa) return [fonte(ORIENTACAO_COLETA_CORPORATIVA.id, ORIENTACAO_COLETA_CORPORATIVA.versao, Date.now() + 60000, ORIENTACAO_COLETA_CORPORATIVA.conteudo, ORIENTACAO_COLETA_CORPORATIVA.titulo)];
      const fontes = selecionarFontesParaModelo(await duvidas.consultarConhecimentoRelevante(ator, { empresaId: EMPRESA_FICTICIA, tema: t.tema, pergunta: t.pergunta, limite: FONTES_PARA_MODELO.maximo })).map(f => fonte(f.id, f.versao, Date.parse(f.vigenteAte), f.conteudo, f.pergunta));
      // Mesma saudação da operação, para "oi" não depender de fonte cadastrada.
      if (t.tema === 'procedimento' && saudacaoSimples(t.pergunta)) fontes.push(fonte('donatella_saudacao_v1', 1, Date.now() + 60000, 'Olá! Sou a Donatella, assistente da Grazing Table & Co. Como posso ajudar você hoje?', 'Saudação'));
      return fontes;
    },
    async ferramenta(nome: FerramentaIA, t: TarefaIA, mensagensCliente: string[]) {
      const instante = Date.now();
      if (nome === 'search_products') {
        const busca = [...mensagensCliente.slice(-4).map(m => m.slice(0, 180)), t.pergunta].join(' ').slice(-1000);
        const produtos = await produtosFicticios(busca, async () => (await duvidas.consultarConhecimentoRelevante(ator, { empresaId: EMPRESA_FICTICIA, tema: t.tema, pergunta: t.pergunta, limite: FONTES_PARA_MODELO.maximo })).map(f => f.conteudo));
        return [...fontesProdutosComerciais(t, produtos, instante, podeSugerirProdutos(busca, produtos)).map((f, i) => ({ ...f, titulo: produtos[i].nome })), { ...fonteSiteOficial(t, site, instante), titulo: 'Site oficial' }];
      }
      if (nome === 'delivery_conditions' && entrega.aprovada) return [{ id: 'condicoes_entrega', versao: versaoEntrega, empresaId: t.empresaId, clienteId: t.clienteId, tema: t.tema, origem: 'ferramenta' as const, estado: 'aprovado' as const, inicio: instante, fim: instante + 60000, conteudo: entrega.texto, titulo: 'Condições de entrega' }];
      return [];
    },
  });

  // Dois chamados fictícios nas primeiras conversas com a Donatella; somem quando alguém assume.
  const inicioChamados = agora().getTime();
  const historicosLoja = historicosFicticios(agora());
  const historicoCliente = (id: string | null) => { const c = conversa(id); return { estado: c.telefone ? 'consultado' as const : 'sem_telefone' as const, ...resumirHistorico(historicosLoja[c.id] ?? []), parcial: false, conferidoEm: c.telefone ? agora().toISOString() : null }; };
  const chamadosAbertos = () => conversas.filter(c => c.estado === 'ia' && c.id !== 'demo-conversa-carla').slice(0, 2).map((c, i) => ({ id: '00000000-0000-4000-a000-00000000000' + (i + 1), conversaId: c.id, nome: c.nome, equipe: i === 0 ? 'comercial' as const : 'suporte' as const, motivo: i === 0 ? 'PEDIDO_CORPORATIVO' : 'SEM_FONTE_VIGENTE', resumo: i === 0 ? 'Pedido corporativo: “Preciso de um café da manhã para 40 pessoas na empresa dia 12”' : 'Dúvida sem resposta: “O pedido que chegou hoje veio sem os talheres, como resolvo?”', abertoEm: new Date(inicioChamados - (i === 0 ? 4 : 18) * 60000).toISOString(), avisos: [{ etapa: 'aviso' as const, destino: i === 0 ? 'comercial' as const : 'suporte' as const, estado: 'enfileirado' as const, em: new Date(inicioChamados - (i === 0 ? 4 : 18) * 60000).toISOString() }] }));
  // Dúvidas ao consultor: celular e template fictícios; uma dúvida de exemplo espera a resposta.
  let duvidasCfg: EntradaDuvidas = { habilitado: false, telefone: '', modeloNome: '', esperaMin: 10, diretoEquipe: ['revisao'] }, versaoDuvidas = 0, nomeDelegado: string | null = null;
  const modelosDuvida = [{ nome: 'chamado_donatella', categoria: 'UTILITY', variaveis: 3 }, { nome: 'duvida_donatella', categoria: 'UTILITY', variaveis: 3 }];
  // Dúvidas que a Donatella segura à espera do consultor: casos sem resposta, das
  // últimas 24 h, em conversas que continuam com ela.
  const duvidasAbertas = async () => (await duvidas.listarCasos(ator)).filter(c => !c.resposta && ['aguardando', 'esclarecimento'].includes(c.estado) && Date.parse(c.criadaEm) > agora().getTime() - 86400000 && conversas.some(v => v.id === c.conversaId && v.estado === 'ia')).map(c => ({ id: c.id, conversaId: c.conversaId, nome: conversa(c.conversaId).nome, resumo: `Não achei essa informação na base: “${c.pergunta}”`, criadaEm: c.criadaEm, equipeEm: new Date(Date.parse(c.criadaEm) + duvidasCfg.esperaMin * 60000).toISOString(), estado: 'enviada' as const }));
  // Na operação, a Donatella retoma o cliente com a resposta do consultor. Aqui a
  // retomada é simulada: a resposta aparece na conversa como mensagem dela.
  const duvidasPainel: ServicoDuvidas = Object.assign(Object.create(duvidas) as ServicoDuvidas, {
    async responder(a: AtorDuvidas, p: Parameters<ServicoDuvidas['responder']>[1]) {
      const r = await duvidas.responder(a, p), c = conversas.find(v => v.id === r.caso.conversaId);
      // Aqui não há IA: a mensagem só marca onde entraria a resposta redigida por ela.
      if (r.resultado === 'reservada' && c?.estado === 'ia') {
        mensagens.push({ id: 'demo-msg-retomada-' + randomUUID(), conversaId: c.id, autor: 'ia', autorId: 'donatella', autorNome: 'Donatella', conteudo: `[Simulação] No painel de verdade, a Donatella escreve esta mensagem com as palavras dela, usando a sua informação: “${p.texto}”`, tipo: 'text', estado: 'aceito_simulado', criadaEm: agora().toISOString(), anexoId: null, citadaId: null });
        c.pendentesResposta = 0; queueMicrotask(() => avisar(true));
      }
      return r;
    },
  });
  const agente = {
    duvidas: () => duvidasPainel,
    async estado() { return estadoAgente(); },
    // Com a chave do teste de conversa, os modelos daquela página ficam escolhíveis; o escolhido vira o padrão dela.
    async opcoes() {
      const ids = o.ia ? MODELOS_CONVERSA.map(m => m.id) : [configuracaoAgente.modelo], vazio = { configurado: false, disponivel: false, testado: false, modelos: [] };
      return { principal: 'anthropic', provedores: [
        { id: 'anthropic', nome: 'Anthropic', configurado: !!o.ia, disponivel: !!o.ia, testado: false, modelos: ids.map(id => ({ id, nome: id, disponivel: !!o.ia, testado: false })) },
        { id: 'google', nome: 'Google', ...vazio }, { id: 'openai', nome: 'OpenAI', ...vazio },
      ] };
    },
    async configurar(_i: IdentidadeOperacao, p: { conteudo: ConfiguracaoAgente; versao: number }) {
      conferir(versaoAgente, p.versao); validarConfiguracaoAgente(p.conteudo);
      if (p.conteudo.custoCentavosDia > TETO_DIA_FICTICIO) falha('AGENTE_CONFIGURACAO_NAO_AUTORIZADA');
      if ((p.conteudo.modo === 'automatico') !== (configuracaoAgente.modo === 'automatico')) falha('AGENTE_USE_CONTROLE_LIGAR_PAUSAR');
      configuracaoAgente = structuredClone(p.conteudo); return { versao: ++versaoAgente };
    },
    async controlar(_i: IdentidadeOperacao, p: { acao: string; versao: number }) {
      conferir(versaoAgente, p.versao);
      if (p.acao === 'ligar') falha('AGENTE_NAO_PRONTO_PARA_LIGAR');
      if (p.acao !== 'pausar') falha('AGENTE_CONTROLE_INVALIDO');
      return { versao: ++versaoAgente };
    },
    async reconciliar() { return { estado: 'nao_registrada', versao: null }; },
    async testar(_i: IdentidadeOperacao, p: { pergunta: string; versao: number }) { texto(p.pergunta, 2000); conferir(versaoAgente, p.versao); return simularTeste(p.pergunta); },
    async skills() { return { conteudo: structuredClone(skills), versao: versaoSkills, versaoAgente }; },
    async configurarSkills(_i: IdentidadeOperacao, p: { conteudo: ConfiguracaoSkillsAgente; versao: number }) { conferir(versaoSkills, p.versao); validarSkillsAgente(p.conteudo); skills = structuredClone(p.conteudo); return { versao: ++versaoSkills }; },
    async tom() { return { conteudo: structuredClone(tom), versao: versaoTom, versaoAgente }; },
    async configurarTom(_i: IdentidadeOperacao, p: { conteudo: TomAgente; versao: number }) { conferir(versaoTom, p.versao); validarTomAgente(p.conteudo); tom = structuredClone(p.conteudo); return { versao: ++versaoTom }; },
    async followup() { return { configuracao: { ...followup }, versao: versaoFollowup, origem: 'local' }; },
    async configurarFollowup(_i: IdentidadeOperacao, p: { conteudo: ConfiguracaoFollowup; versao: number }) { conferir(versaoFollowup, p.versao); validarConfiguracaoFollowup(p.conteudo); followup = { ...p.conteudo }; return { versao: ++versaoFollowup }; },
    async entrega() { return { versao: versaoEntrega, texto: entrega.texto, aprovada: entrega.aprovada }; },
    async promptCentral() { return { texto: prompt.texto, versao: versaoPrompt }; },
    async regrasGrazing() { return { texto: regras.texto, cidades: [...cidadesDasRegras(regras)], versao: versaoRegras, padrao: versaoRegras === 0 }; },
    async configurarRegrasGrazing(_i: IdentidadeOperacao, p: { texto: string; cidades?: string[]; versao: number }) { const novo: RegrasGrazingAgente = { texto: typeof p.texto === 'string' ? p.texto.trim() : p.texto, ...(p.cidades !== undefined ? { cidades: Array.isArray(p.cidades) ? p.cidades.map(c => typeof c === 'string' ? c.trim() : c) : p.cidades } : {}) }; validarRegrasGrazingAgente(novo); conferir(versaoRegras, p.versao); regras = novo; return { versao: ++versaoRegras }; },
    async configurarPromptCentral(_i: IdentidadeOperacao, p: { texto: string; versao: number }) { const novo = { texto: typeof p.texto === 'string' ? p.texto.trim() : p.texto }; validarPromptCentralAgente(novo); conferir(versaoPrompt, p.versao); prompt = novo; return { versao: ++versaoPrompt }; },
    async chamados() {
      const pendencias = [...(!chamadosCfg.modeloNome ? ['Escolha o template do aviso.'] : []), ...(!chamadosCfg.telefones.comercial ? ['Informe o celular do plantão Comercial.'] : []), ...(!chamadosCfg.telefones.suporte ? ['Informe o celular do plantão Suporte.'] : [])];
      return { configuracao: structuredClone(chamadosCfg), versao: versaoChamados, pronto: !pendencias.length, pendencias, modelos: modelosChamado, abertos: chamadosAbertos().length, avisos24h: 0, ultimoAvisoEm: null, ativo: true };
    },
    async configurarChamados(_i: IdentidadeOperacao, p: { conteudo: ConfiguracaoChamados; versao: number }) { conferir(versaoChamados, p.versao); validarConfiguracaoChamados(p.conteudo); if (p.conteudo.modeloNome && !modelosChamado.some(m => m.nome === p.conteudo.modeloNome)) falha('OPERACAO_CHAMADOS_MODELO_INVALIDO'); chamadosCfg = structuredClone(p.conteudo); return { versao: ++versaoChamados }; },
    async chamadosAbertos() { return { chamados: chamadosAbertos(), duvidas: await duvidasAbertas() }; },
    async duvidasConsultor() {
      const pendencias = [...(!duvidasCfg.telefone ? ['Informe o seu celular.'] : []), ...(!duvidasCfg.modeloNome ? ['Escolha o template da pergunta.'] : [])];
      return { configuracao: structuredClone(duvidasCfg), respondeEmNomeDe: nomeDelegado, versao: versaoDuvidas, pronto: !pendencias.length, pendencias, modelos: modelosDuvida, abertas: (await duvidasAbertas()).length, respondidas7d: 0, guardadas7d: 0, equipe7d: 0, ativo: true };
    },
    async configurarDuvidasConsultor(i: IdentidadeOperacao, p: { conteudo: EntradaDuvidas; versao: number }) { conferir(versaoDuvidas, p.versao); validarEntradaDuvidas(p.conteudo); if (p.conteudo.modeloNome && !modelosDuvida.some(m => m.nome === p.conteudo.modeloNome)) falha('OPERACAO_DUVIDAS_MODELO_INVALIDO'); duvidasCfg = structuredClone(p.conteudo); nomeDelegado = i.nome; return { versao: ++versaoDuvidas }; },
    async configurarEntrega(_i: IdentidadeOperacao, p: { texto: string; aprovada: boolean; versao: number }) { validarCondicoesEntrega(p); conferir(versaoEntrega, p.versao); entrega = { texto: p.texto.trim(), aprovada: p.aprovada }; return { versao: ++versaoEntrega }; },
  };
  const extensao = criarExtensaoAgenteOperacional(agente as unknown as ServicoAgenteOperacional, EMPRESA_FICTICIA);

  // Demais telas: estado simples em memória.
  let configuracao = { versao: 1, agente: { modo: 'desligado', modelo: configuracaoAgente.modelo }, horarios: { inicio: '08:00', fim: '18:00', dias: [1, 2, 3, 4, 5] }, automacoes: false, enviosReais: false };
  let atalhos: { versao: number; registros: { id: string; nome: string; texto: string }[] } = { versao: 1, registros: [{ id: randomUUID(), nome: 'saudacao', texto: 'Olá! Aqui é da equipe de atendimento. Como posso ajudar?' }] };
  const agenda: Record<string, unknown>[] = [];
  // Quadro do Pipeline com clientes fictícios. Pedidos e CNPJ são exemplos sem valor real.
  const etapasQuadro = ETAPAS_QUADRO.map(e => ({ id: e.id, chave: e.chave, titulo: e.titulo }));
  const dia = (d: number) => new Date(agora().getTime() + d * 86400000);
  const cardQuadro = (chave: ChaveEtapaQuadro, dados: { titulo: string; valor?: string; pedido?: string; status?: string; origem?: string; cliente: { nome: string; telefone?: string; email?: string; empresa?: string; cnpj?: string }; orcamento?: number; entrega?: number; desde: number; conversaId?: string; notas?: string; itens?: { nome: string; quantidade: number; opcoes?: { nome: string; valor: string }[] }[]; perdidoPorPrazo?: boolean }) => ({
    id: randomUUID() as string, etapaId: ETAPAS_QUADRO.find(e => e.chave === chave)!.id, chave, titulo: dados.titulo, valor: dados.valor ?? null, pedido: dados.pedido ?? null, pedidoUrl: dados.pedido ? `${SITE_FICTICIO}/wp-admin/post.php?post=${dados.pedido}&action=edit` : null, statusPedido: dados.status ?? null, origem: dados.origem ?? null,
    cliente: { nome: dados.cliente.nome, telefone: dados.cliente.telefone ?? null, email: dados.cliente.email ?? null, empresa: dados.cliente.empresa ?? null, cnpj: dados.cliente.cnpj ?? null },
    itens: (dados.itens ?? []).map(i => ({ nome: i.nome, quantidade: i.quantidade, opcoes: i.opcoes ?? [] })),
    orcamentoEm: dados.orcamento === undefined ? null : dia(dados.orcamento).toISOString(), entregaEm: dados.entrega === undefined ? null : dia(dados.entrega).toISOString().slice(0, 10), etapaDesde: dia(dados.desde).toISOString(), criadaEm: dia(Math.min(dados.desde, dados.orcamento ?? 0)).toISOString(), versao: 1, notas: dados.notas ?? '', conversaId: dados.conversaId ?? null, ficticia: true, perdidoPorPrazo: dados.perdidoPorPrazo ?? false,
  });
  const quadro = [
    cardQuadro('novo_lead', { titulo: 'Marina Exemplo', cliente: { nome: 'Marina Exemplo', telefone: '5500999990001' }, desde: 0, conversaId: 'demo-conversa-marina', notas: 'Pediu tábua para aniversário de 30 pessoas.' }),
    cardQuadro('novo_lead', { titulo: 'Joana Exemplo', cliente: { nome: 'Joana Exemplo', telefone: '5500999990005' }, desde: -4, conversaId: 'demo-conversa-joana' }),
    cardQuadro('orcamento', { titulo: 'Empresa Exemplo Ltda', valor: '1850.00', pedido: '90001', status: 'on-hold', origem: 'Lançado pela equipe', cliente: { nome: 'Carla Exemplo', telefone: '5500999990003', email: 'compras@empresa-exemplo.invalid', empresa: 'Empresa Exemplo Ltda', cnpj: '12345678000100' }, orcamento: -1, entrega: 8, desde: -1, conversaId: 'demo-conversa-carla', itens: [{ nome: 'Tábua de frios para 10 pessoas', quantidade: 2 }, { nome: 'Mini sanduíches - 20 un', quantidade: 3, opcoes: [{ nome: 'Sabor 1', valor: 'Caprese (vegetariano)' }, { nome: 'Sabor 2', valor: 'Salame e queijo minas' }] }, { nome: 'Pão de queijo - 80 un', quantidade: 1 }, { nome: 'Suco integral 200 ml - Laranja', quantidade: 15, opcoes: [{ nome: 'Sabor', valor: 'Laranja' }] }, { nome: 'Kit prato e garfo descartáveis (10 un)', quantidade: 3 }] }),
    cardQuadro('orcamento', { titulo: 'Rafael Exemplo', valor: '420.00', pedido: '90002', status: 'on-hold', origem: 'Lançado pela equipe', cliente: { nome: 'Rafael Exemplo', telefone: '5500999990002' }, orcamento: -5, entrega: 3, desde: -5, conversaId: 'demo-conversa-rafael', itens: [{ nome: 'Tábua de frios para 4 pessoas', quantidade: 1, opcoes: [{ nome: 'Queijos', valor: 'Brie, gouda e provolone' }] }] }),
    cardQuadro('orcamento', { titulo: 'Cliente sem WhatsApp', valor: '760.00', pedido: '90003', status: 'on-hold', origem: 'Lançado pela equipe', cliente: { nome: 'Pessoa Exemplo', email: 'pessoa@exemplo.invalid' }, orcamento: -2, entrega: 6, desde: -2, itens: [{ nome: 'Tábua de frios para 10 pessoas', quantidade: 1 }, { nome: 'Rolls de muçarela - 48 un', quantidade: 2, opcoes: [{ nome: 'Sabor', valor: 'Misto (metade cada sabor)' }] }] }),
    cardQuadro('orcamento', { titulo: 'Café corporativo Exemplo', valor: '2300.00', pedido: '90009', status: 'on-hold', origem: 'Lançado pela equipe', cliente: { nome: 'Contato Café Exemplo', telefone: '5500999990007', empresa: 'Escritório Café Exemplo' }, orcamento: -4, entrega: 1, desde: -4, itens: [{ nome: 'Café da manhã para 40 pessoas', quantidade: 1 }] }),
    cardQuadro('orcamento', { titulo: 'Aniversário Exemplo', valor: '540.00', pedido: '90010', status: 'on-hold', origem: 'Lançado pela equipe', cliente: { nome: 'Pessoa Aniversário Exemplo', telefone: '5500999990008' }, orcamento: -6, entrega: 0, desde: -6, itens: [{ nome: 'Tábua de frios para 10 pessoas', quantidade: 1 }] }),
    cardQuadro('pago', { titulo: 'Bruno Exemplo', valor: '389.90', pedido: '90004', status: 'processing', origem: 'Google Ads', cliente: { nome: 'Bruno Exemplo', telefone: '5500999990004' }, orcamento: -3, entrega: 2, desde: -1, conversaId: 'demo-conversa-bruno', itens: [{ nome: 'Cesta de pães e crackers', quantidade: 1 }] }),
    cardQuadro('impresso', { titulo: 'Escritório Exemplo', valor: '640.00', pedido: '90005', status: 'em-producao', origem: 'Lançado pela equipe', cliente: { nome: 'Contato Exemplo', empresa: 'Escritório Exemplo', cnpj: '98765432000100' }, orcamento: -6, entrega: 1, desde: 0, itens: [{ nome: 'Tábua de frios para 10 pessoas', quantidade: 2 }, { nome: 'Espetinhos - 48 un', quantidade: 1 }] }),
    cardQuadro('entregue', { titulo: 'Festa Exemplo', valor: '299.00', pedido: '90006', status: 'retirado-entrega', origem: 'Instagram', cliente: { nome: 'Pessoa Festa Exemplo' }, orcamento: -9, entrega: -1, desde: -1, itens: [{ nome: 'Tábua de frios para 4 pessoas', quantidade: 1 }] }),
    cardQuadro('perdido', { titulo: 'Evento Exemplo', valor: '1240.00', pedido: '90008', status: 'on-hold', origem: 'Lançado pela equipe', cliente: { nome: 'Organizadora Exemplo', telefone: '5500999990006' }, orcamento: -10, entrega: -2, desde: -1, conversaId: 'demo-conversa-evento', perdidoPorPrazo: true, itens: [{ nome: 'Mini sanduíches - 20 un', quantidade: 4 }] }),
    cardQuadro('perdido', { titulo: 'Loja Exemplo', valor: '980.00', pedido: '90007', status: 'negado', origem: 'Lançado pela equipe', cliente: { nome: 'Gerente Exemplo', empresa: 'Loja Exemplo' }, orcamento: -12, desde: -6, itens: [{ nome: 'Tábua de frios para 10 pessoas', quantidade: 3 }] }),
  ];
  const card = (id: unknown) => quadro.find(c => c.id === id) ?? falha('OPERACAO_NEGOCIO_AUSENTE');
  const envios = new Map<string, { id: string; estado: string }>();

  const lembreteDTO = (l: ConversaFicticia['lembrete']) => { if (!l) return null; const conferidoEm = agora().toISOString(); return { ...l, conferidoEm, atrasado: Date.parse(l.agendadoPara) <= Date.parse(conferidoEm) }; };
  const ultima = (id: string) => mensagens.filter(m => m.conversaId === id && !m.evento).at(-1);
  const conversaDTO = (c: ConversaFicticia) => { const u = ultima(c.id); return { id: c.id, contatoId: c.contatoId, nome: c.nome, telefone: c.telefone, descricao: '', classificacao: c.classificacao, canal: c.canal, estado: c.estado, ultimaMensagem: u?.conteudo?.slice(0, 280) ?? null, ultimaMensagemTipo: u?.tipo ?? null, pendentesResposta: c.pendentesResposta, naoLidas: c.naoLidas, responsavelId: c.responsavelId, equipeId: c.equipeId, tags: c.tags, versao: c.versao, ultimaMensagemEm: u?.criadaEm ?? null, janelaRespostaAberta: c.estado !== 'encerrada', ficticia: true, somenteLeitura: false, lembrete: lembreteDTO(c.lembrete) }; };
  const contatoDTO = (c: ConversaFicticia) => ({ id: c.contatoId, nome: c.nome, telefone: c.telefone, email: null, tags: c.tags, hubClienteId: null, descricao: '', classificacao: c.classificacao, notas: '', versao: 1, conversaId: c.id, canal: c.canal });
  const citacao = (id: string | null) => { const m = id ? mensagens.find(v => v.id === id) : undefined; return m ? { id: m.id, autor: m.autor, autorId: m.autorId, autorNome: m.autorNome, conteudo: m.conteudo?.slice(0, 1600) ?? null, tipo: m.tipo } : null; };
  const mensagemDTO = (m: MensagemFicticia) => ({ ...m, falhaCodigo: null, intencaoId: null, podeTentarNovamente: false, citada: citacao(m.citadaId), podeResponder: !m.evento });
  const recentes = () => [...conversas].sort((a, b) => (ultima(b.id)?.criadaEm ?? '').localeCompare(ultima(a.id)?.criadaEm ?? ''));
  const pagina = (u: URL) => { const n = Number(u.searchParams.get('pagina') ?? 0); if (!Number.isSafeInteger(n) || n < 0) falha('OPERACAO_ENTRADA_INVALIDA'); return n; };

  function listarConversas(u: URL) {
    const n = pagina(u), busca = normalizar(u.searchParams.get('busca') ?? '').trim(), estados = ESTADOS_FILTRO[u.searchParams.get('estado') ?? ''] ?? falha('OPERACAO_ENTRADA_INVALIDA'), canal = u.searchParams.get('canal');
    const filtradas = recentes().filter(c => estados.includes(c.estado) && (!canal || c.canal === canal) && (!busca || normalizar(`${c.nome} ${c.telefone ?? ''} ${ultima(c.id)?.conteudo ?? ''}`).includes(busca)));
    const conta = (e: ConversaFicticia['estado']) => conversas.filter(c => c.estado === e).length;
    const futuros = conversas.map(c => c.lembrete?.agendadoPara).filter((s): s is string => !!s).sort();
    return { registros: filtradas.slice(n * POR_PAGINA, (n + 1) * POR_PAGINA).map(conversaDTO), mais: filtradas.length > (n + 1) * POR_PAGINA, pagina: n, contagens: { total: conta('ia') + conta('humano') + conta('pausado'), ia: conta('ia'), humano: conta('humano'), pausado: conta('pausado'), encerrada: conta('encerrada'), pendentesResposta: conversas.reduce((s, c) => s + c.pendentesResposta, 0), conversasPendentes: conversas.filter(c => c.pendentesResposta > 0).length }, contagensConferidasEm: agora().toISOString(), proximoLembreteEm: futuros[0] ?? null };
  }
  function historico(u: URL) {
    const c = conversa(u.searchParams.get('conversaId')), antes = u.searchParams.get('antes'), antesId = u.searchParams.get('id') ?? '';
    const todas = mensagens.filter(m => m.conversaId === c.id && (!antes || m.criadaEm < antes || m.criadaEm === antes && m.id < antesId)).sort((a, b) => a.criadaEm.localeCompare(b.criadaEm) || a.id.localeCompare(b.id));
    const registros = todas.slice(-50), primeira = registros[0];
    return { conversa: conversaDTO(c), notas: c.notas, proxima: todas.length > registros.length && primeira ? { antes: primeira.criadaEm, id: primeira.id } : null, registros: registros.map(mensagemDTO) };
  }
  function acao(c: ConversaFicticia, p: Record<string, unknown>) {
    conferir(c.versao, p.versao);
    const evento = (tipo: 'encerramento' | 'reabertura') => mensagens.push({ evento: tipo, id: 'demo-evento-' + randomUUID(), conversaId: c.id, autor: 'humano', autorId: identidade.id, autorNome: identidade.nome, conteudo: null, tipo: 'evento', estado: 'registrado', criadaEm: agora().toISOString(), anexoId: null, citadaId: null });
    switch (p.acao) {
      case 'assumir': c.responsavelId = identidade.id; if (c.estado !== 'encerrada') c.estado = 'humano'; break;
      case 'transferir': c.responsavelId = p.responsavelId == null ? null : texto(p.responsavelId, 128); c.equipeId = p.equipeId === undefined ? c.equipeId : p.equipeId === null ? null : texto(p.equipeId, 128); break;
      case 'encerrar': c.estado = 'encerrada'; c.pendentesResposta = 0; evento('encerramento'); break;
      case 'reabrir': c.estado = 'humano'; evento('reabertura'); break;
      case 'nota': c.notas.push({ id: randomUUID(), autorId: identidade.id, texto: texto(p.texto, 8000), criadaEm: agora().toISOString() }); break;
      case 'etiquetas': if (!Array.isArray(p.tags) || p.tags.length > 30) falha('OPERACAO_ENTRADA_INVALIDA'); c.tags = (p.tags as unknown[]).map(t => texto(t, 60)); break;
      case 'pausar': c.estado = 'pausado'; break;
      case 'ia': c.estado = 'ia'; break;
      default: falha('OPERACAO_ENTRADA_INVALIDA');
    }
    return { versao: ++c.versao };
  }
  function enviarMensagem(p: Record<string, unknown>) {
    const chave = texto(p.idempotencia, 128), anterior = envios.get(chave); if (anterior) return anterior;
    if (p.tipo !== 'text') falha('FICTICIO_RECURSO_INDISPONIVEL');
    const c = conversa(p.conversaId); if (c.estado === 'encerrada') falha('OPERACAO_JANELA_FECHADA');
    const citadaId = p.citadaId === undefined ? null : texto(p.citadaId, 128); if (citadaId && !mensagens.some(m => m.id === citadaId && m.conversaId === c.id)) falha('OPERACAO_CITACAO_INDISPONIVEL');
    const m: MensagemFicticia = { id: 'demo-msg-' + randomUUID(), conversaId: c.id, autor: 'humano', autorId: identidade.id, autorNome: identidade.nome, conteudo: texto(p.texto, 4096), tipo: 'text', estado: 'aceito_simulado', criadaEm: agora().toISOString(), anexoId: null, citadaId };
    mensagens.push(m); c.pendentesResposta = 0; c.naoLidas = 0;
    const r = { id: m.id, estado: m.estado }; envios.set(chave, r); return r;
  }
  function lembrete(c: ConversaFicticia, p: Record<string, unknown>) {
    const atual = c.lembrete;
    if (p.acao === 'agendar') { if (atual) falha('OPERACAO_CONFLITO'); c.lembrete = { id: randomUUID(), agendadoPara: instanteIso(p.agendadoPara), descricao: p.descricao === undefined ? '' : texto(p.descricao, 1000, true), versao: 1, criadoPorId: identidade.id, criadoPorNome: identidade.nome }; }
    else {
      if (!atual || p.lembreteId !== atual.id) falha('OPERACAO_CONFLITO'); conferir(atual!.versao, p.versao);
      if (p.acao === 'reagendar' || p.acao === 'atualizar') c.lembrete = { ...atual!, agendadoPara: p.agendadoPara === undefined ? atual!.agendadoPara : instanteIso(p.agendadoPara), descricao: p.descricao === undefined ? atual!.descricao : texto(p.descricao, 1000, true), versao: atual!.versao + 1 };
      else if (p.acao === 'concluir' || p.acao === 'cancelar') c.lembrete = null;
      else falha('OPERACAO_ENTRADA_INVALIDA');
    }
    return { lembrete: lembreteDTO(c.lembrete) };
  }
  function salvarAtalho(p: Record<string, unknown>) {
    conferir(atalhos.versao, p.versao);
    const nome = texto(p.nome, 50), conteudo = texto(p.texto, 4096); if (!/^[a-z0-9][a-z0-9_-]{0,49}$/.test(nome)) falha('OPERACAO_ENTRADA_INVALIDA');
    if (atalhos.registros.some(a => a.nome === nome && a.id !== p.id)) falha('OPERACAO_ATALHO_NOME_CONFLITO');
    const atalho = { id: p.id === undefined ? randomUUID() : texto(p.id, 36), nome, texto: conteudo };
    if (p.id !== undefined && !atalhos.registros.some(a => a.id === p.id)) falha('OPERACAO_ATALHO_AUSENTE');
    atalhos = { versao: atalhos.versao + 1, registros: [...atalhos.registros.filter(a => a.id !== atalho.id), atalho] };
    return { versao: atalhos.versao, atalho };
  }
  function salvarItem(lista: Record<string, unknown>[], p: Record<string, unknown>) {
    const id = texto(p.id, 128), i = lista.findIndex(v => v.id === id);
    if (i >= 0) conferir(Number(lista[i].versao), p.versao);
    const { idempotencia: _idempotencia, ...dados } = p;
    const item = { ...dados, versao: (i >= 0 ? Number(lista[i].versao) : 0) + 1, ficticia: true };
    if (i >= 0) lista[i] = item; else lista.push(item);
    return { versao: item.versao };
  }

  // Notificações de pedido fictícias: templates e disparos de exemplo, sem Woo nem Meta.
  const modelosPedido = [
    { id: 'ficticio-pedido-confirmado', nome: 'pedido_confirmado_ficticio', idioma: 'pt_BR', categoria: 'UTILITY', cabecalho: null, corpo: 'Olá {{1}}! Recebemos o seu pedido {{2}} e o pagamento foi confirmado. Avisaremos quando ele sair para entrega.', rodape: null, variaveis: ['1', '2'], posicoes: 2, suportado: true },
    { id: 'ficticio-saiu-entrega', nome: 'saiu_entrega_ficticio', idioma: 'pt_BR', categoria: 'UTILITY', cabecalho: 'Olá {{1}}, seu pedido está a caminho!', corpo: 'O pedido {{1}} saiu para entrega e chega em breve.', rodape: null, variaveis: ['header:1', '1'], posicoes: 2, suportado: true },
    { id: 'ficticio-pedido-entregue', nome: 'pedido_entregue_ficticio', idioma: 'pt_BR', categoria: 'UTILITY', cabecalho: null, corpo: 'Olá {{1}}! O pedido {{2}} foi entregue. Bom apetite!', rodape: null, variaveis: ['1', '2'], posicoes: 2, suportado: true },
    { id: 'ficticio-pedido-marketing', nome: 'pedido_feito_ficticio', idioma: 'pt_BR', categoria: 'MARKETING', cabecalho: null, corpo: 'Oba, {{1}}! Seu pedido foi feito.', rodape: null, variaveis: ['1'], posicoes: 1, suportado: true },
  ];
  type TipoPedidoFicticio = 'pedido_pago' | 'saiu_entrega' | 'pedido_entregue';
  const regrasPedido: Record<TipoPedidoFicticio, { tipo: TipoPedidoFicticio; ativa: boolean; modeloId: string | null; camposVariaveis: string[]; versao: number; atualizadaEm: string | null; integra: boolean }> = {
    pedido_pago: { tipo: 'pedido_pago', ativa: false, modeloId: null, camposVariaveis: [], versao: 0, atualizadaEm: null, integra: true },
    saiu_entrega: { tipo: 'saiu_entrega', ativa: true, modeloId: 'ficticio-saiu-entrega', camposVariaveis: ['billing.first_name', 'id'], versao: 1, atualizadaEm: agora().toISOString(), integra: true },
    pedido_entregue: { tipo: 'pedido_entregue', ativa: false, modeloId: null, camposVariaveis: [], versao: 0, atualizadaEm: null, integra: true },
  };
  const execucoesPedido = [
    { id: 'f0000001-0000-4000-a000-000000000001', pedido: '90001', tipo: 'saiu_entrega', estado: 'enfileirada', codigo: 'ENFILEIRADA', criadaEm: agora().toISOString(), enfileiradaEm: agora().toISOString(), conversaId: null, mensagemEstado: 'entregue' },
    { id: 'f0000001-0000-4000-a000-000000000002', pedido: '90002', tipo: 'saiu_entrega', estado: 'cancelada', codigo: 'RETIRADA_NA_LOJA', criadaEm: agora().toISOString(), enfileiradaEm: null, conversaId: null, mensagemEstado: null },
    { id: 'f0000001-0000-4000-a000-000000000003', pedido: '90003', tipo: 'pedido_entregue', estado: 'cancelada', codigo: 'ENTREGA_FORA_DE_HOJE_OU_ONTEM', criadaEm: agora().toISOString(), enfileiradaEm: null, conversaId: null, mensagemEstado: null },
  ];
  function configurarRegraPedido(p: Record<string, unknown>) {
    const tipo = p.tipo === 'pedido_pago' || p.tipo === 'saiu_entrega' || p.tipo === 'pedido_entregue' ? p.tipo : falha('WOO_REGRA_PAINEL_INVALIDA'), r = regrasPedido[tipo];
    conferir(r.versao, p.versao);
    const m = modelosPedido.find(v => v.id === p.modeloId) ?? falha('WOO_MODELO_NAO_APROVADO');
    if (!Array.isArray(p.camposVariaveis) || p.camposVariaveis.length !== m.posicoes || p.camposVariaveis.some(c => c !== 'billing.first_name' && c !== 'id') || typeof p.ativa !== 'boolean') falha('WOO_MAPA_VARIAVEL_INVALIDO');
    regrasPedido[tipo] = { ...r, ativa: p.ativa as boolean, modeloId: m.id, camposVariaveis: p.camposVariaveis as string[], versao: r.versao + 1, atualizadaEm: agora().toISOString() };
    return { tipo, versao: r.versao + 1 };
  }

  async function rotas(metodo: string, path: string, u: URL, p: Record<string, unknown> | undefined): Promise<unknown> {
    const corpo = p ?? {};
    if (path === '/disparos/email' || path.startsWith('/disparos/email/')) return disparosEmail.rota(metodo, path, u, corpo);
    if (path === '/disparos' || path.startsWith('/disparos/')) return disparos.rota(metodo, path, u, corpo);
    if (metodo === 'GET') {
      if (path === '/ficticio/conversa') return conversaIA.estado();
      if (path === '/sessao') return { usuario: { id: identidade.id, nome: identidade.nome, perfilId: identidade.perfilId, permissoes: identidade.permissoes }, csrf, modo: 'homologacao', escritasReais: false };
      if (path === '/status') return { modo: 'homologacao', enviosReais: false, receptor: 'ficticio', fila: { pendentes: 0, incertos: 0, falhas: 0 }, backup: { ultimoSucessoEm: null, falha: 'AMBIENTE_FICTICIO' }, agente: { modo: configuracaoAgente.modo, modelo: configuracaoAgente.modelo, disponivel: false, falha: falhaIAFicticia() }, woocommerce: null, meta: null, atualizadoEm: agora().toISOString(), importadoEm: null };
      if (path === '/configuracao') return configuracao;
      if (path === '/conversas') return listarConversas(u);
      if (path === '/historico') return historico(u);
      if (path === '/rascunho') return { ...conversa(u.searchParams.get('conversaId')).rascunho };
      if (path === '/contatos') { const n = pagina(u), busca = normalizar(u.searchParams.get('busca') ?? '').trim(), lista = recentes().filter(c => !busca || normalizar(c.nome).includes(busca)); return { registros: lista.slice(n * POR_PAGINA, (n + 1) * POR_PAGINA).map(contatoDTO), mais: lista.length > (n + 1) * POR_PAGINA, pagina: n }; }
      if (path === '/contato') { const c = conversas.find(v => v.contatoId === u.searchParams.get('id')) ?? falha('OPERACAO_CONTATO_AUSENTE'); return { contato: contatoDTO(c) }; }
      if (path === '/equipe') return { usuarios: [{ id: identidade.id, nome: identidade.nome }, COLEGA_FICTICIO], equipes: [EQUIPE_FICTICIA] };
      if (path === '/modelos') return { registros: [] };
      if (path === '/automacoes/pedidos') return { regras: Object.values(regrasPedido), modelos: modelosPedido, execucoes: execucoesPedido };
      if (path === '/agenda') return { registros: agenda };
      if (path === '/resultados') return resultados.painel(u);
      if (path === '/pipeline/quadro') return { etapas: etapasQuadro, cards: quadro, limite: 500, mais: false, atualizadoEm: agora().toISOString() };
      if (path === '/atividades') return { pagina: pagina(u), mais: false, todos: true, usuarios: [{ id: identidade.id, nome: identidade.nome }, COLEGA_FICTICIO], registros: [] };
      if (path === '/atalhos') return atalhos;
      if (path === '/comercial/status') return { estado: 'nao_configurado', ultimoSucessoEm: null, ultimaTentativaEm: null, vinculosPendentes: 0, produtosVinculados: 0, detalhe: 'Ambiente fictício: catálogo e pedidos do site não são consultados.' };
      if (path === '/comercial/produtos') return { produtos: [], consultadoEm: agora().toISOString(), avisos: ['Ambiente fictício: o catálogo do site não é consultado.'], mais: false };
      if (path === '/comercial/historico') return historicoCliente(u.searchParams.get('conversaId'));
      if (path === '/comercial/pedidos') {
        const numero = (u.searchParams.get('numero') ?? '').replace(/^#/, ''), em = agora().toISOString();
        const achados = historicoCliente(u.searchParams.get('conversaId')).pedidos.filter(p => p.numero === numero);
        if (!achados.length) return { estado: 'verificacao_necessaria', pedidos: [], consultadoEm: null, mensagem: 'Não foi possível confirmar um pedido do site para este contato. Peça apoio à equipe. Pedidos de outros canais podem existir.' };
        return { estado: 'consultado', pedidos: achados.map(p => ({ numero: p.numero, data: p.data, status: { codigo: p.status, rotulo: p.status, interpretacao: null }, itens: p.itens, modalidadeEntrega: 'nao_informada', agendamento: p.agendamento, rastreio: null, consultadoEm: em })), consultadoEm: em, mensagem: null };
      }
      if (path === '/mensagens/estado') { const m = mensagens.find(v => v.id === u.searchParams.get('mensagemId') && v.conversaId === u.searchParams.get('conversaId')) ?? falha('OPERACAO_MENSAGEM_AUSENTE'); return { mensagemId: m.id, intencaoId: null, estado: m.estado, falhaCodigo: null, podeTentarNovamente: false }; }
      return undefined;
    }
    const rotaConversa = /^\/conversa\/([^/]+)\/(leitura|abertura|acao|lembrete)$/.exec(path);
    if (metodo === 'POST' && rotaConversa) {
      const c = conversa(decodeURIComponent(rotaConversa[1]));
      if (rotaConversa[2] === 'leitura') { c.naoLidas = 0; return { naoLidas: 0, pendentesResposta: c.pendentesResposta }; }
      if (rotaConversa[2] === 'abertura') return { aberta: true };
      if (rotaConversa[2] === 'acao') return acao(c, corpo);
      return lembrete(c, corpo);
    }
    if (metodo === 'POST' && path === '/ficticio/conversa') return conversaIA.responder({ conversaId: corpo.conversaId, texto: corpo.texto, modelo: corpo.modelo });
    if (metodo === 'POST' && path === '/mensagens/envio') return enviarMensagem(corpo);
    if (metodo === 'PUT' && path === '/rascunho') { const c = conversa(corpo.conversaId); conferir(c.rascunho.versao, corpo.versao); c.rascunho = { texto: texto(corpo.texto, 4096, true), versao: c.rascunho.versao + 1 }; return { ...c.rascunho }; }
    if (metodo === 'PUT' && path === '/configuracao') { conferir(configuracao.versao, corpo.versao); if (corpo.enviosReais !== false || corpo.automacoes !== false) falha('FICTICIO_ENVIOS_REAIS_INVALIDOS'); const { idempotencia: _idempotencia, ...dados } = corpo; configuracao = { ...(dados as typeof configuracao), versao: configuracao.versao + 1 }; return { versao: configuracao.versao }; }
    if (metodo === 'PUT' && path === '/agenda') return salvarItem(agenda, corpo);
    if (metodo === 'POST' && path === '/pipeline/mover') { const c = card(corpo.id), e = ETAPAS_QUADRO.find(v => v.id === corpo.etapaId) ?? falha('OPERACAO_ETAPA_INVALIDA'); conferir(c.versao, corpo.versao); if (c.etapaId !== e.id) Object.assign(c, { etapaId: e.id, chave: e.chave, etapaDesde: agora().toISOString(), versao: c.versao + 1 }); return { id: c.id, versao: c.versao }; }
    if (metodo === 'POST' && path === '/pipeline/editar') { const c = card(corpo.id); conferir(c.versao, corpo.versao); const valor = corpo.valor === null ? null : texto(corpo.valor, 16); if (valor !== null && !/^\d{1,13}(?:[.,]\d{1,2})?$/.test(valor)) falha('OPERACAO_VALOR_INVALIDO'); Object.assign(c, { titulo: texto(corpo.titulo, 200), notas: texto(corpo.notas, 8000, true), valor: c.pedido ? c.valor : valor === null ? null : Number(valor.replace(',', '.')).toFixed(2), versao: c.versao + 1 }); return { id: c.id, versao: c.versao }; }
    if (metodo === 'POST' && path === '/pipeline/criar') { const v = conversa(corpo.conversaId), aberto = quadro.find(c => c.conversaId === v.id && ['novo_lead', 'orcamento', 'pago', 'impresso'].includes(c.chave)); if (aberto) return { id: aberto.id, versao: aberto.versao, existente: true }; const novo = { ...cardQuadro('novo_lead', { titulo: v.nome, cliente: { nome: v.nome, telefone: v.telefone ?? undefined }, desde: 0, conversaId: v.id }), id: texto(corpo.id, 64) }; quadro.unshift(novo); return { id: novo.id, versao: 1, existente: false }; }
    if (metodo === 'POST' && path === '/atalhos/salvar') return salvarAtalho(corpo);
    if (metodo === 'POST' && path === '/automacoes/pedidos/configurar') return configurarRegraPedido(corpo);
    if (metodo === 'POST' && path === '/atalhos/excluir') { conferir(atalhos.versao, corpo.versao); if (!atalhos.registros.some(a => a.id === corpo.id)) falha('OPERACAO_ATALHO_AUSENTE'); atalhos = { versao: atalhos.versao + 1, registros: atalhos.registros.filter(a => a.id !== corpo.id) }; return { versao: atalhos.versao, id: corpo.id }; }
    if (INDISPONIVEIS.includes(path)) falha('FICTICIO_RECURSO_INDISPONIVEL');
    return undefined;
  }

  return {
    async atender(req, res) {
      let u: URL; try { u = new URL(req.url ?? '/', 'http://127.0.0.1'); } catch { return false; }
      if (!u.pathname.startsWith(PREFIXO + '/')) return false;
      if (!hostLocal.test(req.headers.host ?? '')) { enviar(res, 421, { erro: 'HOST_RECUSADO' }); return true; }
      const metodo = req.method ?? 'GET', path = u.pathname.slice(PREFIXO.length);
      try {
        if (path === '/eventos' && metodo === 'GET') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          res.write(': ambiente ficticio\n\n'); sse.add(res);
          const pulso = setInterval(() => res.write(': pulso\n\n'), 25000); pulso.unref();
          req.on('close', () => { clearInterval(pulso); sse.delete(res); });
          return true;
        }
        let p: Record<string, unknown> | undefined;
        if (!['GET', 'HEAD'].includes(metodo)) {
          if (req.headers.origin !== undefined && !origemLocal.test(req.headers.origin) || req.headers['x-csrf-token'] !== csrf) { enviar(res, 403, { erro: 'ORIGEM_RECUSADA' }); return true; }
          if (!['POST', 'PUT'].includes(metodo)) { enviar(res, 405, { erro: 'METODO_RECUSADO' }); return true; }
          p = await lerCorpo(req, path.startsWith('/disparos/') ? LIMITE_CORPO_DISPAROS : LIMITE_CORPO);
        }
        const resultado = await rotas(metodo, path, u, p);
        if (resultado !== undefined) { enviar(res, 200, resultado); if (p) avisar(path === '/mensagens/envio'); return true; }
        if (await extensao(req, res, identidade, p)) { if (p && res.statusCode === 200) avisar(); return true; }
        enviar(res, metodo === 'GET' ? 404 : 405, { erro: metodo === 'GET' ? 'ROTA_INDISPONIVEL' : 'METODO_RECUSADO' }); return true;
      } catch (e) {
        const codigo = e instanceof Error && /^[A-Z0-9_]{1,80}$/.test(e.message) ? e.message : 'OPERACAO_FALHOU';
        enviar(res, codigo.startsWith('FICTICIO_') ? 400 : statusErroOperacao(codigo), { erro: codigo }); return true;
      }
    },
    encerrar() { for (const r of sse) r.end(); sse.clear(); },
  };
}
