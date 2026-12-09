/** Código do motivo quando a resposta quebra um veto das Regras da Grazing e vai
 * para a equipe. Só letras e sublinhado: os chamados e as dúvidas recusam outros
 * caracteres. Sem dependências, para o painel também usar. */
export const CODIGO_VETO: Readonly<Record<number, string>> = {
  1: 'VETO_TROCA_OU_CORTESIA', 3: 'VETO_CUPOM', 5: 'VETO_SINAL', 6: 'VETO_SITUACAO_PEDIDO', 7: 'VETO_HORARIO_EXATO', 8: 'VETO_CIDADE_ENTREGA',
  10: 'VETO_CONTATO', 12: 'VETO_DADOS_SENSIVEIS', 13: 'VETO_ASSUNTO_INTERNO', 16: 'VETO_FINGIR_PESSOA', 18: 'VETO_ACAO_NAO_FEITA',
};
/** Rótulo curto de cada código, para o painel, o chamado e a mensagem ao consultor. */
export const ROTULOS_VETO: Readonly<Record<string, string>> = {
  VETO_TROCA_OU_CORTESIA: 'Veto 1: troca, reenvio ou cortesia',
  VETO_CUPOM: 'Veto 3: cupom ou condição especial',
  VETO_SINAL: 'Veto 5: sinal ou pagamento na entrega',
  VETO_SITUACAO_PEDIDO: 'Veto 6: situação do pedido sem consultar',
  VETO_HORARIO_EXATO: 'Veto 7: horário exato de chegada',
  VETO_CIDADE_ENTREGA: 'Veto 8: cidade de entrega',
  VETO_CONTATO: 'Veto 10: contato ou perfil',
  VETO_DADOS_SENSIVEIS: 'Veto 12: cartão, senha, CPF ou e-mail',
  VETO_ASSUNTO_INTERNO: 'Veto 13: assunto interno',
  VETO_FINGIR_PESSOA: 'Veto 16: dizer que é uma pessoa',
  VETO_ACAO_NAO_FEITA: 'Veto 18: dizer que fez algo',
};
