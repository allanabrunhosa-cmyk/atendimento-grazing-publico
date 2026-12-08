/**
 * Central de Disparos: mensagens de marketing para a base, pela API oficial da Meta,
 * no mesmo número da Donatella. Este arquivo é o contrato entre o painel e o servidor.
 * Fase 1: só o painel fictício responde a estas rotas; o servidor real ainda não.
 */

export type QualidadeNumeroDisparo = 'alta' | 'media' | 'baixa' | 'desconhecida';
export type SituacaoCampanhaDisparo = 'rascunho' | 'agendada' | 'enviando' | 'pausada' | 'concluida' | 'cancelada';
export type SituacaoEnvioDisparo = 'na_fila' | 'enviado' | 'entregue' | 'lido' | 'falhou';
export type ComoSaiuDisparo = 'botao' | 'palavra' | 'equipe' | 'bloqueio';
export type QuemRespondeDisparo = 'donatella' | 'comercial';
export type RespondidoPorDisparo = 'donatella' | 'comercial' | 'suporte';
export type PeriodoDisparo = 'hoje' | '7d' | '30d';
export type FiltroFeedDisparo = 'todos' | 'responderam' | 'descadastros' | 'pedidos';
export type MotivoExclusaoDisparo = 'descadastrado' | 'recebeu_recente' | 'pedido_andamento' | 'orcamento_aberto' | 'atendimento_humano' | 'telefone_invalido' | 'equipe_interna';
export type AcaoCampanhaDisparo = 'pausar' | 'retomar' | 'cancelar';

export const SITUACOES_CAMPANHA: Record<SituacaoCampanhaDisparo, string> = { rascunho: 'Rascunho', agendada: 'Agendada', enviando: 'Enviando', pausada: 'Pausada', concluida: 'Concluída', cancelada: 'Cancelada' };
export const SITUACOES_ENVIO: Record<SituacaoEnvioDisparo, string> = { na_fila: 'Na fila', enviado: 'Enviado', entregue: 'Entregue', lido: 'Lido', falhou: 'Falhou' };
export const QUALIDADES_NUMERO: Record<QualidadeNumeroDisparo, string> = { alta: 'Alta', media: 'Média', baixa: 'Baixa', desconhecida: 'Sem informação' };
export const COMO_SAIU: Record<ComoSaiuDisparo, string> = { botao: 'Botão "Parar promoções"', palavra: 'Pediu por mensagem', equipe: 'Marcado pela equipe', bloqueio: 'Bloqueou o número' };
export const MOTIVOS_EXCLUSAO: Record<MotivoExclusaoDisparo, string> = {
  descadastrado: 'Descadastrados',
  recebeu_recente: 'Recebeu disparo há pouco tempo',
  pedido_andamento: 'Pedido em andamento',
  orcamento_aberto: 'Orçamento aberto no Pipeline',
  atendimento_humano: 'Conversa com humano ou chamado aberto',
  telefone_invalido: 'Telefone inválido ou sem WhatsApp',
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

export const PRODUTOS_FILTRO_DISPARO = ['Tábuas de frios', 'Grazing box', 'Café da manhã', 'Mesa posta', 'Kits presente'] as const;

export type NumeroDisparo = { nome: string; telefone: string; qualidade: QualidadeNumeroDisparo; limiteDia: number | null; usadosHoje: number };
/** Receita em texto decimal ("3870.00"), como o valor dos cards do Pipeline. */
export type NumerosDisparo = { publico: number; enviados: number; entregues: number; lidos: number; responderam: number; descadastros: number; falharam: number; pedidos: number; receita: string };
export type QuantidadeMotivoDisparo = { motivo: MotivoExclusaoDisparo; quantidade: number };
export type CampanhaDisparo = {
  id: string; nome: string; situacao: SituacaoCampanhaDisparo; modeloNome: string | null; inicio: string | null; criadaPor: string;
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
export type FiltrosPublicoDisparo = { base: 'clientes' | 'leads' | 'todos'; ultimaCompra: 'qualquer' | 'natal_passado' | 'mais_90_dias' | 'ultimos_12_meses'; produtos: string[]; tipo: 'todos' | 'pf' | 'pj' };
export type ContagemPublicoDisparo = { total: number; exclusoes: QuantidadeMotivoDisparo[]; recebem: number };
export type FeedDisparos = { numeros: NumerosDisparo; registros: EnvioDisparo[]; mais: boolean; pagina: number };
export type ConsultaFeedDisparos = { periodo: PeriodoDisparo; campanhaId: string; filtro: FiltroFeedDisparo; situacao: SituacaoEnvioDisparo | ''; busca: string; pagina: number };
export type NovaCampanhaDisparo = {
  id: string; nome: string; filtros: FiltrosPublicoDisparo; modeloId: string; variavel: 'primeiro_nome' | 'texto_fixo';
  quemResponde: QuemRespondeDisparo; inicio: string | null; ritmo: number; enviar: boolean; confirmacao: number; idempotencia: string;
};

export const FILTROS_PUBLICO_PADRAO: FiltrosPublicoDisparo = { base: 'clientes', ultimaCompra: 'qualquer', produtos: [], tipo: 'todos' };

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
