# Aba Resultados

Mostra o que o atendimento vendeu, quanto o cliente esperou e o que a Donatella resolveu.
As contas ficam em `src/lib/atendimento/operacao-resultados.ts`, sem banco e sem rede. A leitura do banco fica em
`operacao-resultados-servidor.ts`, na rota `GET /resultados`. Ela não grava nada. A tela só mostra o que recebe.

## Situação

- [x] Regras de cálculo, tela e dados fictícios.
- [x] Rota no servidor e prova das contas em PostgreSQL fictício.
- [x] Origem e pagamento de cada pedido em `woo_historico` (SQL 050).
- [ ] Aplicar a SQL 050 nos dois bancos e publicar.
- [ ] Comparar as vendas lançadas pela equipe com o relatório da loja.

## Acesso

Usa `configuracao.visualizar`, a mesma permissão da aba Disparos. Fica fora do acesso delegado.

## Período

Hoje, 7 dias, 30 dias, Este mês ou Personalizado, sempre no horário de São Paulo.
No Personalizado, a data inicial e a final entram inteiras. A final não passa de hoje e o máximo é 1 ano.
A rota recebe `periodo=personalizado&de=aaaa-mm-dd&ate=aaaa-mm-dd`. O bloco Agora não muda com o período.

## Vendas do atendimento

Só entram pedidos que contam como compra: cancelado, estornado, recusado, sem pagamento e orçamento ficam de fora.
A venda conta no dia do pagamento, como no relatório da loja. Sem data de pagamento, conta no dia da criação.

| Caminho | Regra |
|---|---|
| Só a Donatella, comprou no site | O cliente escreveu, a Donatella respondeu e a equipe não falou nos 7 dias antes da compra |
| Com ajuda da equipe, comprou no site | O cliente escreveu e a equipe falou nos 7 dias antes, com ou sem a Donatella |
| Pedido lançado pela equipe | Criado no painel da loja (`created_via` `admin` ou `rest-api`), com ou sem conversa |

Compra no site sem conversa não aparece. A ligação é pelo telefone: quem compra com outro número fica de fora. iFood também fica de fora.
Se o cliente tem mais de uma conversa, vale a última mensagem de cada lado em todas elas.
Enquanto a loja está sendo lida, a tela avisa e não mostra as vendas, para não mostrar número pela metade.
Conversar antes de comprar não prova que a venda aconteceu por causa da conversa.

## Tempo de resposta da equipe

- Começa quando a Donatella passa a conversa e termina na primeira mensagem da equipe ao cliente. Assumir não é responder, e mensagem que não chegou ao cliente não conta.
- Conta só o expediente. Comercial: segunda a sexta, 8h às 18h, fechado em feriado. Suporte: segunda a sábado, 8h às 20h; domingo e feriado, 8h às 17h.
- Feriados nacionais são calculados pelo ano. Feriado municipal ou estadual conta como dia normal. Os dias fechados da
  Grazing ficam em `DIAS_FECHADOS`, no mesmo arquivo das contas: a lista precisa ser atualizada a cada fim de ano.
- O tempo típico é a mediana.
- Sem resposta: o chamado terminou, ou passou de 24 horas, sem mensagem da equipe.
- A resposta vale até a passagem seguinte da mesma conversa e por no máximo 7 dias. Depois disso já é outro assunto.
- Quem ainda espera aparece em Agora e não entra nas porcentagens.
- Se o consultor respondeu e a Donatella retomou a conversa antes da equipe, a passagem é contada à parte.
- Os registros começam na criação dos chamados. A tela avisa quando o período começa antes.

## Agora

A espera mais antiga é em tempo corrido, porque é o que o cliente sente.
Com a equipe: conversas no estado humano. Orçamentos: cards na coluna Orçamento do Pipeline.

## Donatella

Sem precisar da equipe: a Donatella respondeu, não houve passagem e a equipe não escreveu no período.

O custo usa os tokens que a API informou e o preço de cada modelo em `ia-modelos.ts`. Não inclui voz, testes do painel
nem chamadas sem tokens informados. O valor cobrado é o da fatura.

## Horário

Conta a primeira mensagem do cliente em cada conversa, por dia. "Fora do horário" usa o expediente do Comercial, então sábado e domingo entram como fora.

## Quem fica de fora de tudo

Conversas fictícias, a conversa interna do plantão, os números da equipe cadastrados em Disparos, os celulares do plantão
e o do consultor. Mensagens automáticas (avisos de pedido e disparos) não contam como Donatella nem como equipe.
Mensagens do sistema antigo contam pelo autor gravado na importação.

## Ativação, nesta ordem

1. Aplicar `scripts/atendimento/sql/050-resultados-origem-pedido.sql` nos dois bancos. A versão anterior do serviço
   continua funcionando com as colunas novas.
2. Publicar o código. Dois minutos depois, o serviço relê a loja uma vez, do pedido mais antigo ao mais novo, no mesmo
   ritmo da primeira carga. O histórico do cliente continua normal durante a releitura.
3. Acompanhar `historicoPedidos` em `/operacao/saude`: `carregando` e depois `em_dia`. Até lá, só o bloco de vendas espera.

Se for preciso voltar à versão anterior durante a releitura, ela termina a leitura sem gravar a origem. Antes de publicar
de novo, voltar `versao_campos` para 1 em `woo_historico_carga`, para a loja ser relida.

## Validação

- `testes/atendimento/resultados.test.tsx`: contas, feriados, período e tela.
- `testes/atendimento/resultados-servidor.test.ts`: rota, permissão, período recusado e SQL ausente.
- `testes/atendimento/resultados-banco.ts` (fora do vitest, PostgreSQL local fictício): cada número contra casos
  conhecidos, conexão só de leitura e tempo de resposta com o volume de um ano.
- `testes/atendimento/historico-cliente-banco.ts`: releitura única da loja, sem mudar o resto do histórico.
