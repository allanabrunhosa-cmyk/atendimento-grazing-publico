# Pipeline (quadro comercial)

## O que faz

A tela Pipeline do painel virou um quadro de arrastar com seis colunas. Os cards
andam sozinhos com o status do pedido no site:

| Coluna | Status do pedido no site |
| --- | --- |
| Novo lead | Nenhum pedido ainda. O card nasce pela conversa ("Adicionar ao pipeline"). |
| Orçamento | Em orçamento (`on-hold`) |
| Pago | Pago Online (`processing`) e Pago Manual / Confirmado (`completed`) |
| Impresso | Impresso (`em-producao`) e Pronto (`pedido-pronto`) |
| Entregue | Retirado (`retirado-entrega`) e Entregue (`pedido-entregue`) |
| Perdido (recolhida) | Proposta negada (`negado`), Cancelado, Estornado e Chargeback (`failed`) |

Novo pedido (`pending`) e rascunho não mexem no quadro.

- **Quem entra.** Só o comercial: o lead da conversa e o orçamento do site. Um pedido
  que já nasce pago, sem card antes, fica fora do quadro.
- **Como o pedido acha o card.** Pelo telefone do WhatsApp (com e sem o nono dígito).
  Se o cliente tem um card aberto e sem pedido, criado antes do pedido, o pedido se
  liga a ele. Sem card, o orçamento cria um direto em Orçamento, com o selo "Sem
  conversa" quando o telefone não tem conversa no WhatsApp.
- **Arrastar à mão vale.** O card fica onde a equipe soltou até o pedido mudar de
  status de novo no site. Aí o site vence.
- **O card mostra** o número do pedido no topo (o mesmo número do site), os
  produtos (quantidade e nome; os 3 primeiros no card e a lista completa, com as
  opções escolhidas, como sabor e montagem, no detalhe), valor (o total do pedido;
  no lead sem pedido, o valor digitado), data do orçamento, data de entrega (`exwfood_date_deli_unix`), origem (último
  clique gravado pelo site; pedido lançado no painel do site aparece como "Lançado
  pela equipe") e os dados do cliente (nome, empresa, CNPJ, telefone e e-mail).
- **Alerta de entrega nos orçamentos.** Serve para a equipe não esquecer o follow-up.
  Só aparece na coluna Orçamento: Pago, Impresso e as outras não têm alerta. Conta
  os dias até a entrega pelo dia de São Paulo, e o alerta cresce assim:
  - de 4 a 7 dias, selo amarelo;
  - de 2 a 3 dias, selo laranja e borda;
  - amanhã, selo e contorno vermelhos;
  - hoje, faixa vermelha no topo do card;
  - data já passada, a mesma faixa com "Entrega passou". Isso só acontece se a
    equipe trouxe o card de volta, porque o orçamento vencido vai sozinho para Perdido.

  Em Orçamento, a entrega mais próxima fica no topo, e o card sem data fica no fim. O
  topo da coluna resume o que é para já, por exemplo "1 hoje · 2 amanhã · 1 em até 3
  dias". Tudo é calculado no painel, sem banco e sem mensagem, e o painel recalcula a
  cada minuto.
- **Quanto tempo fica.** Entregue sai do quadro depois de 7 dias e Perdido depois de
  30. Os dois continuam no banco e entram nos números.
- **Histórico.** Cada mudança de coluna fica em `negocio_movimento`, com quem moveu
  (site, equipe ou Donatella) e o status do pedido. É a base dos números (parte 3).

## De onde vêm os dados

- **Webhook do pedido.** O mesmo "Pedido criado" e "Pedido atualizado" das
  notificações (`docs/NOTIFICACOES-PEDIDOS.md`). Depois de gravar o pedido, o quadro
  é atualizado num savepoint próprio: se o quadro falhar, o webhook continua aceito
  e o erro vai para o log (`pipeline_pedido_falha`).
- **Conferência pelo site.** A cada 10 minutos (a primeira 1 minuto depois de subir),
  o servidor lê pela API REST do Woo, só leitura, os orçamentos em aberto e o status
  atual dos pedidos dos cards em andamento. Isso faz a carga inicial dos orçamentos
  que já existem e cobre um webhook que não chegou. Lê só os campos do card e os
  itens, sem endereço. Os itens vêm inteiros, porque o site não recorta campos
  dentro da lista; o card guarda só nome, quantidade e opções, sem preço. Falhas vão para o log (`pipeline_conferencia_falhas`).
- **Quando o site recusa a leitura.** Verificação de robô (uma página no lugar do
  JSON), 401, 403, 429 ou conexão derrubada (`ECONNRESET`, `ECONNREFUSED`): a
  conferência pausa 1 hora em vez de insistir a cada 10 minutos, que manteria o
  servidor marcado pelo firewall. O log `pipeline_conferencia_recusada` traz só o
  status HTTP, o tipo da resposta e o código de rede. Não há tentativa de contornar a
  verificação: a saída é liberar os IPs do servidor no painel do site. Erro do próprio
  site (5xx) ou tempo esgotado segue o intervalo normal (`pipeline_conferencia_falha`).
  O webhook não depende dessa leitura e continua atualizando o quadro.
- **Orçamento com a entrega vencida.** A cada 10 minutos (a primeira 1,5 minuto
  depois de subir), o card que continua em Orçamento depois que o dia da entrega
  acabou (dia de São Paulo) vai para Perdido. No próprio dia da entrega ainda não vence.
  Só usa o banco, então funciona mesmo com o site recusando a leitura. O movimento fica
  com origem `site` e autor `service:donatella-pipeline-prazo`, e a auditoria com
  `pipeline_prazo_perder`. O card mostra "Entrega vencida".
  - Se a equipe arrastar o card de volta para Orçamento depois do prazo, ele fica lá.
    A escrita delegada antiga (`POST /pipeline`) não registra movimento, então não
    conta como arrastar.
  - Se a equipe mudar a entrega no site para hoje ou depois, com o pedido ainda em
    orçamento, o card volta para Orçamento. Isso só vale quando o último movimento foi
    a perda pelo prazo; perdido à mão continua perdido.
  - Se o pedido for pago depois, o status novo do site vence, como sempre.
  - Falhas vão para o log (`pipeline_prazo`, `pipeline_prazo_falha`).

Nada disso envia mensagem, liga IA ou mexe no pedido do site.

## O que não faz (ainda)

- A Donatella ainda não cria o Novo lead nem guarda a origem do anúncio (parte 2).
- Os números do quadro (conversão, tempo entre etapas, valor por período e origem)
  ficam para a parte 3. Hoje cada coluna mostra a quantidade e o total em R$.
- As etapas antigas, migradas do sistema anterior, continuam no banco e não
  aparecem no quadro. A rota antiga `/pipeline` continua para a leitura delegada.

## Banco

`scripts/atendimento/sql/045-pipeline-quadro.sql`, manual e aditivo:

- `etapa.chave` e as seis colunas, com ids fixos (posição 1001–1006).
- Em `negocio`: pedido, status do pedido, origem, cliente, data do orçamento, data de
  entrega e `etapa_desde`.
- Tabela `negocio_movimento`.

`scripts/atendimento/sql/046-pipeline-itens-pedido.sql`, manual e aditivo: campo
`itens` no negócio (produtos do pedido, até 32 KB).

Aplicar os dois em `donatella_ensaio_operacao` e `donatella_operacao` **antes** de
publicar o código. Sem eles, a tela Pipeline fica indisponível (o webhook continua aceito).

O importador antigo (`importar-operacao.ts`) compara negócios pelo `to_jsonb` da
linha: depois do 045, repetir a importação acusaria divergência. A importação final
já foi feita; não repetir.

## Chaves no servidor

Em `woocommerce`, na configuração privada da operação:

- `pipelinePedidos: false` desliga o quadro automático (webhook, conferência e prazo da entrega). Sem
  a chave, fica ligado.
- A conferência usa `url`, `consumerKey` e `consumerSecret`, as mesmas da consulta de
  pedidos. Sem elas, só o webhook atualiza o quadro.

## Permissões

No HUB, em **Atendimento › Negócios**:

- Visualizar (`pipeline.visualizar`): ver o quadro.
- Editar (`pipeline.editar`): arrastar, mudar a coluna e editar título, valor e
  próxima atividade.
- Adicionar (`pipeline.adicionar`): criar o card pela conversa.

No escopo de chat humano, as únicas gravações liberadas são `/pipeline/mover`,
`/pipeline/editar` e `/pipeline/criar`.

## Validação

- `testes/atendimento/pipeline-quadro.test.ts`: status → coluna, origem, dados do
  pedido, produtos (opções visíveis, sem preço, com limite de tamanho), escopo do chat humano e a conferência (campos lidos, só GET, trava).
- `testes/atendimento/pipeline-quadro-interface.test.tsx`: colunas, totais,
  número do pedido e produtos no card e no detalhe, busca por produto,
  arrastar, conflito, card com e sem pedido, permissão de leitura e "Adicionar ao
  pipeline".
- `testes/atendimento/pipeline-quadro-banco.ts` (fora do vitest, PostgreSQL local
  fictício): 49 verificações. Pago sem card fica fora, orçamento cria card com os produtos, edição
  atualiza sem mover, pago move, arrastar idempotente e com conflito, o mesmo status
  respeita o arrastar e o seguinte vence, lead ligado pelo telefone sem o nono
  dígito, pedido antigo não puxa lead novo, valor do pedido não muda pela tela,
  conferência cria e move, Entregue antigo sai do quadro e falha do quadro preserva
  o webhook. Nenhum envio externo.
