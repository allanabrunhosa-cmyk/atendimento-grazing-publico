/** Assuntos que vão para a equipe pelo próprio texto do cliente, com ou sem
 * venda na conversa. Módulo puro: a classificação da fila e o orquestrador
 * usam as mesmas expressões. */

/** Alergia vai para a equipe sem resposta da Donatella. */
export const ALERGIA = /alerg|intoler|anafilax/i;
/** Reembolso, estorno, desconto, cancelamento e reclamação. */
export const RECLAMACAO = /reembol|estorno|desconto|cancelar pedido|reclama/i;
/** Mudar ou cancelar pedido já feito: verbo de mudança e, logo depois na mesma
 * frase, pedido, encomenda ou entrega ("trocar o endereço da entrega", "cancelar
 * meu pedido"). Sem esse complemento ("trocar o salame por queijo", "mudou o
 * horário de atendimento?") a pergunta segue o caminho normal. */
export const MUDANCA_PEDIDO_FEITO = /\b(?:troc|mud|alter|corrig|cancel)[a-zà-ú]*\b[^.?!\n]{0,30}?\b(?:pedido|encomenda|entrega)\b/iu;
/** Problema no pedido recebido: item que faltou ou não veio, produto que chegou
 * errado, trocado, estragado, quebrado ou aberto. "Qual a política de troca?"
 * e "falta quanto para chegar?" não entram: são dúvidas, não um caso. */
export const PROBLEMA_NO_PEDIDO = /\bfalt(?:ou|aram|ando)\s+(?:o|a|os|as|um|uma|uns|umas|item|itens|produto|produtos|algo|algum|alguma|alguns|algumas|coisa|meu|minha|meus|minhas)\b|\bn[aã]o\s+(?:veio|vieram)\b|\b(?:vei[oa]|vieram|cheg(?:ou|aram))\s+(?:(?:tudo|todo|toda|todos|todas|bem|muito|meio)\s+)?(?:errad|trocad|estragad|quebrad|amassad|derramad|faltando|diferente|incomplet|violad|abert|vencid|azed|mofad)\p{L}*/iu;
/** Os casos de pedido em que a Donatella não resolve sozinha: reembolso, estorno,
 * cancelamento, reclamação, mudança e problema no pedido recebido. Desconto e
 * alergia ficam de fora e seguem para a equipe como antes. */
const CASO_DO_PEDIDO = /reembol|estorno|cancelar pedido|reclama/i;
export const passagemComAviso = (pergunta: string) =>
  !ALERGIA.test(pergunta) && (CASO_DO_PEDIDO.test(pergunta) || MUDANCA_PEDIDO_FEITO.test(pergunta) || PROBLEMA_NO_PEDIDO.test(pergunta));

/** Fecha a resposta nesses casos. O servidor acrescenta a frase: o chamado ao
 * suporte abre junto, e o cliente sabe que alguém vai continuar o atendimento. */
export const AVISO_PASSAGEM = 'Vou acionar o setor responsável, nosso time de suporte, que continua o seu atendimento por aqui.';
/** Na conversa, quando a Donatella precisa de alguém para responder, o cliente só
 * fica sabendo que ela vai verificar e voltar. Quem ela consulta não aparece. */
export const AVISO_VERIFICANDO = 'Deixa eu verificar isso certinho para você e já te retorno por aqui.';
/** O cliente pediu uma pessoa: a equipe é chamada e ele fica sabendo. */
export const AVISO_HUMANO = 'Claro! Vou chamar uma pessoa da nossa equipe, que continua o seu atendimento por aqui.';
/** O modelo já disse que vai acionar alguém: o aviso não se repete. */
export const JA_AVISA_PASSAGEM = /\b(?:acion|encaminh|transfer)\p{L}*/iu;
/** Acrescentada às regras do modelo só nesses casos. */
export const ORIENTACAO_PASSAGEM = ' Nesta mensagem o cliente trata de cancelamento, mudança, troca, item faltando, reclamação, reembolso ou estorno de um pedido. Quem resolve é o time de suporte: o sistema aciona a equipe e acrescenta esse aviso ao fim da sua resposta. Em até três frases, explique só a regra das fontes que vale para o caso, sem prometer cancelamento, estorno, reembolso, reenvio, troca ou vale-compra e sem dizer que vai chamar ou acionar alguém. Se nenhuma fonte trouxer regra para o caso, use pedirApoio.';
