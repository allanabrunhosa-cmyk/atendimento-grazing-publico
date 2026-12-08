import {
  FILTROS_PUBLICO_PADRAO, PRODUTOS_FILTRO_DISPARO,
  type AcaoCampanhaDisparo, type CampanhaDisparo, type ContagemPublicoDisparo, type DescadastroDisparo, type EnvioDisparo,
  type FeedDisparos, type FiltrosPublicoDisparo, type ModeloDisparo, type NumerosDisparo, type PainelDisparos,
  type QuantidadeMotivoDisparo, type RegrasDisparo, type SituacaoEnvioDisparo,
} from '../../../src/lib/atendimento/operacao-disparos';

/** Central de Disparos no ambiente fictício. Tudo fica em memória: nenhuma mensagem
 * sai, nenhuma contagem olha a base real. Os números são de exemplo. */
const falha = (codigo: string): never => { throw Error(codigo); };
const POR_PAGINA = 30;
const VAZIO: NumerosDisparo = { publico: 0, enviados: 0, entregues: 0, lidos: 0, responderam: 0, descadastros: 0, falharam: 0, pedidos: 0, receita: '0.00' };

export const MODELOS_DISPARO_FICTICIOS: ModeloDisparo[] = [
  { id: 'modelo-reveillon', nome: 'reveillon_exemplo', categoria: 'MARKETING', imagem: true, variaveis: 1, corpo: 'Oi {{1}}! A virada já tem mesa? As entregas de 31/12 estão abrindo, e os horários da tarde costumam acabar primeiro. Veja as tábuas e mesas de Réveillon:', botoes: [{ tipo: 'url', texto: 'Ver cardápio de Réveillon' }, { tipo: 'parar', texto: 'Parar promoções' }] },
  { id: 'modelo-natal', nome: 'natal_exemplo', categoria: 'MARKETING', imagem: true, variaveis: 1, corpo: 'Oi {{1}}! O Natal está chegando e a agenda de 24 e 25/12 já está aberta. Garanta sua mesa com antecedência, as datas costumam esgotar:', botoes: [{ tipo: 'url', texto: 'Ver cardápio de Natal' }, { tipo: 'parar', texto: 'Parar promoções' }] },
  { id: 'modelo-corporativo', nome: 'corporativo_exemplo', categoria: 'MARKETING', imagem: false, variaveis: 1, corpo: 'Olá {{1}}! Sua empresa já fechou o café da manhã ou o coquetel de fim de ano? A Grazing monta para grupos de 10 a 300 pessoas. Quer receber o catálogo corporativo?', botoes: [{ tipo: 'resposta', texto: 'Quero o catálogo' }] },
  { id: 'modelo-retirado', nome: 'pedido_retirado_exemplo', categoria: 'UTILITY', imagem: false, variaveis: 2, corpo: 'Olá {{1}}, seu pedido {{2}} saiu para entrega.', botoes: [] },
];

export const REGRAS_DISPARO_PADRAO: RegrasDisparo = {
  dias: 'seg_sab', inicio: 9, fim: 20, maxPorCliente: 1, intervaloDias: 7, ritmo: 30, pausarFalhasPct: 10,
  pausarQualidade: true, pausarDescadastroPct: 3, limiteInicial: 500,
  excluirPedidoAndamento: true, excluirOrcamentoAberto: true, excluirAtendimentoHumano: true, excluirEquipeInterna: true,
  palavras: ['parar', 'sair', 'descadastrar', 'não quero mais', 'pare de mandar', 'remover'], confirmarSaida: true, janelaPedidoDias: 3, contarUtm: true,
};

type Envio = Omit<EnvioDisparo, 'campanha'>;
const somar = (lista: NumerosDisparo[]): NumerosDisparo => lista.reduce((s, n) => ({
  publico: s.publico + n.publico, enviados: s.enviados + n.enviados, entregues: s.entregues + n.entregues, lidos: s.lidos + n.lidos,
  responderam: s.responderam + n.responderam, descadastros: s.descadastros + n.descadastros, falharam: s.falharam + n.falharam,
  pedidos: s.pedidos + n.pedidos, receita: (Number(s.receita) + Number(n.receita)).toFixed(2),
}), VAZIO);
/** "Entregue" inclui quem já leu; "Enviado", quem chegou a sair. Igual aos números do topo. */
const ALCANCE: Record<SituacaoEnvioDisparo, SituacaoEnvioDisparo[]> = { na_fila: ['na_fila'], enviado: ['enviado', 'entregue', 'lido'], entregue: ['entregue', 'lido'], lido: ['lido'], falhou: ['falhou'] };

export function criarDisparosFicticios(agora: () => Date) {
  const minutos = (m: number) => new Date(agora().getTime() - m * 60000).toISOString();
  const dias = (d: number, hora = 10) => { const x = new Date(agora().getTime() - d * 86400000); x.setHours(hora, 0, 0, 0); return x.toISOString(); };
  const futuro = (d: number, hora: number) => { const x = new Date(agora().getTime() + d * 86400000); x.setHours(hora, 0, 0, 0); return x.toISOString(); };

  const campanhas: CampanhaDisparo[] = [
    { id: 'campanha-natal', nome: 'Natal · quem comprou no Natal passado', situacao: 'enviando', modeloNome: 'natal_exemplo', inicio: minutos(14), criadaPor: 'Usuário Exemplo', ritmo: 30, quemResponde: 'donatella', versao: 3,
      numeros: { publico: 412, enviados: 256, entregues: 241, lidos: 198, responderam: 37, descadastros: 4, falharam: 9, pedidos: 6, receita: '3870.00' },
      exclusoes: [{ motivo: 'descadastrado', quantidade: 11 }, { motivo: 'pedido_andamento', quantidade: 6 }, { motivo: 'orcamento_aberto', quantidade: 3 }, { motivo: 'telefone_invalido', quantidade: 8 }],
      falhas: [{ codigo: '131049', quantidade: 6 }, { codigo: '131026', quantidade: 3 }] },
    { id: 'campanha-reativacao', nome: 'Reativação · sem compra há mais de 90 dias', situacao: 'concluida', modeloNome: 'reativacao_exemplo', inicio: dias(5), criadaPor: 'Usuário Exemplo', ritmo: 30, quemResponde: 'donatella', versao: 4,
      numeros: { publico: 620, enviados: 620, entregues: 588, lidos: 451, responderam: 54, descadastros: 11, falharam: 32, pedidos: 9, receita: '4215.00' },
      exclusoes: [{ motivo: 'descadastrado', quantidade: 23 }, { motivo: 'pedido_andamento', quantidade: 4 }, { motivo: 'orcamento_aberto', quantidade: 5 }],
      falhas: [{ codigo: '131049', quantidade: 22 }, { codigo: '131026', quantidade: 10 }] },
    { id: 'campanha-corporativo', nome: 'Corporativo · fim de ano para empresas', situacao: 'agendada', modeloNome: 'corporativo_exemplo', inicio: futuro(2, 9), criadaPor: 'Usuário Exemplo', ritmo: 20, quemResponde: 'comercial', versao: 1,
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

  let regras = { ...REGRAS_DISPARO_PADRAO, palavras: [...REGRAS_DISPARO_PADRAO.palavras] }, versaoRegras = 1;
  const testes = new Map<string, number>();
  const idempotencias = new Map<string, { id: string; versao: number }>();

  function contar(f: FiltrosPublicoDisparo): ContagemPublicoDisparo {
    let t = f.base === 'clientes' ? 1840 : f.base === 'leads' ? 2310 : 4150;
    if (f.base !== 'leads') t *= { qualquer: 1, natal_passado: 0.22, mais_90_dias: 0.34, ultimos_12_meses: 0.61 }[f.ultimaCompra];
    t *= { todos: 1, pf: 0.82, pj: 0.18 }[f.tipo];
    if (f.produtos.length) t *= Math.min(1, 0.3 * f.produtos.length + 0.12);
    const total = Math.round(t);
    const fator: [QuantidadeMotivoDisparo['motivo'], number, boolean][] = [
      ['descadastrado', 0.021, true], ['recebeu_recente', 0.08 * Math.min(2, regras.intervaloDias / 7), true],
      ['pedido_andamento', 0.012, regras.excluirPedidoAndamento], ['orcamento_aberto', 0.006, regras.excluirOrcamentoAberto],
      ['atendimento_humano', 0.005, regras.excluirAtendimentoHumano], ['telefone_invalido', 0.024, true], ['equipe_interna', 0.002, regras.excluirEquipeInterna],
    ];
    const exclusoes = fator.filter(([, , ligado]) => ligado).map(([motivo, f2]) => ({ motivo, quantidade: Math.round(total * f2) })).filter(x => x.quantidade > 0);
    return { total, exclusoes, recebem: Math.max(0, total - exclusoes.reduce((s, x) => s + x.quantidade, 0)) };
  }
  function filtros(v: unknown): FiltrosPublicoDisparo {
    const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const base = o.base ?? FILTROS_PUBLICO_PADRAO.base, ultima = o.ultimaCompra ?? FILTROS_PUBLICO_PADRAO.ultimaCompra, tipo = o.tipo ?? FILTROS_PUBLICO_PADRAO.tipo;
    const produtos = Array.isArray(o.produtos) ? o.produtos : [];
    if (!['clientes', 'leads', 'todos'].includes(String(base)) || !['qualquer', 'natal_passado', 'mais_90_dias', 'ultimos_12_meses'].includes(String(ultima)) || !['todos', 'pf', 'pj'].includes(String(tipo))
      || produtos.length > PRODUTOS_FILTRO_DISPARO.length || produtos.some(p => !(PRODUTOS_FILTRO_DISPARO as readonly unknown[]).includes(p))) falha('DISPARO_FILTRO_INVALIDO');
    return { base, ultimaCompra: ultima, tipo, produtos } as FiltrosPublicoDisparo;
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
    const f = filtros(p.filtros), c = contar(f), enviar = p.enviar === true;
    const ritmo = Number(p.ritmo); if (![10, 20, 30, 40, 50, 60].includes(ritmo)) falha('DISPARO_RITMO_INVALIDO');
    const inicio = p.inicio === null ? null : typeof p.inicio === 'string' && Number.isFinite(Date.parse(p.inicio)) ? p.inicio : falha('DISPARO_INICIO_INVALIDO');
    if (enviar) {
      if (p.confirmacao !== c.recebem) falha('DISPARO_CONFIRMACAO_INVALIDA');
      if (agora().getTime() - (testes.get(modelo.id) ?? 0) > 30 * 60000) falha('DISPARO_TESTE_PENDENTE_INVALIDO');
      if (c.recebem > regras.limiteInicial) falha('DISPARO_LIMITE_INICIAL_INVALIDO');
    }
    const id = typeof p.id === 'string' && /^[a-z0-9-]{8,64}$/.test(p.id) ? p.id : falha('DISPARO_ID_INVALIDO');
    if (campanhas.some(v => v.id === id)) falha('DISPARO_CAMPANHA_CONFLITO');
    const situacao = !enviar ? 'rascunho' : inicio ? 'agendada' : 'enviando';
    campanhas.unshift({ id, nome, situacao, modeloNome: modelo.nome, inicio: inicio ?? (enviar ? agora().toISOString() : null), criadaPor: 'Usuário Exemplo', ritmo, quemResponde: p.quemResponde === 'comercial' ? 'comercial' : 'donatella', versao: 1, numeros: { ...VAZIO, publico: c.recebem }, exclusoes: c.exclusoes, falhas: [] });
    idempotencias.set(chave, { id, versao: 1 });
    return { id, versao: 1, situacao };
  }

  function agir(p: Record<string, unknown>) {
    const c = campanha(p.id); if (p.versao !== c.versao) falha('DISPARO_CAMPANHA_CONFLITO');
    const acao = p.acao as AcaoCampanhaDisparo;
    const proxima = acao === 'pausar' && c.situacao === 'enviando' ? 'pausada' : acao === 'retomar' && c.situacao === 'pausada' ? 'enviando' : acao === 'cancelar' && ['agendada', 'enviando', 'pausada', 'rascunho'].includes(c.situacao) ? 'cancelada' : falha('DISPARO_ACAO_INVALIDA');
    c.situacao = proxima; c.versao++;
    return { id: c.id, versao: c.versao, situacao: c.situacao };
  }

  function salvarRegras(p: Record<string, unknown>) {
    if (p.versao !== versaoRegras) falha('DISPARO_REGRAS_CONFLITO');
    const r = (p.regras && typeof p.regras === 'object' ? p.regras : falha('DISPARO_REGRAS_INVALIDAS')) as RegrasDisparo;
    const inteiro = (v: unknown, min: number, max: number) => Number.isSafeInteger(v) && (v as number) >= min && (v as number) <= max;
    const sim = (v: unknown) => typeof v === 'boolean';
    if (!['seg_sab', 'seg_sex', 'todos'].includes(r.dias) || !inteiro(r.inicio, 6, 22) || !inteiro(r.fim, 7, 23) || r.fim <= r.inicio
      || !inteiro(r.maxPorCliente, 1, 3) || !inteiro(r.intervaloDias, 1, 30) || !inteiro(r.ritmo, 10, 60) || !inteiro(r.pausarFalhasPct, 1, 50)
      || !inteiro(r.pausarDescadastroPct, 1, 20) || !inteiro(r.limiteInicial, 50, 5000) || !inteiro(r.janelaPedidoDias, 1, 14)
      || ![r.pausarQualidade, r.excluirPedidoAndamento, r.excluirOrcamentoAberto, r.excluirAtendimentoHumano, r.excluirEquipeInterna, r.confirmarSaida, r.contarUtm].every(sim)
      || !Array.isArray(r.palavras) || r.palavras.length > 30 || r.palavras.some(w => typeof w !== 'string' || !w.trim() || w.length > 40)) falha('DISPARO_REGRAS_INVALIDAS');
    regras = { ...r, palavras: r.palavras.map(w => w.trim().toLocaleLowerCase('pt-BR')) }; versaoRegras++;
    return { versao: versaoRegras };
  }

  return {
    /** Devolve undefined quando a rota não é da central. */
    rota(metodo: string, path: string, u: URL, corpo: Record<string, unknown>): unknown {
      if (metodo === 'GET' && path === '/disparos') {
        const painel: PainelDisparos = {
          numero: { nome: 'Donatella', telefone: '(00) 0••••-0000', qualidade: 'alta', limiteDia: 2000, usadosHoje: campanhas.filter(c => c.inicio && Date.parse(c.inicio) > agora().getTime() - 86400000 && Date.parse(c.inicio) <= agora().getTime()).reduce((s, c) => s + c.numeros.enviados, 0) },
          campanhas, modelos: MODELOS_DISPARO_FICTICIOS, regras, versaoRegras,
          descadastros: { total: descadastros.length + DESCADASTRADOS_ANTIGOS, registros: descadastros },
        };
        return painel;
      }
      if (metodo === 'GET' && path === '/disparos/feed') return feed(u);
      if (metodo === 'GET' && path === '/disparos/publico') {
        const p = u.searchParams;
        return contar(filtros({ base: p.get('base'), ultimaCompra: p.get('ultimaCompra'), tipo: p.get('tipo'), produtos: p.getAll('produto') }));
      }
      if (metodo === 'POST' && path === '/disparos/teste') {
        const m = MODELOS_DISPARO_FICTICIOS.find(v => v.id === corpo.modeloId && v.categoria === 'MARKETING') ?? falha('DISPARO_MODELO_INVALIDO');
        testes.set(m.id, agora().getTime());
        return { enviadoEm: agora().toISOString(), ficticio: true };
      }
      if (metodo === 'POST' && path === '/disparos/campanhas') return salvarCampanha(corpo);
      if (metodo === 'POST' && path === '/disparos/campanha/acao') return agir(corpo);
      if (metodo === 'POST' && path === '/disparos/regras') return salvarRegras(corpo);
      return undefined;
    },
  };
}
