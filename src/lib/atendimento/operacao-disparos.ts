/**
 * Central de Disparos: mensagens de marketing para a base, pela API oficial da Meta,
 * no mesmo número da Donatella. Este arquivo é o contrato entre o painel e o servidor.
 * Fase 1: só o painel fictício responde a estas rotas; o servidor real ainda não.
 * O público vem de uma lista que a equipe monta e sobe (.csv ou números colados).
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
};
export const falhaDisparo = (codigo: string) => FALHAS_DISPARO[codigo] ?? `A Meta recusou a mensagem (código ${codigo}).`;

export type NumeroDisparo = { nome: string; telefone: string; qualidade: QualidadeNumeroDisparo; limiteDia: number | null; usadosHoje: number };
/** Receita em texto decimal ("3870.00"), como o valor dos cards do Pipeline. */
export type NumerosDisparo = { publico: number; enviados: number; entregues: number; lidos: number; responderam: number; descadastros: number; falharam: number; pedidos: number; receita: string };
export type QuantidadeMotivoDisparo = { motivo: MotivoExclusaoDisparo; quantidade: number };
export type CampanhaDisparo = {
  id: string; nome: string; situacao: SituacaoCampanhaDisparo; modeloNome: string | null; lista: string | null; inicio: string | null; criadaPor: string;
  ritmo: number; quemResponde: QuemRespondeDisparo; numeros: NumerosDisparo; exclusoes: QuantidadeMotivoDisparo[];
  falhas: { codigo: string; quantidade: number }[]; versao: number;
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
};
export type PainelDisparos = {
  numero: NumeroDisparo; campanhas: CampanhaDisparo[]; modelos: ModeloDisparo[];
  regras: RegrasDisparo; versaoRegras: number; descadastros: { total: number; registros: DescadastroDisparo[] };
};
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

/** Linhas que uma lista pode ter. O limite por campanha fica nas Regras. */
export const LIMITE_LISTA_DISPARO = 5000;
/** Quantos contatos de fora a conferência devolve para mostrar na tela. */
export const AMOSTRA_FORA_DISPARO = 100;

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
const brasil = (d: string) => /^55[1-9][1-9]\d{8,9}$/.test(d) && (d.length === 12 || d[4] === '9');
/** Celular com e sem o nono dígito é a mesma pessoa. */
export const chaveTelefoneDisparo = (t: string) => (t.length === 13 && t.startsWith('55') && t[4] === '9' ? t.slice(0, 4) + t.slice(5) : t);
export function formatarTelefoneDisparo(t: string) {
  const m = /^55(\d\d)(\d{4,5})(\d{4})$/.exec(t);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : '+' + t;
}
/** Primeiro nome para o {{1}}: "MARIA DA SILVA" vira "Maria". Vazio se parecer e-mail, número ou empresa. */
export function primeiroNomeDisparo(v: string) {
  const p = v.trim().split(/\s+/)[0]?.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '') ?? '';
  if (!p || p.length > 30 || /[\d@]/.test(v) || /\b(ltda|eireli|me|s\/?a)\b/i.test(v)) return '';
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
