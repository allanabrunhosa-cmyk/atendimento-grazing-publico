import {
  AMOSTRA_FORA_DISPARO, HORAS_TESTE_DISPARO, REGRAS_DISPARO_PADRAO, campanhaEditavelDisparo, chaveTelefoneDisparo, formatarTelefoneDisparo, mesmaMensagemDisparo, validarListaDisparo, validarRegrasDisparo,
  type AcaoCampanhaDisparo, type CampanhaDisparo, type ConferenciaListaDisparo, type DescadastroDisparo, type EnvioDisparo,
  type FeedDisparos, type ForaListaDisparo, type ListaDisparo, type ModeloDisparo, type MotivoExclusaoDisparo, type NumerosDisparo,
  type PainelDisparos, type RegrasDisparo, type SituacaoEnvioDisparo, type TesteDisparo,
} from '../../../src/lib/atendimento/operacao-disparos';

/** Central de Disparos no ambiente fictício. Tudo fica em memória: nenhuma mensagem
 * sai, nenhuma conferência olha a base real. Os números são de exemplo.
 * Quem fica de fora é decidido pelos dois últimos dígitos do telefone (ver FORA_POR_FINAL). */
const falha = (codigo: string): never => { throw Error(codigo); };
const POR_PAGINA = 30;
const VAZIO: NumerosDisparo = { publico: 0, enviados: 0, entregues: 0, lidos: 0, responderam: 0, descadastros: 0, falharam: 0, pedidos: 0, receita: '0.00' };

export const MODELOS_DISPARO_FICTICIOS: ModeloDisparo[] = [
  { id: 'modelo-reveillon', nome: 'reveillon_exemplo', categoria: 'MARKETING', imagem: true, variaveis: 1, corpo: 'Oi {{1}}! A virada já tem mesa? As entregas de 31/12 estão abrindo, e os horários da tarde costumam acabar primeiro. Veja as tábuas e mesas de Réveillon:', botoes: [{ tipo: 'url', texto: 'Ver cardápio de Réveillon' }, { tipo: 'parar', texto: 'Parar promoções' }] },
  { id: 'modelo-natal', nome: 'natal_exemplo', categoria: 'MARKETING', imagem: true, variaveis: 1, corpo: 'Oi {{1}}! O Natal está chegando e a agenda de 24 e 25/12 já está aberta. Garanta sua mesa com antecedência, as datas costumam esgotar:', botoes: [{ tipo: 'url', texto: 'Ver cardápio de Natal' }, { tipo: 'parar', texto: 'Parar promoções' }] },
  { id: 'modelo-corporativo', nome: 'corporativo_exemplo', categoria: 'MARKETING', imagem: false, variaveis: 1, corpo: 'Olá {{1}}! Sua empresa já fechou o café da manhã ou o coquetel de fim de ano? A Grazing monta para grupos de 10 a 300 pessoas. Quer receber o catálogo corporativo?', botoes: [{ tipo: 'resposta', texto: 'Quero o catálogo' }] },
  { id: 'modelo-retirado', nome: 'pedido_retirado_exemplo', categoria: 'UTILITY', imagem: false, variaveis: 2, corpo: 'Olá {{1}}, seu pedido {{2}} saiu para entrega.', botoes: [] },
];

/** Final do telefone → motivo, para a conferência fictícia ser previsível. */
export const FORA_POR_FINAL: Record<string, MotivoExclusaoDisparo> = { '00': 'descadastrado', '01': 'descadastrado', '13': 'recebeu_recente', '27': 'pedido_andamento', '42': 'orcamento_aberto', '58': 'atendimento_humano', '99': 'equipe_interna' };

type Envio = Omit<EnvioDisparo, 'campanha'>;
const somar = (lista: NumerosDisparo[]): NumerosDisparo => lista.reduce((s, n) => ({
  publico: s.publico + n.publico, enviados: s.enviados + n.enviados, entregues: s.entregues + n.entregues, lidos: s.lidos + n.lidos,
  responderam: s.responderam + n.responderam, descadastros: s.descadastros + n.descadastros, falharam: s.falharam + n.falharam,
  pedidos: s.pedidos + n.pedidos, receita: (Number(s.receita) + Number(n.receita)).toFixed(2),
}), VAZIO);
/** "Entregue" inclui quem já leu; "Enviado", quem chegou a sair. Igual aos números do topo. */
const ALCANCE: Record<SituacaoEnvioDisparo, SituacaoEnvioDisparo[]> = { na_fila: ['na_fila'], enviado: ['enviado', 'entregue', 'lido'], entregue: ['entregue', 'lido'], lido: ['lido'], falhou: ['falhou'] };

/** envio: false imita o servidor de hoje, que só guarda rascunhos (DONATELLA_FICTICIA_DISPAROS_ENVIO=desligado). */
export function criarDisparosFicticios(agora: () => Date, { envio = true }: { envio?: boolean } = {}) {
  const minutos = (m: number) => new Date(agora().getTime() - m * 60000).toISOString();
  const dias = (d: number, hora = 10) => { const x = new Date(agora().getTime() - d * 86400000); x.setHours(hora, 0, 0, 0); return x.toISOString(); };
  const futuro = (d: number, hora: number) => { const x = new Date(agora().getTime() + d * 86400000); x.setHours(hora, 0, 0, 0); return x.toISOString(); };

  const campanhas: CampanhaDisparo[] = [
    { id: 'campanha-natal', nome: 'Natal · quem comprou no Natal passado', situacao: 'enviando', modeloId: 'modelo-natal', modeloNome: 'natal_exemplo', variavel: 'primeiro_nome', lista: 'natal-2025.csv', inicio: minutos(14), criadaPor: 'Usuário Exemplo', ritmo: 30, quemResponde: 'donatella', versao: 3, naFila: 147, motivoPausa: null,
      numeros: { publico: 412, enviados: 256, entregues: 241, lidos: 198, responderam: 37, descadastros: 4, falharam: 9, pedidos: 6, receita: '3870.00' },
      exclusoes: [{ motivo: 'descadastrado', quantidade: 11 }, { motivo: 'pedido_andamento', quantidade: 6 }, { motivo: 'orcamento_aberto', quantidade: 3 }, { motivo: 'telefone_invalido', quantidade: 8 }],
      falhas: [{ codigo: '131049', quantidade: 6 }, { codigo: '131026', quantidade: 3 }] },
    { id: 'campanha-reativacao', nome: 'Reativação · sem compra há mais de 90 dias', situacao: 'concluida', modeloId: null, modeloNome: 'reativacao_exemplo', variavel: 'primeiro_nome', lista: 'sem-compra-90-dias.csv', inicio: dias(5), criadaPor: 'Usuário Exemplo', ritmo: 30, quemResponde: 'donatella', versao: 4, naFila: 0, motivoPausa: null,
      numeros: { publico: 620, enviados: 620, entregues: 588, lidos: 451, responderam: 54, descadastros: 11, falharam: 32, pedidos: 9, receita: '4215.00' },
      exclusoes: [{ motivo: 'descadastrado', quantidade: 23 }, { motivo: 'pedido_andamento', quantidade: 4 }, { motivo: 'orcamento_aberto', quantidade: 5 }],
      falhas: [{ codigo: '131049', quantidade: 22 }, { codigo: '131026', quantidade: 10 }] },
    { id: 'campanha-corporativo', nome: 'Corporativo · fim de ano para empresas', situacao: 'agendada', modeloId: 'modelo-corporativo', modeloNome: 'corporativo_exemplo', variavel: 'primeiro_nome', lista: 'empresas-fim-de-ano.csv', inicio: futuro(2, 9), criadaPor: 'Usuário Exemplo', ritmo: 20, quemResponde: 'comercial', versao: 1, naFila: 148, motivoPausa: null,
      numeros: { ...VAZIO, publico: 148 },
      exclusoes: [{ motivo: 'descadastrado', quantidade: 2 }, { motivo: 'orcamento_aberto', quantidade: 4 }, { motivo: 'recebeu_recente', quantidade: 12 }], falhas: [] },
  ];

  const e = (id: string, campanhaId: string, nome: string, final: string, situacao: SituacaoEnvioDisparo, em: string, extra: Partial<Envio> = {}): Envio => ({
    id: `envio-${id}`, campanhaId, nome, telefone: `(00) 0••••-${final}`, situacao, em,
    resposta: null, respondidoPor: null, reacao: false, chamado: false, descadastro: null, pedido: null, falha: null, conversaId: null, ...extra,
  });
  const N = 'campanha-natal', R = 'campanha-reativacao';
  const envios: Envio[] = [
    e('marina', N, 'Marina Exemplo', '0001', 'lido', minutos(1), { resposta: 'Quero sim! Vocês entregam dia 24 de manhã em Moema?', respondidoPor: 'donatella', pedido: { numero: '90213', valor: '690.00' }, conversaId: 'demo-conversa-marina' }),
    e('rafael', N, 'Rafael Exemplo', '1190', 'lido', minutos(2), { resposta: 'Parar promoções', descadastro: 'botao' }),
    e('carla', N, 'Carla Exemplo', '7702', 'entregue', minutos(3), { conversaId: 'demo-conversa-carla' }),
    e('bruno', N, 'Bruno Exemplo', '0002', 'falhou', minutos(3), { falha: '131049', conversaId: 'demo-conversa-bruno' }),
    e('juliana', N, 'Juliana Exemplo', '6054', 'lido', minutos(4), { resposta: 'Quanto fica a tábua média para 15 pessoas?', respondidoPor: 'donatella' }),
    e('pedro', N, 'Pedro Exemplo', '2287', 'lido', minutos(5), { resposta: 'Já fiz meu pedido pelo site, obrigado!', respondidoPor: 'donatella', pedido: { numero: '90207', valor: '1240.00' } }),
    e('ana', N, 'Ana Exemplo', '0915', 'enviado', minutos(5)),
    e('lucas', N, 'Lucas Exemplo', '5530', 'lido', minutos(6), { resposta: 'sair', descadastro: 'palavra' }),
    e('fernanda', N, 'Fernanda Exemplo', '8841', 'entregue', minutos(7)),
    e('tiago', N, 'Tiago Exemplo', '0362', 'lido', minutos(8), { resposta: 'Vocês fazem mesa posta para 40 pessoas na empresa? Seria dia 19.', respondidoPor: 'comercial', chamado: true }),
    e('beatriz', N, 'Beatriz Exemplo', '7419', 'lido', minutos(9)),
    e('diego', N, 'Diego Exemplo', '9023', 'falhou', minutos(10), { falha: '131026' }),
    e('larissa', N, 'Larissa Exemplo', '1456', 'lido', minutos(11), { resposta: 'Amo vocês! Vou ver com meu marido e volto.', respondidoPor: 'donatella' }),
    e('renato', N, 'Renato Exemplo', '6670', 'entregue', minutos(12), { pedido: { numero: '90219', valor: '520.00' } }),
    e('patricia', R, 'Patrícia Exemplo', '2209', 'lido', dias(5, 10), { resposta: 'Faz tempo mesmo! Ainda tem a de queijos?', respondidoPor: 'donatella', pedido: { numero: '90102', valor: '385.00' } }),
    e('gustavo', R, 'Gustavo Exemplo', '4127', 'lido', dias(5, 10), { resposta: 'Não quero mais receber', descadastro: 'palavra' }),
    e('camila', R, 'Camila Exemplo', '8395', 'entregue', dias(5, 10)),
    e('eduardo', R, 'Eduardo Exemplo', '5061', 'lido', dias(5, 10), { resposta: 'Me manda o catálogo corporativo, por favor.', respondidoPor: 'comercial', pedido: { numero: '90131', valor: '2160.00' } }),
    e('helena', R, 'Helena Exemplo', '3742', 'falhou', dias(5, 10), { falha: '131049' }),
    e('otavio', R, 'Otávio Exemplo', '0488', 'lido', dias(5, 10)),
    e('sofia', R, 'Sofia Exemplo', '6913', 'lido', dias(5, 10), { resposta: '👍', respondidoPor: 'donatella', reacao: true }),
    e('joana', R, 'Joana Exemplo', '0003', 'entregue', dias(5, 10), { conversaId: 'demo-conversa-joana' }),
  ];

  const descadastros: DescadastroDisparo[] = [
    { id: 'saida-1', nome: 'Rafael Exemplo', telefone: '(00) 0••••-1190', como: 'botao', detalhe: 'Apertou "Parar promoções"', campanha: 'Natal · quem comprou no Natal passado', em: minutos(2) },
    { id: 'saida-2', nome: 'Lucas Exemplo', telefone: '(00) 0••••-5530', como: 'palavra', detalhe: 'Escreveu "sair"', campanha: 'Natal · quem comprou no Natal passado', em: minutos(6) },
    { id: 'saida-3', nome: 'Gustavo Exemplo', telefone: '(00) 0••••-4127', como: 'palavra', detalhe: 'Escreveu "não quero mais"', campanha: 'Reativação · sem compra há mais de 90 dias', em: dias(5, 11) },
    { id: 'saida-4', nome: 'Mônica Exemplo', telefone: '(00) 0••••-3381', como: 'botao', detalhe: 'Apertou "Parar promoções"', campanha: 'Reativação · sem compra há mais de 90 dias', em: dias(5, 11) },
    { id: 'saida-5', nome: 'Elisa Exemplo', telefone: '(00) 0••••-1045', como: 'bloqueio', detalhe: 'A Meta informou o bloqueio', campanha: 'Reativação · sem compra há mais de 90 dias', em: dias(5, 12) },
    { id: 'saida-6', nome: 'Igor Exemplo', telefone: '(00) 0••••-7724', como: 'equipe', detalhe: 'Marcado no Chat por Usuário Exemplo', campanha: null, em: dias(9, 15) },
  ];
  const DESCADASTRADOS_ANTIGOS = 32;

  // Um número de exemplo da equipe, para o teste do envio funcionar no ambiente fictício.
  let regras: RegrasDisparo = { ...REGRAS_DISPARO_PADRAO, palavras: [...REGRAS_DISPARO_PADRAO.palavras], numerosEquipe: ['5511900001234'] }, versaoRegras = 1;
  const testes: TesteDisparo[] = [];
  /** O servidor exige um teste do template nas últimas 24 horas antes de ligar a campanha. */
  const testado = (modeloId: string) => testes.some(t => t.modeloId === modeloId && agora().getTime() - Date.parse(t.em) < HORAS_TESTE_DISPARO * 3600000);
  const idempotencias = new Map<string, { id: string; versao: number }>();

  const LIGADO: Record<MotivoExclusaoDisparo, () => boolean> = {
    telefone_invalido: () => true, repetido: () => true, descadastrado: () => true, recebeu_recente: () => true,
    pedido_andamento: () => regras.excluirPedidoAndamento, orcamento_aberto: () => regras.excluirOrcamentoAberto,
    atendimento_humano: () => regras.excluirAtendimentoHumano, equipe_interna: () => regras.excluirEquipeInterna,
  };
  /** Confere a lista como o servidor faz: mesma validação, regras decididas pelo final do telefone. */
  const lista = validarListaDisparo;
  function conferir(l: ListaDisparo): ConferenciaListaDisparo {
    const fora: ForaListaDisparo[] = [], quantos = new Map<MotivoExclusaoDisparo, number>([['telefone_invalido', l.invalidos], ['repetido', l.repetidos]]);
    for (const c of l.contatos) {
      const motivo = FORA_POR_FINAL[c.telefone.slice(-2)];
      if (!motivo || !LIGADO[motivo]()) continue;
      quantos.set(motivo, (quantos.get(motivo) ?? 0) + 1);
      if (fora.length < AMOSTRA_FORA_DISPARO) fora.push({ nome: c.nome, telefone: formatarTelefoneDisparo(c.telefone), motivo });
    }
    const exclusoes = [...quantos].filter(([, n]) => n > 0).map(([motivo, quantidade]) => ({ motivo, quantidade }));
    const saem = exclusoes.reduce((s, x) => s + x.quantidade, 0) - l.invalidos - l.repetidos;
    return { linhas: l.contatos.length + l.invalidos + l.repetidos, exclusoes, recebem: l.contatos.length - saem, fora };
  }
  const nomeCampanha = (id: string) => campanhas.find(c => c.id === id)?.nome ?? 'Campanha';
  const campanha = (id: unknown) => campanhas.find(c => c.id === id) ?? falha('DISPARO_CAMPANHA_AUSENTE');

  function feed(u: URL): FeedDisparos {
    const periodo = u.searchParams.get('periodo') ?? 'hoje', campanhaId = u.searchParams.get('campanhaId') ?? '', filtro = u.searchParams.get('filtro') ?? 'todos';
    const situacao = (u.searchParams.get('situacao') ?? '') as SituacaoEnvioDisparo | '', busca = (u.searchParams.get('busca') ?? '').trim().toLocaleLowerCase('pt-BR'), pagina = Math.max(0, Number(u.searchParams.get('pagina')) || 0);
    if (!['hoje', '7d', '30d'].includes(periodo) || !['todos', 'responderam', 'descadastros', 'pedidos'].includes(filtro) || situacao && !(situacao in ALCANCE)) falha('DISPARO_FEED_INVALIDO');
    const desde = agora().getTime() - (periodo === 'hoje' ? 1 : periodo === '7d' ? 7 : 30) * 86400000;
    const lista = envios.filter(v => Date.parse(v.em) >= desde && (!campanhaId || v.campanhaId === campanhaId)
      && (filtro !== 'responderam' || !!v.resposta) && (filtro !== 'descadastros' || !!v.descadastro) && (filtro !== 'pedidos' || !!v.pedido)
      && (!situacao || ALCANCE[situacao].includes(v.situacao)) && (!busca || `${v.nome} ${v.telefone} ${v.resposta ?? ''}`.toLocaleLowerCase('pt-BR').includes(busca)));
    const doPeriodo = campanhas.filter(c => c.inicio && Date.parse(c.inicio) >= desde && Date.parse(c.inicio) <= agora().getTime() && (!campanhaId || c.id === campanhaId));
    return { numeros: somar(doPeriodo.map(c => c.numeros)), registros: lista.slice(pagina * POR_PAGINA, (pagina + 1) * POR_PAGINA).map(v => ({ ...v, campanha: nomeCampanha(v.campanhaId) })), mais: lista.length > (pagina + 1) * POR_PAGINA, pagina };
  }

  function salvarCampanha(p: Record<string, unknown>) {
    const chave = typeof p.idempotencia === 'string' ? p.idempotencia : falha('DISPARO_IDEMPOTENCIA_INVALIDA');
    const repetido = idempotencias.get(chave); if (repetido) return { ...repetido, situacao: campanha(repetido.id).situacao };
    const nome = typeof p.nome === 'string' && p.nome.trim() && p.nome.length <= 120 ? p.nome.trim() : falha('DISPARO_NOME_INVALIDO');
    const modelo = MODELOS_DISPARO_FICTICIOS.find(m => m.id === p.modeloId && m.categoria === 'MARKETING') ?? falha('DISPARO_MODELO_INVALIDO');
    const l = lista(p.lista), c = conferir(l), enviar = p.enviar === true;
    if (enviar && !envio) falha('DISPARO_ENVIO_DESLIGADO');
    const quemResponde = p.quemResponde === 'comercial' ? 'comercial' : 'donatella', variavel = p.variavel === 'texto_fixo' ? 'texto_fixo' : 'primeiro_nome';
    const ritmo = Number(p.ritmo); if (![10, 20, 30, 40, 50, 60].includes(ritmo)) falha('DISPARO_RITMO_INVALIDO');
    const inicio = p.inicio === null ? null : typeof p.inicio === 'string' && Number.isFinite(Date.parse(p.inicio)) ? p.inicio : falha('DISPARO_INICIO_INVALIDO');
    if (enviar) conferirInicio(modelo.id, quemResponde, c.recebem, p.confirmacao);
    const id = typeof p.id === 'string' && /^[a-z0-9-]{8,64}$/.test(p.id) ? p.id : falha('DISPARO_ID_INVALIDO');
    if (campanhas.some(v => v.id === id)) falha('DISPARO_CAMPANHA_CONFLITO');
    const situacao = !enviar ? 'rascunho' : inicio ? 'agendada' : 'enviando';
    campanhas.unshift({ id, nome, situacao, modeloId: modelo.id, modeloNome: modelo.nome, variavel, lista: l.nome, inicio: inicio ?? (enviar ? agora().toISOString() : null), criadaPor: 'Usuário Exemplo', ritmo, quemResponde, versao: 1, numeros: { ...VAZIO, publico: c.recebem }, exclusoes: c.exclusoes, falhas: [], naFila: c.recebem, motivoPausa: null });
    idempotencias.set(chave, { id, versao: 1 });
    return { id, versao: 1, situacao };
  }

  /** As mesmas conferências do servidor ao ligar uma campanha (operacao-disparos-envio). */
  function conferirInicio(modeloId: string, quemResponde: string, contatos: number, confirmacao: unknown) {
    if (quemResponde !== 'donatella') falha('DISPARO_COMERCIAL_INDISPONIVEL');
    if (!testado(modeloId)) falha('DISPARO_TESTE_PENDENTE_INVALIDO');
    if (!contatos || confirmacao !== contatos) falha('DISPARO_CONFIRMACAO_INVALIDA');
    if (contatos > regras.limiteInicial) falha('DISPARO_ACIMA_LIMITE_INVALIDO');
  }
  /** Inicio no passado ou nulo começa agora; até 30 dias à frente fica agendada. */
  function inicioEnvio(v: unknown) {
    if (v === null) return null;
    const t = typeof v === 'string' ? Date.parse(v) : NaN;
    if (!Number.isFinite(t) || t > agora().getTime() + 30 * 86400000) falha('DISPARO_INICIO_INVALIDO');
    return t > agora().getTime() ? new Date(t).toISOString() : null;
  }
  function enviarRascunho(p: Record<string, unknown>) {
    if (!envio) falha('DISPARO_ENVIO_DESLIGADO');
    const chave = typeof p.idempotencia === 'string' ? p.idempotencia : falha('DISPARO_IDEMPOTENCIA_INVALIDA');
    const repetido = idempotencias.get(chave); if (repetido) return { ...repetido, situacao: campanha(repetido.id).situacao };
    const c = campanha(p.id); if (p.versao !== c.versao) falha('DISPARO_CAMPANHA_CONFLITO');
    if (c.situacao !== 'rascunho' || !c.modeloId) falha('DISPARO_ACAO_INVALIDA');
    const inicio = inicioEnvio(p.inicio);
    conferirInicio(c.modeloId!, c.quemResponde, c.naFila, p.confirmacao);
    c.situacao = inicio ? 'agendada' : 'enviando'; c.inicio = inicio ?? agora().toISOString(); c.versao++;
    idempotencias.set(chave, { id: c.id, versao: c.versao });
    return { id: c.id, versao: c.versao, situacao: c.situacao };
  }

  /** Edita rascunho ou agendada, como o servidor: lista null mantém os contatos guardados;
   * agendada que manteve template e variável não pede teste novo. */
  function editarCampanha(p: Record<string, unknown>) {
    const chave = typeof p.idempotencia === 'string' ? p.idempotencia : falha('DISPARO_IDEMPOTENCIA_INVALIDA');
    const repetido = idempotencias.get(chave); if (repetido) return { ...repetido, situacao: campanha(repetido.id).situacao };
    const c = campanha(p.id);
    if (!campanhaEditavelDisparo(c.situacao)) falha('DISPARO_EDICAO_INVALIDA');
    if (p.versao !== c.versao) falha('DISPARO_CAMPANHA_CONFLITO');
    const nome = typeof p.nome === 'string' && p.nome.trim() && p.nome.length <= 120 ? p.nome.trim() : falha('DISPARO_NOME_INVALIDO');
    const modelo = MODELOS_DISPARO_FICTICIOS.find(m => m.id === p.modeloId && m.categoria === 'MARKETING') ?? falha('DISPARO_MODELO_INVALIDO');
    const enviar = p.enviar === true; if (enviar && !envio) falha('DISPARO_ENVIO_DESLIGADO');
    const quemResponde = p.quemResponde === 'comercial' ? 'comercial' : 'donatella', variavel = p.variavel === 'texto_fixo' ? 'texto_fixo' : 'primeiro_nome';
    const ritmo = Number(p.ritmo); if (![10, 20, 30, 40, 50, 60].includes(ritmo)) falha('DISPARO_RITMO_INVALIDO');
    const inicio = p.inicio === null ? null : typeof p.inicio === 'string' && Number.isFinite(Date.parse(p.inicio)) ? p.inicio : falha('DISPARO_INICIO_INVALIDO');
    const l = p.lista === null ? null : lista(p.lista), conferencia = l && conferir(l);
    if (conferencia && !conferencia.recebem) falha('DISPARO_SEM_CONTATOS_INVALIDO');
    const contatos = conferencia ? conferencia.recebem : c.naFila, comeca = enviar ? inicioEnvio(inicio) : null;
    if (enviar) {
      if (quemResponde !== 'donatella') falha('DISPARO_COMERCIAL_INDISPONIVEL');
      if (!mesmaMensagemDisparo(c, modelo.id, variavel) && !testado(modelo.id)) falha('DISPARO_TESTE_PENDENTE_INVALIDO');
      if (!contatos || p.confirmacao !== contatos) falha('DISPARO_CONFIRMACAO_INVALIDA');
      if (contatos > regras.limiteInicial) falha('DISPARO_ACIMA_LIMITE_INVALIDO');
    }
    Object.assign(c, { nome, modeloId: modelo.id, modeloNome: modelo.nome, variavel, quemResponde, ritmo, naFila: contatos, situacao: !enviar ? 'rascunho' : comeca ? 'agendada' : 'enviando', inicio: enviar ? comeca ?? agora().toISOString() : inicio });
    if (l && conferencia) Object.assign(c, { lista: l.nome, exclusoes: conferencia.exclusoes, numeros: { ...c.numeros, publico: conferencia.recebem } });
    c.versao += enviar ? 2 : 1;
    idempotencias.set(chave, { id: c.id, versao: c.versao });
    return { id: c.id, versao: c.versao, situacao: c.situacao };
  }

  function agir(p: Record<string, unknown>) {
    if (p.acao === 'retomar' && !envio) falha('DISPARO_ENVIO_DESLIGADO');
    const c = campanha(p.id); if (p.versao !== c.versao) falha('DISPARO_CAMPANHA_CONFLITO');
    const acao = p.acao as AcaoCampanhaDisparo;
    const proxima = acao === 'pausar' && c.situacao === 'enviando' ? 'pausada' : acao === 'retomar' && c.situacao === 'pausada' ? 'enviando' : acao === 'cancelar' && ['agendada', 'enviando', 'pausada', 'rascunho'].includes(c.situacao) ? 'cancelada' : falha('DISPARO_ACAO_INVALIDA');
    c.situacao = proxima; c.motivoPausa = null; c.versao++;
    return { id: c.id, versao: c.versao, situacao: c.situacao };
  }

  function salvarRegras(p: Record<string, unknown>) {
    if (p.versao !== versaoRegras) falha('DISPARO_REGRAS_CONFLITO');
    regras = validarRegrasDisparo(p.regras); versaoRegras++;
    return { versao: versaoRegras };
  }

  return {
    /** Devolve undefined quando a rota não é da central. */
    rota(metodo: string, path: string, u: URL, corpo: Record<string, unknown>): unknown {
      if (metodo === 'GET' && path === '/disparos') {
        const painel: PainelDisparos = {
          envio, numero: { nome: 'Donatella', telefone: '(00) 0••••-0000', qualidade: 'alta', limiteDia: 2000, usadosHoje: campanhas.filter(c => c.inicio && Date.parse(c.inicio) > agora().getTime() - 86400000 && Date.parse(c.inicio) <= agora().getTime()).reduce((s, c) => s + c.numeros.enviados, 0) },
          campanhas, modelos: MODELOS_DISPARO_FICTICIOS, regras, versaoRegras,
          descadastros: { total: descadastros.length + DESCADASTRADOS_ANTIGOS, registros: descadastros },
          testes: testes.filter(t => agora().getTime() - Date.parse(t.em) < HORAS_TESTE_DISPARO * 3600000).slice(0, 20),
        };
        return painel;
      }
      if (metodo === 'GET' && path === '/disparos/feed') return feed(u);
      if (metodo === 'POST' && path === '/disparos/lista') return conferir(lista(corpo.lista));
      if (metodo === 'POST' && path === '/disparos/teste') {
        if (!envio) falha('DISPARO_TESTE_DESLIGADO');
        const m = MODELOS_DISPARO_FICTICIOS.find(v => v.id === corpo.modeloId && v.categoria === 'MARKETING') ?? falha('DISPARO_MODELO_INVALIDO');
        const telefone = typeof corpo.telefone === 'string' && regras.numerosEquipe.some(t => chaveTelefoneDisparo(t) === chaveTelefoneDisparo(corpo.telefone as string)) ? corpo.telefone : falha('DISPARO_TESTE_NUMERO_INVALIDO');
        const enviadoEm = agora().toISOString();
        testes.unshift({ modeloId: m.id, telefone: formatarTelefoneDisparo(telefone), em: enviadoEm, autor: 'Usuário Exemplo' });
        return { enviadoEm, telefone, ficticio: true };
      }
      if (metodo === 'POST' && path === '/disparos/campanhas') return salvarCampanha(corpo);
      if (metodo === 'POST' && path === '/disparos/campanha/acao') return agir(corpo);
      if (metodo === 'POST' && path === '/disparos/campanha/enviar') return enviarRascunho(corpo);
      if (metodo === 'POST' && path === '/disparos/campanha/editar') return editarCampanha(corpo);
      if (metodo === 'POST' && path === '/disparos/regras') return salvarRegras(corpo);
      return undefined;
    },
  };
}
