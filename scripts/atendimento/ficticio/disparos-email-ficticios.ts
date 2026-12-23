import {
  HORAS_TESTE_EMAIL, assinaturaConteudoEmail, cabeNaCotaEmail, emailDisparo, pendenciasConteudoEmail, validarConteudoEmail, validarListaEmail, validarRegrasEmail,
  type CampanhaEmail, type ConferenciaEmail, type ConteudoEmail, type DescadastroEmail, type EnvioEmail, type FeedEmail, type FiltroFeedEmail, type ListaEmail,
  type MotivoExclusaoEmail, type NumerosEmail, type PainelEmail, type ProdutoEmail, type RegrasEmail, type SituacaoEnvioEmail, type TesteEmail,
} from '../../../src/lib/atendimento/operacao-disparos-email';

/** Canal E-mail no ambiente fictício. Tudo em memória: nenhum e-mail sai.
 * Quem fica de fora é decidido pelo começo do endereço (ver FORA_POR_INICIO_EMAIL). */
const falha = (codigo: string): never => { throw Error(codigo); };
const VAZIO: NumerosEmail = { publico: 0, enviados: 0, entregues: 0, abertos: 0, clicaram: 0, descadastros: 0, denuncias: 0, falharam: 0, pedidos: 0, receita: '0.00' };
export const FORA_POR_INICIO_EMAIL: Record<string, MotivoExclusaoEmail> = { saiu: 'descadastrado', voltou: 'voltou', spam: 'denunciou', recente: 'recebeu_recente' };
const SITE = 'https://loja.exemplo.invalid/';
export const PRODUTOS_EMAIL_FICTICIOS: ProdutoEmail[] = [
  { id: 'p1', nome: 'Grazing Box de exemplo', preco: 'R$ 289,00', link: SITE + 'box', imagem: null },
  { id: 'p2', nome: 'Tábua de queijos de exemplo', preco: 'R$ 349,00', link: SITE + 'queijos', imagem: null },
  { id: 'p3', nome: 'Mini sanduíches de exemplo', preco: 'R$ 198,00', link: SITE + 'sanduiches', imagem: null },
  { id: 'p4', nome: 'Cesta de café da manhã de exemplo', preco: 'R$ 260,00', link: SITE + 'cafe', imagem: null },
  { id: 'p5', nome: 'Espumante de exemplo', preco: 'R$ 119,00', link: SITE + 'espumante', imagem: null },
];
const conteudo = (c: Partial<ConteudoEmail>): ConteudoEmail => ({ assunto: '', previa: '', modelo: 'carta', imagem: null, imagemDescricao: '', titulo: '', texto: '', produtos: [], botaoTexto: 'Ver no site', botaoLink: SITE, ...c });
const ALCANCE: Record<FiltroFeedEmail, (e: EnvioEmail) => boolean> = {
  todos: () => true, entregues: e => ['entregue', 'aberto', 'clicou'].includes(e.situacao), abertos: e => ['aberto', 'clicou'].includes(e.situacao), clicaram: e => e.situacao === 'clicou',
  pedidos: e => !!e.pedido, descadastros: e => e.descadastrou, falharam: e => e.situacao === 'falhou',
};

export function criarEmailFicticio(agora: () => Date) {
  const atras = (min: number) => new Date(agora().getTime() - min * 60000).toISOString(), DIA = 1440;
  const campanhas: CampanhaEmail[] = [
    { motivoPausa: null, id: 'email-verao', nome: 'Verão · clientes recentes', situacao: 'agendada', lista: 'clientes-recentes.csv', inicio: atras(-2 * DIA), dias: 3, criadaPor: 'Usuário Exemplo', versao: 1, naFila: 480, numeros: { ...VAZIO, publico: 480 }, exclusoes: [{ motivo: 'descadastrado', quantidade: 6 }, { motivo: 'email_invalido', quantidade: 9 }], falhas: [],
      conteudo: conteudo({ modelo: 'produtos', assunto: 'Sua mesa de verão está pronta', previa: 'Quatro ideias leves para receber em casa', titulo: 'Para receber sem trabalho', texto: 'Oi, {{nome}}!\n\nSeparamos opções leves para os encontros de verão. É só escolher, e a gente leva tudo montado.', produtos: PRODUTOS_EMAIL_FICTICIOS.slice(0, 4), botaoTexto: 'Ver todas as opções' }) },
    { motivoPausa: null, id: 'email-recompra', nome: 'Recompra · seis meses', situacao: 'concluida', lista: 'seis-meses.csv', inicio: atras(3 * DIA), dias: 1, criadaPor: 'Usuário Exemplo', versao: 3, naFila: 0, numeros: { publico: 320, enviados: 320, entregues: 311, abertos: 128, clicaram: 24, descadastros: 3, denuncias: 0, falharam: 9, pedidos: 5, receita: '1890.00' }, exclusoes: [{ motivo: 'descadastrado', quantidade: 2 }, { motivo: 'repetido', quantidade: 4 }], falhas: [{ codigo: 'inexistente', quantidade: 6 }, { codigo: 'caixa_cheia', quantidade: 3 }],
      conteudo: conteudo({ assunto: 'Faz tempo que a gente não se vê', previa: 'Tem novidade no cardápio', titulo: 'Bateu saudade', texto: 'Oi, {{nome}}!\n\nJá faz um tempo desde a sua última mesa. O cardápio mudou, e queríamos que você visse primeiro.', botaoTexto: 'Ver o cardápio' }) },
  ];
  const e = (id: string, nome: string, situacao: SituacaoEnvioEmail, min: number, extra: Partial<EnvioEmail> = {}): EnvioEmail => ({ id: 'e-' + id, campanhaId: 'email-recompra', campanha: 'Recompra · seis meses', nome: nome + ' Exemplo', email: id + '@exemplo.invalid', situacao, em: atras(3 * DIA - min), descadastrou: false, pedido: null, falha: null, ...extra });
  const envios = [
    e('marina', 'Marina', 'clicou', 90, { pedido: { numero: '90311', valor: '690.00' } }), e('rafael', 'Rafael', 'aberto', 80, { descadastrou: true }), e('carla', 'Carla', 'entregue', 70), e('bruno', 'Bruno', 'falhou', 60, { falha: 'inexistente' }),
    e('juliana', 'Juliana', 'clicou', 50), e('pedro', 'Pedro', 'clicou', 40, { pedido: { numero: '90318', valor: '349.00' } }), e('ana', 'Ana', 'aberto', 30), e('lucas', 'Lucas', 'falhou', 20, { falha: 'caixa_cheia' }), e('fernanda', 'Fernanda', 'entregue', 10),
  ];
  const descadastros: DescadastroEmail[] = [
    { id: 's1', nome: 'Rafael Exemplo', email: 'rafael@exemplo.invalid', como: 'link', campanha: 'Recompra · seis meses', em: atras(3 * DIA - 85) },
    { id: 's2', nome: 'Bruno Exemplo', email: 'bruno@exemplo.invalid', como: 'voltou', campanha: 'Recompra · seis meses', em: atras(3 * DIA - 60) },
    { id: 's3', nome: 'Elisa Exemplo', email: 'elisa@exemplo.invalid', como: 'equipe', campanha: null, em: atras(9 * DIA) },
  ];
  let regras: RegrasEmail = { respostasPara: 'atendimento@exemplo.invalid', emailsEquipe: ['equipe@exemplo.invalid'], intervaloDias: 14, pausarFalhasPct: 5, janelaPedidoDias: 7 }, versaoRegras = 1;
  const cota = { limiteContatos: 1000, usados: 320 }, testes: TesteEmail[] = [], idempotencias = new Map<string, { id: string; versao: number }>();
  /** Contatos novos de cada campanha, para a cota crescer só uma vez. */
  const novosDe = new Map<string, number>([['email-verao', 0]]);
  const campanha = (id: unknown) => campanhas.find(c => c.id === id) ?? falha('DISPARO_CAMPANHA_AUSENTE');
  const recentes = () => testes.filter(t => agora().getTime() - Date.parse(t.em) < HORAS_TESTE_EMAIL * 3600000);

  function conferir(l: ListaEmail): ConferenciaEmail {
    const quantos = new Map<MotivoExclusaoEmail, number>([['email_invalido', l.invalidos], ['repetido', l.repetidos]]), fora: ConferenciaEmail['fora'] = [];
    for (const c of l.contatos) { const motivo = Object.entries(FORA_POR_INICIO_EMAIL).find(([i]) => c.email.startsWith(i))?.[1]; if (motivo) { quantos.set(motivo, (quantos.get(motivo) ?? 0) + 1); if (fora.length < 100) fora.push({ ...c, motivo }); } }
    const exclusoes = [...quantos].filter(([, n]) => n > 0).map(([motivo, quantidade]) => ({ motivo, quantidade })), linhas = l.contatos.length + l.invalidos + l.repetidos;
    const recebem = linhas - exclusoes.reduce((s, x) => s + x.quantidade, 0);
    return { linhas, exclusoes, recebem, novos: recebem, fora };
  }
  function salvar(p: Record<string, unknown>) {
    const chave = typeof p.idempotencia === 'string' ? p.idempotencia : falha('DISPARO_IDEMPOTENCIA_INVALIDA');
    const repetido = idempotencias.get(chave); if (repetido) return { ...repetido, situacao: campanha(repetido.id).situacao };
    const antiga = p.versao === null ? null : campanha(p.id);
    if (antiga && !['rascunho', 'agendada'].includes(antiga.situacao)) falha('DISPARO_EDICAO_INVALIDA');
    if (antiga && antiga.versao !== p.versao || !antiga && campanhas.some(c => c.id === p.id)) falha('DISPARO_CAMPANHA_CONFLITO');
    const id = typeof p.id === 'string' && /^[a-z0-9-]{8,64}$/.test(p.id) ? p.id : falha('DISPARO_ID_INVALIDO');
    const nome = typeof p.nome === 'string' && p.nome.trim() && p.nome.length <= 120 ? p.nome.trim() : falha('DISPARO_NOME_INVALIDO');
    const c = validarConteudoEmail(p.conteudo), l = p.lista === null ? null : validarListaEmail(p.lista), conf = l && conferir(l);
    if (!antiga && !l) falha('DISPARO_LISTA_INVALIDA');
    const dias = p.dias === 1 || p.dias === 2 || p.dias === 3 ? p.dias : falha('DISPARO_RITMO_INVALIDO');
    const t = p.inicio === null ? null : typeof p.inicio === 'string' ? Date.parse(p.inicio) : NaN;
    if (t !== null && (!Number.isFinite(t) || t > agora().getTime() + 30 * 86400000)) falha('DISPARO_INICIO_INVALIDO');
    const contatos = conf ? conf.recebem : antiga!.naFila, novos = conf ? conf.novos : novosDe.get(id) ?? 0, enviar = p.enviar === true;
    if (enviar) {
      if (t !== null && t <= agora().getTime()) falha('DISPARO_INICIO_INVALIDO');
      if (pendenciasConteudoEmail(c).length) falha('DISPARO_EMAIL_CONTEUDO_INVALIDO');
      const mesmo = antiga?.situacao === 'agendada' && assinaturaConteudoEmail(antiga.conteudo) === assinaturaConteudoEmail(c);
      if (!mesmo && !recentes().some(x => x.assinatura === assinaturaConteudoEmail(c))) falha('DISPARO_EMAIL_TESTE_PENDENTE_INVALIDO');
      if (!contatos || p.confirmacao !== contatos) falha('DISPARO_CONFIRMACAO_INVALIDA');
      if (!cabeNaCotaEmail(cota, novos)) falha('DISPARO_EMAIL_COTA_INVALIDA');
      cota.usados += novos;
    }
    novosDe.set(id, enviar ? 0 : novos);
    const nova: CampanhaEmail = { motivoPausa: null, id, nome, conteudo: c, dias, situacao: !enviar ? 'rascunho' : t === null ? 'enviando' : 'agendada', lista: l?.nome ?? antiga?.lista ?? null, inicio: t === null ? (enviar ? agora().toISOString() : null) : new Date(t).toISOString(), criadaPor: antiga?.criadaPor ?? 'Usuário Exemplo', versao: (antiga?.versao ?? 0) + 1, naFila: contatos, numeros: { ...VAZIO, publico: contatos }, exclusoes: conf?.exclusoes ?? antiga?.exclusoes ?? [], falhas: [] };
    if (antiga) campanhas[campanhas.indexOf(antiga)] = nova; else campanhas.unshift(nova);
    idempotencias.set(chave, { id, versao: nova.versao });
    return { id, versao: nova.versao, situacao: nova.situacao };
  }
  function agir(p: Record<string, unknown>) {
    const c = campanha(p.id); if (p.versao !== c.versao) falha('DISPARO_CAMPANHA_CONFLITO');
    c.situacao = p.acao === 'pausar' && c.situacao === 'enviando' ? 'pausada' : p.acao === 'retomar' && c.situacao === 'pausada' ? 'enviando' : p.acao === 'cancelar' && !['concluida', 'cancelada'].includes(c.situacao) ? 'cancelada' : falha('DISPARO_ACAO_INVALIDA');
    c.versao++; return { versao: c.versao };
  }
  function feed(u: URL): FeedEmail {
    const periodo = u.searchParams.get('periodo') ?? 'hoje', filtro = (u.searchParams.get('filtro') ?? 'todos') as FiltroFeedEmail, id = u.searchParams.get('campanhaId') ?? '', busca = (u.searchParams.get('busca') ?? '').toLocaleLowerCase('pt-BR');
    if (!['hoje', '7d', '30d'].includes(periodo) || !Object.hasOwn(ALCANCE, filtro)) falha('DISPARO_FEED_INVALIDO');
    const desde = agora().getTime() - (periodo === 'hoje' ? 1 : periodo === '7d' ? 7 : 30) * 86400000;
    const numeros = campanhas.filter(c => (!id || c.id === id) && c.inicio && Date.parse(c.inicio) >= desde).reduce<NumerosEmail>((s, c) => { const r = { ...s }; for (const k of Object.keys(VAZIO) as (keyof NumerosEmail)[]) if (k === 'receita') r.receita = (Number(s.receita) + Number(c.numeros.receita)).toFixed(2); else r[k] = s[k] + c.numeros[k]; return r; }, VAZIO);
    return { numeros, registros: envios.filter(v => Date.parse(v.em) >= desde && (!id || v.campanhaId === id) && ALCANCE[filtro](v) && (!busca || `${v.nome} ${v.email}`.toLocaleLowerCase('pt-BR').includes(busca))) };
  }
  return {
    /** Devolve undefined quando a rota não é do canal. */
    rota(metodo: string, path: string, u: URL, corpo: Record<string, unknown>): unknown {
      const r = metodo + ' ' + path.replace('/disparos/email', '');
      if (r === 'GET ') return { envio: true, remetente: { nome: 'Grazing Table', endereco: 'contato@novidades.exemplo.invalid', dominioVerificado: false }, cota, campanhas, produtos: PRODUTOS_EMAIL_FICTICIOS, regras, versaoRegras, descadastros: { total: descadastros.length, registros: descadastros }, testes: recentes() } satisfies PainelEmail;
      if (r === 'GET /feed') return feed(u);
      if (r === 'POST /lista') return conferir(validarListaEmail(corpo.lista));
      // No servidor real a foto vira um link https; aqui ela volta como veio.
      if (r === 'POST /imagem') return { url: typeof corpo.imagem === 'string' && corpo.imagem.startsWith('data:image/') ? corpo.imagem : falha('DISPARO_EMAIL_IMAGEM_INVALIDA') };
      if (r === 'POST /teste') {
        const c = validarConteudoEmail(corpo.conteudo); if (pendenciasConteudoEmail(c).length) falha('DISPARO_EMAIL_CONTEUDO_INVALIDO');
        const email = typeof corpo.email === 'string' && regras.emailsEquipe.includes(emailDisparo(corpo.email) ?? '') ? corpo.email : falha('DISPARO_EMAIL_TESTE_INVALIDO');
        const teste = { assinatura: assinaturaConteudoEmail(c), email, em: agora().toISOString() }; testes.unshift(teste); return teste;
      }
      if (r === 'POST /campanha') return salvar(corpo);
      if (r === 'POST /campanha/acao') return agir(corpo);
      if (r === 'POST /regras') { if (corpo.versao !== versaoRegras) falha('DISPARO_REGRAS_CONFLITO'); regras = validarRegrasEmail(corpo.regras); return { versao: ++versaoRegras }; }
      return undefined;
    },
  };
}
