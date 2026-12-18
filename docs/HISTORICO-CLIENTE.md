# Histórico do cliente

## O que faz

Guarda, por telefone, os pedidos que o cliente já fez no site e mostra à equipe na seção
"Histórico do cliente" do Chat. A Donatella recebe um resumo curto, para sugerir melhor.

- **Carga inicial.** O serviço lê todos os pedidos da loja, 50 por vez, com 5
  segundos de pausa. Continua de onde parou depois de uma queda ou publicação.
- **Pedido novo ou alterado.** O webhook grava na hora, na mesma transação do pedido.
  Se o histórico falhar, o pedido e as notificações seguem, e a conferência refaz.
- **Conferência.** A cada 30 minutos, uma leitura traz o que mudou na loja desde a
  última. Cobre um webhook que não chegou.

## A seção no Chat

Fica no alto de "Dados do cliente", logo abaixo do nome e do telefone. Abre sozinha com
a conversa e lê só o banco do atendimento: não consulta a loja.

- **Resumo.** Compras, total gasto e o mês da primeira compra.
- **Mais compra.** Até três produtos que aparecem em duas compras ou mais.
- **Costuma levar junto.** Outros produtos que se repetem, sempre ao lado de um dos três.
- **Pedidos.** Do mais novo para o mais antigo, até 50, com itens, entrega e valor. Os
  cancelados aparecem, mas não entram na conta.
- **Buscar por número.** Consulta a loja na hora, como antes.

Exige `consultar` e `contatos.visualizar`, as mesmas permissões da consulta de pedidos. O
telefone é o do canal do WhatsApp, lido no servidor. O telefone do cadastro não vale,
porque a equipe pode editá-lo. Conversa do Instagram não tem histórico.

Rota: `GET /comercial/historico?conversaId=…`. A resposta não traz o telefone.

## O resumo para a Donatella

Vai em `<compras_anteriores>`, na parte de cada mensagem, fora do cache. Até quatro linhas:

- quantas vezes comprou e o mês da primeira compra;
- o que costuma pedir e o que leva junto, com a mesma conta da seção do Chat;
- a data e os itens da última compra, até seis.

Não leva valor, número do pedido, situação, dia de entrega, endereço nem telefone. Quem
ainda não comprou não recebe o bloco.

- **Para que serve.** Começar a sugestão pelo que o cliente costuma pedir. Ela não recita o
  histórico e não puxa o assunto se ele veio falar de outra coisa.
- **Não é fonte.** Preço e link continuam vindo do site, e a situação de um pedido, da
  consulta na loja. A conferência da resposta recusa o contrário.
- **Quando entra.** Só com a conversa ligada e a habilidade de consultar pedidos ligada no
  painel. Desligar a habilidade tira o resumo.
- **Se a leitura falhar.** Ela responde sem o resumo, e o evento
  `COMPRAS_ANTERIORES_INDISPONIVEIS` fica registrado.

## O que é guardado

Telefone do comprador, número do pedido, situação, total, datas, dia e horário da
entrega, entrega ou retirada, e os produtos (id, variação, nome e quantidade).
Desde a SQL 050, também se a equipe lançou o pedido no painel da loja e quando ele foi
pago, para a aba Resultados (`docs/RESULTADOS.md`).

Não são guardados nome, e-mail, CPF, CNPJ, endereço, observação nem as opções do
produto, que podem ter texto escrito pelo cliente. O telefone é o da compra; se ele não
serve, vale o celular.

## Por que uma tabela própria

`woo_pedido` controla as notificações e o quadro. Carregar pedidos antigos nela faria o
atendimento achar que já viu o status de cada um. A tabela nova não cria evento, aviso,
card nem mensagem.

## Como a carga anda

Pela data de alteração do pedido, da mais antiga para a mais nova. Pedido alterado
durante a carga vai para o fim da fila e é lido de novo. O ponto da leitura fica em
`woo_historico_carga`. Uma versão mais antiga do pedido nunca substitui a mais nova.

Se o site recusar a leitura (verificação de robô, limite ou chave), a carga pausa 1 hora,
como a conferência do Pipeline. Outra falha espera 10 minutos.

## Para quem vai ler estes dados

- Serve ao atendimento. Não é público de campanha da Central de Disparos.
- Buscar com `variantesTelefone`, que cobre o WhatsApp sem o nono dígito.
- Agrupar por `produtoId`, porque o nome do produto muda. Produto apagado vem sem id.
- Contar pedidos, não quantidades.
- Deixar fora do "mais compra" o "Produto Externo" (id 1227), linha de descartáveis e
  bandejas lançada pela equipe.
- Cancelado, estornado, negado, pendente e em orçamento não são compra.
- Um telefone pode ser de mais de uma pessoa.

## Limites

- Só pedidos do site. O iFood não entra.
- Rascunho aberto no painel da loja e nunca concluído (`draft`) não entra.
- Pedido sem telefone utilizável é guardado sem telefone e não aparece para ninguém.
- Pedido apagado da loja depois da carga continua no histórico.
- Telefone com mais de 1.000 pedidos: a conta usa os 1.000 mais recentes, e a tela avisa.

## Ativação, nesta ordem

1. Aplicar `scripts/atendimento/sql/049-historico-cliente.sql` nos dois bancos.
2. Publicar o código. A carga começa 2 minutos depois de o serviço subir.
3. Acompanhar `historicoPedidos` em `/operacao/saude`: `carregando` e depois `em_dia`.
   `aguardando` por mais de 10 minutos é tabela ausente; `falha` tem o motivo no log.
4. No log, `historico_carga_concluida` traz os totais. Comparar `pedidos` com o total de
   pedidos da loja, menos os rascunhos do painel (status `draft`).

Para desligar: `woocommerce.historicoPedidos: false` na configuração privada e reiniciar.
Os dados guardados ficam no banco.

## Validação

- `testes/atendimento/historico-cliente.test.ts`: campos guardados e pedidos à loja,
  empates, pedido alterado durante a carga, retomada, recusa, log sem dados e o resumo.
- `testes/atendimento/comercial-conversa.test.tsx` e `comercial-http.test.ts`: a seção, a
  rota, as permissões e a troca de conversa.
- `testes/atendimento/historico-cliente-banco.ts` (fora do vitest, PostgreSQL local
  fictício): carga, webhook, versão antiga, falha isolada, permissões, índice e a
  leitura pela conversa.
- `testes/atendimento/compras-anteriores-conversa.test.ts`: o texto do resumo, o que fica de
  fora, a parte em cache e a conferência da resposta.
- `testes/atendimento/compras-anteriores-banco.ts` (fora do vitest, modelo simulado): o
  agente completo, cada cliente com o seu resumo, habilidade desligada e leitura com falha.
