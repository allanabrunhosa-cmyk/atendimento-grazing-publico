import { calcularResultados, calendarioGrazing, intervaloResultados, lerFiltroResultados, minutosDeEspera, type CalendarioResultados, type EquipeResultado, type FatosResultados, type PainelResultados, type PassagemResultado } from '../../../src/lib/atendimento/operacao-resultados';

/** Aba Resultados no ambiente fictício. Os fatos são sorteados com semente fixa,
 * em memória: nenhuma venda, pessoa ou conversa é real. A conta é a do sistema. */
const MIN = 60000, DIA = 86400000;
const DIAS_FICTICIOS = 120;
/** As passagens fictícias começam 16 dias atrás, para a tela mostrar o aviso do período. */
const DIAS_PASSAGENS = 16;
/** Peso de cada hora do dia na chegada de conversas. */
const HORAS = [4, 2, 1, 0, 0, 1, 4, 10, 20, 29, 35, 36, 26, 25, 31, 33, 30, 28, 24, 22, 19, 16, 11, 5];
const MOTIVOS: [string, EquipeResultado, number][] = [['HUMANO_SOLICITADO', 'comercial', 30], ['RESPOSTA_REDIGIDA_SEM_FUNDAMENTO', 'suporte', 24], ['RESPOSTA_REDIGIDA_SEM_FUNDAMENTO', 'comercial', 19], ['ORCAMENTO', 'comercial', 15], ['DIFICULDADE_NO_SITE', 'comercial', 8], ['RECLAMACAO', 'suporte', 4]];
const ESPERAS: [number, number, number][] = [[1, 5, 22], [5, 15, 29], [15, 30, 23], [30, 60, 16], [60, 150, 10]];
const PESSOAS: [string, number][] = [['Atendente A', 42], ['Atendente B', 35], ['Atendente C', 23]];

function sorteio(semente: number) {
  let s = semente;
  const n = () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
  const peso = (pesos: number[]) => { let r = n() * pesos.reduce((a, b) => a + b, 0); return Math.max(0, pesos.findIndex(p => (r -= p) < 0)); };
  return { n, entre: (a: number, b: number) => a + n() * (b - a), peso };
}

/** O instante em que a equipe completa esses minutos de expediente. */
function responderEm(equipe: EquipeResultado, abertura: number, minutos: number, c: CalendarioResultados) {
  let a = abertura, b = abertura + 5 * DIA;
  while (b - a > 1000) { const m = (a + b) / 2; if (minutosDeEspera(equipe, new Date(abertura).toISOString(), new Date(m).toISOString(), c) >= minutos) b = m; else a = m; }
  return b;
}

export function fatosFicticios(agora: Date, calendario: CalendarioResultados): FatosResultados {
  const r = sorteio(20261216), fim = agora.getTime(), iso = (ms: number) => new Date(ms).toISOString();
  const hoje = Date.parse(iso(fim - 3 * 3600000).slice(0, 10) + 'T00:00:00-03:00'), desde = hoje - DIAS_PASSAGENS * DIA;
  const f: FatosResultados = { passagens: [], vendas: [], conversas: [], chegadas: [], custoUsd: '148.20', comEquipe: 11, orcamentos: { quantidade: 9, valor: '21400.00' }, passagensDesde: iso(desde), lendoPedidos: false };
  for (let d = DIAS_FICTICIOS; d >= 0; d--) {
    for (let k = 0, total = Math.round(r.entre(10, 18)); k < total; k++) {
      const chegada = hoje - d * DIA + r.peso(HORAS) * 3600000 + r.n() * 3600000, id = `demo-resultado-${d}-${k}`;
      const passou = r.n() < 0.21, comprou = r.n() < 0.18, [motivo, equipe] = MOTIVOS[r.peso(MOTIVOS.map(m => m[2]))], [de, ate] = ESPERAS[r.peso(ESPERAS.map(e => e[2]))];
      const espera = r.entre(de, ate), semResposta = r.n() < 0.05, pessoa = PESSOAS[r.peso(PESSOAS.map(p => p[1]))][0], valor = r.entre(180, passou ? 900 : 620), depois = r.entre(30, 3 * 24 * 60);
      // Chegadas de hoje que ainda não aconteceram e as três esperas abaixo ficam de fora.
      if (chegada > fim - 40 * MIN) continue;
      const passagem = chegada + 3 * MIN, resposta = responderEm(equipe, passagem, espera, calendario);
      const respondida = passou && !semResposta && resposta <= fim;
      f.chegadas.push(iso(chegada)); f.conversas.push({ id, donatella: true, equipe: respondida });
      if (passou && passagem >= desde) f.passagens.push({ conversaId: id, equipe, motivo, abertaEm: iso(passagem), estado: semResposta ? 'expirado' : 'assumido', respostaEm: respondida ? iso(resposta) : null, respondidaPor: respondida ? pessoa : null, retomadaEm: null });
      const compra = (respondida ? resposta : chegada) + depois * MIN;
      if (comprou && compra <= fim) f.vendas.push({ em: iso(compra), valor: valor.toFixed(2), lancadaPelaEquipe: false, contatos: { cliente: iso(chegada), donatella: iso(chegada + MIN), equipe: respondida ? iso(resposta) : null } });
    }
    if (r.n() < 0.9) { const em = hoje - d * DIA + r.entre(9, 18) * 3600000, valor = r.entre(450, 2100).toFixed(2); if (em <= fim) f.vendas.push({ em: iso(em), valor, lancadaPelaEquipe: true, contatos: { cliente: null, donatella: null, equipe: null } }); }
    // Quem compra sem conversar existe na loja, mas não entra no painel.
    const semConversa = hoje - d * DIA + 12 * 3600000; if (semConversa <= fim) f.vendas.push({ em: iso(semConversa), valor: '390.00', lancadaPelaEquipe: false, contatos: { cliente: null, donatella: null, equipe: null } });
  }
  const espera = (n: number, minutos: number, equipe: EquipeResultado, motivo: string): PassagemResultado => ({ conversaId: `demo-resultado-agora-${n}`, equipe, motivo, abertaEm: iso(fim - minutos * MIN), estado: 'aberto', respostaEm: null, respondidaPor: null, retomadaEm: null });
  f.passagens.push(espera(1, 22, 'comercial', 'ORCAMENTO'), espera(2, 9, 'suporte', 'RECLAMACAO'), espera(3, 4, 'comercial', 'HUMANO_SOLICITADO'));
  for (const p of f.passagens.slice(-3)) { f.chegadas.push(p.abertaEm); f.conversas.push({ id: p.conversaId, donatella: true, equipe: false }); }
  return f;
}

export function criarResultadosFicticios(agora: () => Date) {
  return {
    painel(u: URL): PainelResultados {
      const em = agora(), filtro = lerFiltroResultados(u.searchParams, em), { inicio, fim } = intervaloResultados(filtro, em), calendario = calendarioGrazing(new Date(em.getTime() - DIAS_FICTICIOS * DIA), em), f = fatosFicticios(em, calendario);
      const dentro = (s: string) => s >= inicio.toISOString() && s <= fim.toISOString(), dias = Math.ceil((fim.getTime() - inicio.getTime()) / DIA);
      return calcularResultados({ ...f, conversas: f.conversas.filter((_, i) => dentro(f.chegadas[i])), custoUsd: (dias * 4.94).toFixed(2) }, { filtro, agora: em, calendario });
    },
  };
}
