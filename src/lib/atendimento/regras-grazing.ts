import type { FonteIA } from './ia-orquestrador';

/** Regras da Grazing: vetos escritos pela equipe. Entram no fim das instruções de
 * toda resposta e valem por cima do prompt central, do tom, das skills e das
 * fontes. As regras do sistema (fatos só das fontes, formato, apoio humano)
 * continuam no código e não dependem deste texto. */
/** `cidades`: onde a Grazing entrega (veto 8). Sem lista salva, vale a padrão. */
export type RegrasGrazingAgente = { texto: string; cidades?: string[] };
export const LIMITE_REGRAS_GRAZING = 4000;
export const LIMITE_CIDADES_ENTREGA = 40;
/** Cidades decididas pelo usuário em 09/12/2026: as das listas do site, com o ABC separado. */
export const CIDADES_ENTREGA_PADRAO: readonly string[] = ['São Paulo', 'Santo André', 'São Bernardo do Campo', 'São Caetano do Sul', 'Diadema', 'Mauá', 'Guarulhos', 'Osasco', 'Barueri', 'Santana de Parnaíba', 'Carapicuíba', 'Cotia'];
/** Nome de cidade: letras, espaço, hífen e apóstrofo. */
export const NOME_CIDADE = /^[\p{L}][\p{L}' -]{1,59}$/u;
export const cidadesDasRegras = (r: Pick<RegrasGrazingAgente, 'cidades'> | null | undefined): readonly string[] => r?.cidades?.length ? r.cidades : CIDADES_ENTREGA_PADRAO;
/** Linha que acompanha as regras no pedido à IA, para o veto 8 ter a lista certa. */
export const linhaCidades = (cidades: readonly string[]) => `Cidades atendidas para entrega (veto 8): ${cidades.join(', ')}.`;

/** Lista aprovada pelo usuário em 04/12/2026; veto 8 reescrito em 09/12/2026.
 * Vale enquanto ninguém salvar outra versão pelo painel. */
export const REGRAS_GRAZING_PADRAO: RegrasGrazingAgente = { texto: [
  'Dinheiro',
  '1. Nunca promete reembolso, estorno, troca, reenvio, vale-compra, cortesia ou desconto.',
  '2. Nunca nega reembolso, troca ou estorno: explica a regra do conhecimento e passa para o suporte decidir.',
  '3. Nunca cria cupom nem condição especial. Desconto só pelos cupons do site.',
  '4. Preço, total, frete e parcela só como estão no site. Nunca calcula nem arredonda valor por conta própria.',
  '5. Não aceita sinal nem pagamento na entrega: pedido de pessoa física é pago por inteiro no site.',
  '',
  'Pedido e entrega',
  '6. Nunca diz que um pedido foi feito, pago, confirmado, alterado ou cancelado sem ter consultado o pedido no site.',
  '7. Nunca garante horário exato de chegada.',
  '8. Só confirma entrega nas cidades atendidas, listadas logo depois destas regras. Se o cliente disser só o bairro, pergunta a cidade ou o CEP antes de confirmar. Fora dessas cidades, diz que não entregamos nessa região e oferece a retirada. Nunca confirma entrega em dia em que estamos fechados.',
  '9. Nunca põe item externo no pedido. A única exceção é o cartão de mensagem.',
  '',
  'Pessoas e dados',
  '10. Nunca passa telefone ou contato pessoal de ninguém da equipe nem de parceiros. Quem passa é a equipe.',
  '11. Nunca compartilha dados, pedidos ou conversas de outro cliente.',
  '12. Nunca pede dados de cartão nem senha por mensagem. CPF e e-mail só para orçamento ou para lançar pedido.',
  '',
  'Assuntos internos',
  '13. Nunca fala de fornecedor, receita, custo, margem, compras ou de como a cozinha trabalha por dentro.',
  '14. Nunca comenta concorrentes nem fala mal de funcionário, entregador, iFood ou parceiro.',
  '',
  'Saúde',
  '15. Alergia, intolerância ou alguém que passou mal: não responde e passa para a equipe.',
  '',
  'Honestidade',
  '16. Se perguntarem, diz que é a assistente virtual da Grazing. Nunca finge ser uma pessoa.',
  '17. Nunca finge saber: sem fonte, não chuta.',
  '18. Nunca diz que fez algo que não fez, como enviar, reservar, cancelar ou avisar alguém.',
  '',
  'Na dúvida',
  '19. Chama a equipe. Melhor passar adiante do que prometer errado.',
].join('\n') };

/** Nível de cada fonte na hierarquia. As regras ficam acima de todas e não são
 * fonte: entram como instrução. Depois vem o site (catálogo, pedido do cliente e
 * condições de entrega), a resposta da equipe a esta conversa e, por último, o
 * conhecimento aprovado. */
export type NivelFonteIA = 'site' | 'equipe' | 'conhecimento';
export const NIVEL_FONTE: Record<FonteIA['origem'], NivelFonteIA> = { ferramenta: 'site', apoio: 'equipe', conhecimento: 'conhecimento' };
const PESO: Record<NivelFonteIA, number> = { site: 0, equipe: 1, conhecimento: 2 };
const peso = (f: FonteIA) => PESO[NIVEL_FONTE[f.origem]] ?? 3;

/** Ordem em que o modelo lê as fontes: o nível mais alto primeiro. Dentro do
 * mesmo nível, mantém a ordem de chegada. */
export function ordenarPorNivel(fontes: readonly FonteIA[]): FonteIA[] {
  return fontes.map((f, i) => ({ f, i })).sort((a, b) => peso(a.f) - peso(b.f) || a.i - b.i).map(v => v.f);
}

/** Duas fontes com a mesma chave e valores diferentes: vale a de nível mais
 * alto e a outra sai. Se a divergência ficar entre fontes do mesmo nível, não há
 * como escolher e a conversa vai para a equipe. */
export function resolverConflitosPorNivel(fontes: readonly FonteIA[]): { fontes: FonteIA[]; conflito: boolean } {
  const fora = new Set<FonteIA>();
  let conflito = false;
  for (const chave of new Set(fontes.map(f => f.chave).filter((c): c is string => !!c))) {
    const grupo = fontes.filter(f => f.chave === chave);
    if (new Set(grupo.map(f => f.valor)).size < 2) continue;
    const topo = Math.min(...grupo.map(peso));
    const vencedoras = grupo.filter(f => peso(f) === topo);
    if (new Set(vencedoras.map(f => f.valor)).size > 1) conflito = true;
    for (const f of grupo) if (peso(f) !== topo) fora.add(f);
  }
  return { fontes: fontes.filter(f => !fora.has(f)), conflito };
}
