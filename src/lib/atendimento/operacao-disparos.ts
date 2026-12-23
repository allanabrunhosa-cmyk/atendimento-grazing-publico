/**
 * Central de Disparos: mensagens de marketing para a base, pela API oficial da Meta,
 * no mesmo número da Donatella. Este arquivo é o contrato entre o painel e o servidor.
 * O público vem de uma lista que a equipe monta e sobe (.csv ou números colados).
 * O servidor confere a lista, guarda rascunhos e regras e envia pela fila do Chat,
 * no ritmo e no horário das Regras, quando o envio está ligado na configuração.
 */

export type QualidadeNumeroDisparo = 'alta' | 'media' | 'baixa' | 'desconhecida';
export type SituacaoCampanhaDisparo = 'rascunho' | 'agendada' | 'enviando' | 'pausada' | 'concluida' | 'cancelada';
export type SituacaoEnvioDisparo = 'na_fila' | 'enviado' | 'entregue' | 'lido' | 'falhou';
export type ComoSaiuDisparo = 'botao' | 'palavra' | 'equipe' | 'bloqueio';
export type QuemRespondeDisparo = 'donatella' | 'comercial';
export type RespondidoPorDisparo = 'donatella' | 'comercial' | 'suporte';
export type PeriodoDisparo = 'hoje' | '7d' | '30d';
export type FiltroFeedDisparo = 'todos' | 'responderam' | 'descadastros' | 'pedidos';
export type MotivoExclusaoDisparo = 'telefone_invalido' | 'repetido' | 'descadastrado' | 'recebeu_recente' | 'pedido_andamento' | 'orcamento_aberto' | 'atendimento_humano' | 'equipe_interna';
export type AcaoCampanhaDisparo = 'pausar' | 'retomar' | 'cancelar';

export const SITUACOES_CAMPANHA: Record<SituacaoCampanhaDisparo, string> = { rascunho: 'Rascunho', agendada: 'Agendada', enviando: 'Enviando', pausada: 'Pausada', concluida: 'Concluída', cancelada: 'Cancelada' };
export const SITUACOES_ENVIO: Record<SituacaoEnvioDisparo, string> = { na_fila: 'Na fila', enviado: 'Enviado', entregue: 'Entregue', lido: 'Lido', falhou: 'Falhou' };
export const QUALIDADES_NUMERO: Record<QualidadeNumeroDisparo, string> = { alta: 'Alta', media: 'Média', baixa: 'Baixa', desconhecida: 'Sem informação' };
export const COMO_SAIU: Record<ComoSaiuDisparo, string> = { botao: 'Botão "Parar promoções"', palavra: 'Pediu por mensagem', equipe: 'Marcado pela equipe', bloqueio: 'Bloqueou o número' };
export const MOTIVOS_EXCLUSAO: Record<MotivoExclusaoDisparo, string> = {
  telefone_invalido: 'Telefone inválido',
  repetido: 'Repetido na lista',
  descadastrado: 'Descadastrados',
  recebeu_recente: 'Recebeu disparo há pouco tempo',
  pedido_andamento: 'Pedido em andamento',
  orcamento_aberto: 'Orçamento aberto no Pipeline',
  atendimento_humano: 'Conversa com humano ou chamado aberto',
  equipe_interna: 'Equipe interna e números de teste',
};
/** Códigos de recusa da Meta mais comuns em disparos de marketing. */
export const FALHAS_DISPARO: Record<string, string> = {
  '131049': 'A Meta segurou a mensagem: limite de marketing para esta pessoa. Não é reenviada nesta campanha.',
  '131026': 'Este número não tem WhatsApp ou não aceita a mensagem.',
  '131047': 'Fora da janela de 24 horas sem template.',
  '131050': 'A pessoa pediu à Meta para não receber marketing desta empresa.',
  '131048': 'A Meta limitou o número por denúncias de spam.',
  '131056': 'Mensagens demais para a mesma pessoa em pouco tempo.',
  '130472': 'A pessoa está num teste da Meta que segura marketing.',
  '131053': 'A Meta não conseguiu carregar a imagem do template.',
  CONTATO_CONFLITO: 'O telefone está em mais de um contato do Chat. Não foi enviado.',
  CANCELADO: 'Cancelada antes de sair.',
};
export const falhaDisparo = (codigo: string) => FALHAS_DISPARO[codigo] ?? (/^\d+$/.test(codigo) ? `A Meta recusou a mensagem (código ${codigo}).` : `Não saiu (${codigo}).`);
/** Códigos da Meta que não dizem nada sobre a campanha: são limite ou escolha da pessoa.
 * Não contam para a pausa por falhas. */
export const FALHAS_PESSOA_DISPARO = ['131049', '131050', '131026', '131056', '130472'];
/** Por que a campanha parou sozinha. */
export const MOTIVOS_PAUSA_DISPARO: Record<string, string> = {
  QUALIDADE_CAIU: 'A qualidade do número caiu na Meta. Confira antes de retomar.',
  FALHAS_ACIMA: 'Muitas mensagens falharam, acima do limite das Regras.',
  DESCADASTROS_ACIMA: 'Muita gente pediu para sair, acima do limite das Regras.',
  ENVIO_DESLIGADO: 'O envio foi desligado no servidor.',
  FILA_RECUSOU: 'O Chat recusou colocar o próximo contato na fila. Confira o registro do servidor antes de retomar.',
};
export const motivoPausaDisparo = (codigo: string) => MOTIVOS_PAUSA_DISPARO[codigo] ?? (/^META_\d+$/.test(codigo) ? `A Meta recusou com o código ${codigo.slice(5)}, que afeta a campanha toda. Confira antes de retomar.` : `Parou sozinha (${codigo}).`);
/** Valor do {{1}} quando a campanha usa texto fixo, ou quando o contato não tem nome. */
export const TEXTO_FIXO_DISPARO = 'tudo bem';
export const valorVariavelDisparo = (variavel: 'primeiro_nome' | 'texto_fixo', nome: string) => (variavel === 'primeiro_nome' && nome.trim() ? nome.trim() : TEXTO_FIXO_DISPARO);
/** Resposta a quem pediu para sair, quando as Regras pedem confirmação. */
export const TEXTO_CONFIRMACAO_SAIDA_DISPARO = 'Pronto, você não vai mais receber nossas promoções por aqui. Se precisar de algo, é só chamar.';
/** Mensagem inteira igual a uma palavra de saída das Regras, sem acento, pontuação ou maiúsculas. */
export function pedidoSaidaDisparo(texto: string, palavras: string[]) {
  const limpar = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  const t = limpar(texto);
  return !!t && t.length <= 60 && palavras.some(p => limpar(p) === t);
}

export type NumeroDisparo = { nome: string; telefone: string; qualidade: QualidadeNumeroDisparo; limiteDia: number | null; usadosHoje: number };
/** Receita em texto decimal ("3870.00"), como o valor dos cards do Pipeline. */
export type NumerosDisparo = { publico: number; enviados: number; entregues: number; lidos: number; responderam: number; descadastros: number; falharam: number; pedidos: number; receita: string };
export type QuantidadeMotivoDisparo = { motivo: MotivoExclusaoDisparo; quantidade: number };
export type CampanhaDisparo = {
  id: string; nome: string; situacao: SituacaoCampanhaDisparo; modeloId: string | null; modeloNome: string | null; variavel: 'primeiro_nome' | 'texto_fixo'; lista: string | null; inicio: string | null; criadaPor: string;
  ritmo: number; quemResponde: QuemRespondeDisparo; numeros: NumerosDisparo; exclusoes: QuantidadeMotivoDisparo[];
  falhas: { codigo: string; quantidade: number }[]; versao: number;
  /** Contatos que ainda não saíram e o motivo de a campanha ter parado sozinha. */
  naFila: number; motivoPausa: string | null;
};
export type BotaoModeloDisparo = { tipo: 'url' | 'resposta' | 'parar'; texto: string };
export type ModeloDisparo = { id: string; nome: string; categoria: string; imagem: boolean; corpo: string; botoes: BotaoModeloDisparo[]; variaveis: number };
export type EnvioDisparo = {
  id: string; campanhaId: string; campanha: string; nome: string; telefone: string; situacao: SituacaoEnvioDisparo; em: string;
  resposta: string | null; respondidoPor: RespondidoPorDisparo | null; reacao: boolean; chamado: boolean;
  descadastro: ComoSaiuDisparo | null; pedido: { numero: string; valor: string } | null; falha: string | null; conversaId: string | null;
};
export type DescadastroDisparo = { id: string; nome: string; telefone: string; como: ComoSaiuDisparo; detalhe: string; campanha: string | null; em: string };
export type RegrasDisparo = {
  dias: 'seg_sab' | 'seg_sex' | 'todos'; inicio: number; fim: number;
  maxPorCliente: number; intervaloDias: number; ritmo: number; pausarFalhasPct: number;
  pausarQualidade: boolean; pausarDescadastroPct: number; limiteInicial: number;
  excluirPedidoAndamento: boolean; excluirOrcamentoAberto: boolean; excluirAtendimentoHumano: boolean; excluirEquipeInterna: boolean;
  palavras: string[]; confirmarSaida: boolean; janelaPedidoDias: number; contarUtm: boolean;
  /** Telefones da equipe e de teste, só dígitos com DDI. Os do plantão de chamados contam sozinhos. */
  numerosEquipe: string[];
};
/** Teste enviado a um número da equipe nas últimas horas. Enviar a campanha exige um do mesmo template. */
export type TesteDisparo = { modeloId: string; telefone: string; em: string; autor: string };
/** envio: false enquanto o servidor só guarda rascunhos (teste e disparo ficam desligados). */
export type PainelDisparos = {
  envio: boolean; numero: NumeroDisparo; campanhas: CampanhaDisparo[]; modelos: ModeloDisparo[];
  regras: RegrasDisparo; versaoRegras: number; descadastros: { total: number; registros: DescadastroDisparo[] };
  testes: TesteDisparo[];
};
/** Quanto tempo um teste vale para liberar o envio de campanhas com o mesmo template. */
export const HORAS_TESTE_DISPARO = 24;
/** Sem limite informado pela Meta, o envio usa o menor nível (250 por dia). E fica sempre
 * 20% abaixo do limite, porque a conta da Meta inclui outras conversas do mesmo número. */
export const LIMITE_PADRAO_DISPARO = 250, FOLGA_LIMITE_DISPARO = 0.8;
export const capacidadeHojeDisparo = (limiteDia: number | null) => Math.floor((limiteDia ?? LIMITE_PADRAO_DISPARO) * FOLGA_LIMITE_DISPARO);
export type PedidoTesteDisparo = { modeloId: string; variavel: 'primeiro_nome' | 'texto_fixo'; telefone: string; idempotencia: string };
/** Envio de um rascunho já salvo: começa agora (inicio null) ou na hora marcada. */
export type EnvioCampanhaDisparo = { id: string; versao: number; inicio: string | null; confirmacao: number; idempotencia: string };
/** Contato da lista: telefone só com dígitos e com DDI (5511987654321) e o primeiro nome, ou vazio. */
export type ContatoListaDisparo = { telefone: string; nome: string };
/** Lista já lida no navegador: só os telefones válidos e sem repetição, mais o que ficou de fora na leitura. */
export type ListaDisparo = { nome: string; contatos: ContatoListaDisparo[]; invalidos: number; repetidos: number };
export type ForaListaDisparo = { nome: string; telefone: string; motivo: MotivoExclusaoDisparo };
/** Conferência do servidor: quem sai por regra da casa e quantos recebem. */
export type ConferenciaListaDisparo = { linhas: number; exclusoes: QuantidadeMotivoDisparo[]; recebem: number; fora: ForaListaDisparo[] };
export type FeedDisparos = { numeros: NumerosDisparo; registros: EnvioDisparo[]; mais: boolean; pagina: number };
export type ConsultaFeedDisparos = { periodo: PeriodoDisparo; campanhaId: string; filtro: FiltroFeedDisparo; situacao: SituacaoEnvioDisparo | ''; busca: string; pagina: number };
export type NovaCampanhaDisparo = {
  id: string; nome: string; lista: ListaDisparo; modeloId: string; variavel: 'primeiro_nome' | 'texto_fixo';
  quemResponde: QuemRespondeDisparo; inicio: string | null; ritmo: number; enviar: boolean; confirmacao: number; idempotencia: string;
};
/** Edição de rascunho ou de campanha agendada que ainda não começou. Com lista null, os
 * contatos já conferidos ficam como estão. Com enviar false, a campanha volta a rascunho. */
export type EdicaoCampanhaDisparo = Omit<NovaCampanhaDisparo, 'lista'> & { versao: number; lista: ListaDisparo | null };
/** Situações em que a campanha ainda pode ser editada. */
export const campanhaEditavelDisparo = (situacao: SituacaoCampanhaDisparo) => situacao === 'rascunho' || situacao === 'agendada';
/** Campanha agendada que continua com o mesmo template e a mesma variável: o teste feito ao
 * agendar ainda vale, então mudar data, hora, nome, ritmo ou lista não pede teste novo. */
export const mesmaMensagemDisparo = (c: { situacao: SituacaoCampanhaDisparo; modeloId: string | null; variavel: string }, modeloId: string, variavel: string) =>
  c.situacao === 'agendada' && c.modeloId === modeloId && c.variavel === variavel;

/** Linhas que uma lista pode ter. O limite por campanha fica nas Regras. */
export const LIMITE_LISTA_DISPARO = 5000;
/** Quantos contatos de fora a conferência devolve para mostrar na tela. */
export const AMOSTRA_FORA_DISPARO = 100;
/** Quantos números de equipe e de teste as regras guardam. */
export const LIMITE_NUMEROS_EQUIPE_DISPARO = 50;
export const RITMOS_DISPARO = [10, 20, 30, 40, 50, 60];

export const REGRAS_DISPARO_PADRAO: RegrasDisparo = {
  dias: 'seg_sab', inicio: 9, fim: 20, maxPorCliente: 1, intervaloDias: 7, ritmo: 30, pausarFalhasPct: 10,
  pausarQualidade: true, pausarDescadastroPct: 3, limiteInicial: 500,
  excluirPedidoAndamento: true, excluirOrcamentoAberto: true, excluirAtendimentoHumano: true, excluirEquipeInterna: true,
  palavras: ['parar', 'sair', 'descadastrar', 'não quero mais', 'pare de mandar', 'remover'], confirmarSaida: true, janelaPedidoDias: 3, contarUtm: true,
  numerosEquipe: [],
};

/**
 * Telefone como a Meta usa: só dígitos, com DDI. Sem "+", vale o Brasil: DDD com
 * dois dígitos e número de 8 ou 9 dígitos. Com "+", aceita outros países.
 */
export function telefoneDisparo(v: string): string | null {
  const s = v.trim();
  if (!s || s.length > 40 || !/^[+\d().\-\s]+$/.test(s)) return null;
  let d = s.replace(/\D/g, '');
  if (s.includes('+')) return /^\+[^+]+$/.test(s) && /^[1-9]\d{7,14}$/.test(d) && (!d.startsWith('55') || brasil(d)) ? d : null;
  if (d.startsWith('0') && (d.length === 11 || d.length === 12)) d = d.slice(1);
  if (d.length === 10 || d.length === 11) d = '55' + d;
  return brasil(d) ? d : null;
}
/** Telefone já normalizado (só dígitos, com DDI), como o painel manda ao servidor. */
export const telefoneValidoDisparo = (t: unknown): t is string => typeof t === 'string' && telefoneDisparo('+' + t) === t;
const brasil = (d: string) => /^55[1-9][1-9]\d{8,9}$/.test(d) && (d.length === 12 || d[4] === '9');
/** Celular com e sem o nono dígito é a mesma pessoa. Mesma forma canônica do Chat
 * (telefoneCanonico): tira o 9 só de celular que antes tinha 8 dígitos (6 a 9). */
export const chaveTelefoneDisparo = (t: string) => t.replace(/^55(\d{2})9([6-9]\d{7})$/, '55$1$2');
export function formatarTelefoneDisparo(t: string) {
  const m = /^55(\d\d)(\d{4,5})(\d{4})$/.exec(t);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : '+' + t;
}
/** Primeiro nome para o {{1}}: "MARIA DA SILVA" vira "Maria". Vazio se parecer e-mail, número ou empresa. */
export function primeiroNomeDisparo(v: string) {
  const p = v.trim().split(/\s+/)[0]?.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '') ?? '';
  // Fronteira por letra (com acento): "Eloísa" não é "S/A", "Maísa" não é "ME".
  if (!p || p.length > 30 || /[\d@]/.test(v) || /(?<!\p{L})(ltda|eireli|me|s\/?a)(?!\p{L})/iu.test(v)) return '';
  return p.charAt(0).toLocaleUpperCase('pt-BR') + p.slice(1).toLocaleLowerCase('pt-BR');
}

/** Lê .csv ou texto colado: acha o separador (; , ou tab), respeita aspas e ignora linhas vazias. */
export function tabelaListaDisparo(texto: string): string[][] {
  const t = texto.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const primeira = t.split('\n').find(l => l.trim()) ?? '';
  const sep = [';', '\t', ','].map(c => [c, primeira.split(c).length - 1] as const).sort((a, b) => b[1] - a[1]).find(([, n]) => n > 0)?.[0] ?? null;
  const linhas: string[][] = [];
  let linha: string[] = [], campo = '', aspas = false;
  const fechar = () => { linha.push(campo.trim()); campo = ''; };
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (aspas) { if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') aspas = false; else campo += c; }
    else if (c === '"' && !campo.trim()) aspas = true;
    else if (c === sep) fechar();
    else if (c === '\n') { fechar(); if (linha.some(Boolean)) linhas.push(linha); linha = []; }
    else campo += c;
  }
  fechar(); if (linha.some(Boolean)) linhas.push(linha);
  return linhas;
}
export type ColunasListaDisparo = { cabecalho: boolean; titulos: string[]; telefone: number; nome: number | null };
const TITULO_TELEFONE = /whats|celular|telefone|fone|phone|n[uú]mero|^tel\b/i;
const TITULOS_NOME = [/chamar|primeiro nome|first ?name/i, /^nome|nome$|name/i, /cliente|contato/i];
const temTelefone = (v: string) => !!telefoneDisparo(v) || !!telefoneNoTexto(v);
/** Telefone escrito junto com o nome, como em "Maria 11 98765-4321". */
function telefoneNoTexto(v: string) { const m = /\+?\d[\d\s().-]{7,}\d/.exec(v); const t = m && telefoneDisparo(m[0]); return t && m ? { telefone: t, resto: (v.slice(0, m.index) + ' ' + v.slice(m.index + m[0].length)).replace(/[;,|–-]+/g, ' ').trim() } : null; }
/** Acha a coluna do telefone e a do nome, pelo título ou pelo conteúdo. */
export function colunasListaDisparo(linhas: string[][]): ColunasListaDisparo | null {
  if (!linhas.length) return null;
  const largura = Math.max(...linhas.slice(0, 50).map(l => l.length));
  const cabecalho = !linhas[0].some(temTelefone) && linhas[0].some(c => /\p{L}/u.test(c));
  const titulos = Array.from({ length: largura }, (_, i) => (cabecalho ? linhas[0][i] : '') || `Coluna ${i + 1}`);
  const dados = linhas.slice(cabecalho ? 1 : 0, cabecalho ? 51 : 50);
  const contagem = (teste: (v: string) => boolean) => titulos.map((_, i) => dados.filter(l => teste(l[i] ?? '')).length);
  const porTitulo = cabecalho ? titulos.findIndex(t => TITULO_TELEFONE.test(t)) : -1;
  const telefones = contagem(temTelefone), melhor = telefones.indexOf(Math.max(...telefones));
  const telefone = porTitulo >= 0 && telefones[porTitulo] > 0 ? porTitulo : telefones[melhor] > 0 ? melhor : -1;
  if (telefone < 0) return null;
  let nome: number | null = null;
  if (cabecalho) for (const r of TITULOS_NOME) { const i = titulos.findIndex((t, k) => k !== telefone && r.test(t)); if (i >= 0) { nome = i; break; } }
  if (nome === null) { const letras = contagem(v => /\p{L}/u.test(v) && !v.includes('@') && !temTelefone(v)); letras[telefone] = 0; const i = letras.indexOf(Math.max(...letras)); nome = letras[i] > 0 ? i : null; }
  return { cabecalho, titulos, telefone, nome };
}
export type LeituraListaDisparo = { linhas: number; contatos: ContatoListaDisparo[]; invalidos: string[]; repetidos: number };
/** Só telefones válidos e sem repetição. Os inválidos voltam como vieram, para a tela mostrar. */
export function contatosListaDisparo(linhas: string[][], c: ColunasListaDisparo): LeituraListaDisparo {
  const dados = linhas.slice(c.cabecalho ? 1 : 0), vistos = new Set<string>(), contatos: ContatoListaDisparo[] = [], invalidos: string[] = [];
  let repetidos = 0;
  for (const l of dados) {
    const celula = l[c.telefone] ?? '', junto = telefoneDisparo(celula) ? null : telefoneNoTexto(celula);
    const telefone = telefoneDisparo(celula) ?? junto?.telefone ?? null;
    if (!telefone) { invalidos.push(celula || l.filter(Boolean).join(' · ')); continue; }
    const chave = chaveTelefoneDisparo(telefone);
    if (vistos.has(chave)) { repetidos++; continue; }
    vistos.add(chave);
    contatos.push({ telefone, nome: primeiroNomeDisparo(c.nome !== null ? l[c.nome] ?? '' : junto?.resto ?? '') });
  }
  return { linhas: dados.length, contatos, invalidos, repetidos };
}

const recusar = (codigo: string): never => { throw Error(codigo); };
const registro = (v: unknown, codigo: string) => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : recusar(codigo));
/** Lista como o painel manda: telefones já normalizados, sem repetição, nome curto.
 * O servidor e o modo fictício recusam do mesmo jeito. */
export function validarListaDisparo(v: unknown): ListaDisparo {
  const o = registro(v, 'DISPARO_LISTA_INVALIDA');
  if (Object.keys(o).some(k => !['nome', 'contatos', 'invalidos', 'repetidos'].includes(k))) recusar('DISPARO_LISTA_INVALIDA');
  const contatos = Array.isArray(o.contatos) && o.contatos.length >= 1 && o.contatos.length <= LIMITE_LISTA_DISPARO ? o.contatos as unknown[] : recusar('DISPARO_LISTA_INVALIDA');
  const inteiro = (n: unknown) => (Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) <= LIMITE_LISTA_DISPARO ? n as number : recusar('DISPARO_LISTA_INVALIDA'));
  const nome = typeof o.nome === 'string' && o.nome.trim() && o.nome.length <= 120 && !/[\x00-\x1f]/.test(o.nome) ? o.nome.trim() : recusar('DISPARO_LISTA_INVALIDA');
  const vistos = new Set<string>();
  const lidos = contatos.map(c => {
    const x = registro(c, 'DISPARO_LISTA_INVALIDA');
    if (!telefoneValidoDisparo(x.telefone) || typeof x.nome !== 'string' || x.nome.length > 30 || /[\x00-\x1f]/.test(x.nome)) recusar('DISPARO_LISTA_INVALIDA');
    const chave = chaveTelefoneDisparo(x.telefone as string); if (vistos.has(chave)) recusar('DISPARO_LISTA_INVALIDA'); vistos.add(chave);
    return { telefone: x.telefone as string, nome: x.nome as string };
  });
  return { nome, contatos: lidos, invalidos: inteiro(o.invalidos), repetidos: inteiro(o.repetidos) };
}
/** Regras como o painel manda. Palavras ficam em minúsculas e sem espaço nas pontas. */
export function validarRegrasDisparo(v: unknown): RegrasDisparo {
  const r = registro(v, 'DISPARO_REGRAS_INVALIDAS');
  const chaves = Object.keys(REGRAS_DISPARO_PADRAO);
  if (Object.keys(r).length !== chaves.length || Object.keys(r).some(k => !chaves.includes(k))) recusar('DISPARO_REGRAS_INVALIDAS');
  const inteiro = (x: unknown, min: number, max: number) => Number.isSafeInteger(x) && (x as number) >= min && (x as number) <= max;
  const sim = (x: unknown) => typeof x === 'boolean';
  const numeros = r.numerosEquipe, palavras = r.palavras;
  if (!['seg_sab', 'seg_sex', 'todos'].includes(r.dias as string) || !inteiro(r.inicio, 6, 22) || !inteiro(r.fim, 7, 23) || (r.fim as number) <= (r.inicio as number)
    || !inteiro(r.maxPorCliente, 1, 3) || !inteiro(r.intervaloDias, 1, 30) || !RITMOS_DISPARO.includes(r.ritmo as number) || !inteiro(r.pausarFalhasPct, 1, 50)
    || !inteiro(r.pausarDescadastroPct, 1, 20) || !inteiro(r.limiteInicial, 50, LIMITE_LISTA_DISPARO) || !inteiro(r.janelaPedidoDias, 1, 14)
    || ![r.pausarQualidade, r.excluirPedidoAndamento, r.excluirOrcamentoAberto, r.excluirAtendimentoHumano, r.excluirEquipeInterna, r.confirmarSaida, r.contarUtm].every(sim)
    || !Array.isArray(palavras) || !palavras.length || palavras.length > 30 || palavras.some(w => typeof w !== 'string' || !w.trim() || w.length > 40 || /[\x00-\x1f]/.test(w))
    || !Array.isArray(numeros) || numeros.length > LIMITE_NUMEROS_EQUIPE_DISPARO || numeros.some(t => !telefoneValidoDisparo(t))) recusar('DISPARO_REGRAS_INVALIDAS');
  return {
    ...(r as RegrasDisparo),
    palavras: [...new Set((palavras as string[]).map(w => w.trim().toLocaleLowerCase('pt-BR')))],
    numerosEquipe: (numeros as string[]).filter((t, i, todos) => todos.findIndex(x => chaveTelefoneDisparo(x) === chaveTelefoneDisparo(t)) === i),
  };
}
/** Regras guardadas, completadas com o padrão: uma regra nova não quebra as antigas. */
export function regrasGuardadasDisparo(v: unknown): RegrasDisparo {
  const guardadas = v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
  try { return validarRegrasDisparo({ ...REGRAS_DISPARO_PADRAO, ...Object.fromEntries(Object.entries(guardadas).filter(([k]) => k in REGRAS_DISPARO_PADRAO)) }); }
  catch { return { ...REGRAS_DISPARO_PADRAO }; }
}

/** Minutos para enviar a campanha no ritmo escolhido. */
export const minutosDisparo = (contatos: number, ritmo: number) => (contatos > 0 && ritmo > 0 ? Math.ceil(contatos / ritmo) : 0);
export function duracaoDisparo(contatos: number, ritmo: number) {
  const m = minutosDisparo(contatos, ritmo);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
}
/** Parte inteira de a/b em porcentagem; zero quando não há base. */
export const porcentagemDisparo = (a: number, b: number) => (b > 0 ? Math.round((a * 100) / b) : 0);
/** Nome da campanha como vai na utm_campaign: sem acento, minúsculo, com hífens. */
export const slugCampanhaDisparo = (nome: string) => nome.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'campanha';
/** Marcação que entra no final variável do link do botão, para o pedido no site contar para a campanha. */
export const marcacaoCampanhaDisparo = (nome: string) => `utm_source=whatsapp&utm_medium=disparo&utm_campaign=${slugCampanhaDisparo(nome)}`;
