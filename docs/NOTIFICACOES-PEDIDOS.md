# Notificações de pedidos

## O que faz

Três mensagens automáticas de WhatsApp, disparadas pelo status do pedido no site.
Cada uma usa um template aprovado na Meta, escolhido em Automações.

| Notificação | Dispara quando o pedido fica | Trava |
| --- | --- | --- |
| Pedido recebido | Pago Online (`processing`) ou Pago Manual / Confirmado (`completed`) | Nenhuma de data: vale para qualquer data de entrega e para retirada na loja. Se o atendimento ainda não conhecia o pedido, só avisa pagamento de hoje ou ontem. |
| Saiu para entrega | Retirado (`retirado-entrega`) | Só pedido com entrega (`delivery`), nunca retirada na loja (`takeaway`), e com entrega marcada para hoje. |
| Pedido entregue | Entregue (`pedido-entregue`) | Entrega e retirada na loja, com entrega marcada para hoje ou ontem. |

- A data e o método de entrega vêm do plugin de entrega (`exwfood_date_deli_unix` e
  `exwfood_order_method`). O dia é comparado no horário de São Paulo.
- "Pedido recebido" dispara quando o pedido entra em Pago Online ou Pago Manual /
  Confirmado. Quando o atendimento vê o pedido pela primeira vez já pago (sem status
  anterior registrado), não dá para saber se o pagamento acabou de acontecer. Nesse
  caso, só avisa se `date_paid` (ou, sem ele, `date_created`) é de hoje ou ontem.
  Assim, um pedido pago há dias e editado agora não recebe aviso atrasado ("Não
  enviada: pago antes de ontem").
- "Pedido entregue" aceita entrega de ontem porque o pedido entregue à noite pode
  ser marcado Entregue só na manhã seguinte. Entrega mais antiga, ou futura, não
  dispara ("Não enviada: a entrega não é de hoje nem de ontem"). Pedido sem data de
  entrega também não.
- Cada pedido recebe cada notificação no máximo uma vez.
- O aviso de pago continua válido se o pedido avança para Impresso, Pronto ou
  Retirado antes do envio. Cancelado, estornado ou negado cancelam o envio pendente.
- Um pedido barrado pelas travas aparece em "Últimos disparos" com o motivo
  (por exemplo, "Não enviada: retirada na loja").
- A mensagem entra na conversa aberta do cliente. Sem conversa aberta, cria uma
  nova, que segue a mesma regra das conversas recebidas: com a Donatella fora do
  automático, a conversa fica com a equipe.
- Antes do envio, o serviço confere de novo a regra, o status, as travas, o
  telefone e o template.
- Cada variável do template recebe um campo do pedido (primeiro nome ou número do
  pedido). O cabeçalho e o texto têm campos próprios: no `pedido_retirado`, o
  cabeçalho {{1}} é o nome e o texto {{1}} é o número do pedido. A tela sugere
  "número do pedido" quando o texto diz "pedido {{n}}".

## O que não faz

- Não usa as regras de CRM do sistema anterior (continuam desligadas). O quadro do
  Pipeline acompanha o mesmo webhook por conta própria: ver `docs/PIPELINE.md`.
- Não executa as três regras importadas do sistema anterior, nem o "feedback no dia
  seguinte". No escopo de chat humano, só valem as regras salvas pelo painel.
- Salvar no painel não liga a recepção nem os envios. Isso fica no servidor.

## Chaves no servidor

Em `woocommerce`, na configuração privada da operação:

- `notificacoesPedidos: true` liga a recepção do webhook e o envio das notificações.
  Só é aceita no escopo `chat_humano`, fase `humano`. `automacoesHabilitadas`
  continua `false`.
- `webhookSecret`: o segredo dos webhooks do Woo.
- `webhookIds`: os IDs dos dois webhooks do Woo, como texto. A notificação nova não
  pede webhook novo: o "Pedido atualizado" já traz o status Entregue.
- `url`: o endereço da loja; precisa bater com o `X-WC-Webhook-Source`.

A saúde (`/operacao/saude`) mostra `notificacoesPedidos`.

## Permissão

Editar as notificações (`automacoes.editar`) segue **Atendimento › Configurações gerais ›
Editar** no HUB, a mesma ação que libera as configurações do atendimento. Não há chave
própria: uma ação nova nasceria desligada para todos os perfis, inclusive os que já
têm tudo marcado, e só quem administra Usuários & Permissões conseguiria concedê-la.
Ver continua em "Notificações de pedidos › Visualizar" (`automacoes.visualizar`).

## Ativação, nesta ordem

1. Publicar o código. Sem `notificacoesPedidos`, nada muda na operação.
2. Conferir que quem vai configurar tem "Configurações gerais › Editar" no HUB.
3. Em Automações, escolher o template de cada notificação, ligar cada uma e salvar.
   Prefira templates de utilidade: os de marketing têm limite por pessoa na Meta
   (erro 131049).
4. Gerar um segredo longo e criar dois webhooks no WooCommerce (Configurações →
   Avançado → Webhooks), os dois **pausados**:
   - Tópicos: "Pedido criado" e "Pedido atualizado".
   - URL de entrega: `https://atendimento.grazinghub.com.br/api/atendimento/woocommerce/webhook`.
   - Segredo: o gerado. Versão da API: WP REST API v3.
5. Pôr `webhookSecret`, os dois `webhookIds` e `notificacoesPedidos: true` na
   configuração privada, reiniciar o serviço e conferir a saúde.
6. Ativar os dois webhooks no Woo. O ping de ativação recebe 200.
7. Acompanhar "Últimos disparos" em Automações.

## Como desligar

- Uma notificação: desmarcar "Notificação ligada" e salvar.
- Todas: `notificacoesPedidos: false` e reiniciar, ou pausar os webhooks no Woo.

## Validação

- `testes/atendimento/woocommerce-notificacoes-pedido.test.ts`: regras do painel,
  travas de data e método, dia de São Paulo, escopo de chat humano e transporte.
- `testes/atendimento/operacao-automacoes-painel.test.tsx` e
  `operacao-interface.test.tsx`: tela, permissão, gravação explícita e falhas.
- `testes/atendimento/woocommerce-notificacoes-pedido-banco.ts` (fora do vitest,
  PostgreSQL local fictício): painel → webhook assinado → execução → fila →
  validação final → worker com transporte simulado. 66 verificações, nenhum envio
  externo. Inclui regra antiga ativa ignorada, retirada na loja, pedido recebido com entrega
  passada, pedido pago há dias visto pela primeira vez, pedido entregue de ontem na
  retirada, pedido entregue com data antiga,
  regra alterada, pedido cancelado antes do envio e template com cabeçalho e texto
  em campos diferentes.
