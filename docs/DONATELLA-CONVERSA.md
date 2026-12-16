# Donatella — núcleo de conversa

Iniciado em 09/12/2026. Motivo: em 14 dias, a Donatella respondeu 44% das mensagens;
22% foram para a equipe sem resposta ao cliente.

## O que muda

Com a chave privada `conversaDonatella: true` em `operacao.json`:

- O modelo recebe a conversa como diálogo e decide o que consultar. As consultas são
  ferramentas: `buscar_produtos`, `consultar_pedido`, `condicoes_entrega`,
  `horarios_disponiveis` e `consultar_conhecimento`. As skills habilitadas definem
  quais ficam disponíveis.
- `chamar_equipe` abre o caso para a equipe. O cliente não fica sabendo: recebe só uma
  frase natural ("vou verificar e já te retorno"). Falha do modelo ou resposta recusada
  duas vezes mandam a mesma frase padrão, uma vez. A equipe só é citada se o cliente
  pediu para falar com uma pessoa.
- A resposta não precisa mais citar fonte. O código confere só dinheiro, link e
  promessa (`problemaRespostaConversa`) e as travas das Regras da Grazing (`vetoQuebrado`).
- Antes do envio, as consultas guardadas na decisão são refeitas e o texto é conferido de novo.
- O prompt legado (`promptReferencia`) não vai para o modelo. Do prompt central, o trecho
  `<como_funciona>` fica de fora: ele descreve o caminho anterior.

Continuam iguais, antes do modelo: alergia, pedido de atendente, fora do horário,
mídia sem transcrição confiável, pedido corporativo, dificuldade no site e casos de
pedido classificados por palavra. Pedido de atendente agora avisa o cliente.

Sem a chave, vale o caminho anterior. A única mudança sem chave é o catálogo.

## Catálogo

Produto do HUB sem anúncio no site não é mais oferecido, nos dois caminhos. Causa: a
view comercial do HUB traz todo produto ativo, inclusive os de outros canais. Com a
loja fora do ar, o caminho anterior continua usando as especificações do HUB.

## Arquivos

- `src/lib/atendimento/ia-conversa.ts`: instruções, ferramentas e o laço da conversa. Módulo puro.
- `ia-orquestrador.ts`: porta `conversa` e função `conversar`.
- `ia-orquestrador-direto.ts`: `criarModeloConversaDireto`.
- `operacao-agente.ts`: `consultarConversa`, `permitidasConversa` e a conferência no envio.
- `operacao-comercial.ts`: `fontesProdutosConversa`.
- Testes: `testes/atendimento/ia-conversa.test.ts`.

## Para ligar

1. Publicar o código. Sem a chave, só o catálogo muda.
2. Limites do agente: os atuais (3 chamadas ao modelo, 15 s por chamada, 45 s no total)
   bastam para consultar, responder e corrigir uma vez. Consultas e conhecimento não
   contam. O teto aceito na configuração é 5 chamadas e 60 s; o painel não tem campo para isso.
   Medido em 09/12/2026: cerca de 1,4 s por chamada.
3. Revisar o prompt central. O trecho "como funciona" descreve o caminho anterior
   ("o sistema já buscou as fontes", "ao pedir apoio, nada é enviado").
4. Gravar `conversaDonatella: true` em `operacao.json`, com cópia prévia, e reiniciar o contêiner.
5. Acompanhar `agente_tarefa` por motivo: `RESPOSTA_CONVERSA` contra `aguardando_apoio`.

Para voltar: remover a chave e reiniciar.

## Pendências

- O teste do painel (`testarAgente`) ainda usa o caminho anterior. A reserva de custo
  do teste aceita uma chamada só; a conversa faz mais de uma.
- Passagens decididas por palavra antes do modelo (venda corporativa, casos de
  pedido, desconto) continuam sem aviso ao cliente, exceto o pedido de atendente.
- Salvar a configuração descarta as mensagens que a Donatella ainda não respondeu e os
  envios pendentes (`AGENTE_CONFIGURACAO_ALTERADA`). Desde 10/12, quem já espera a equipe
  continua na fila: a tarefa passa para a versão nova, o alerta ao plantão segue e a
  resposta do consultor ainda retoma a conversa.
- Nenhuma conversa real foi reprocessada: o repositório proíbe testar com dados reais.
  O comportamento com o modelo real ainda não foi observado.

## Site como fonte principal (10/12/2026)

- `src/lib/atendimento/site-grazing.ts` lê o que o site publica para qualquer visitante: o
  catálogo da loja (Store API) e as páginas de informação listadas em `PAGINAS_SITE`
  (FAQ, contato e entrega, ingredientes, trocas, eventos, sobre). Sem credencial e sem escrita.
- O catálogo inteiro (nome, categoria, preço, link) e o texto das páginas entram nas
  instruções da conversa, antes do conhecimento da equipe. `buscar_produtos` traz os
  detalhes do produto como o site mostra; o HUB só complementa o produto que o site já tem.
- Leitura guardada em memória: 5 min o catálogo, 15 min as páginas. Site fora do ar usa a
  última leitura boa por até 6 h; sem ela, a busca volta ao caminho pelo HUB.
- Página nova de informação no site: acrescentar o slug em `PAGINAS_SITE`.
- Depois do aviso "vou verificar", a tarefa pode ser retomada quando a equipe responde a
  dúvida: o aviso e a resposta têm envios separados.

## Autonomia e frete (10/12/2026)

- A equipe é o último recurso. Recomendar, combinar produtos para o número de pessoas (ex.: 14 pessoas = Grazing para 10 + Grazing para 4) e tirar dúvidas que o site responde é trabalho da Donatella. Se ela chamar a equipe por "falta de informação" ou "orçamento" sem ter consultado nada, a chamada é adiada uma vez e ela tenta de novo.
- O aviso ao cliente nunca cita equipe, especialista ou apoio, a não ser que o cliente tenha pedido uma pessoa.
- Uma resposta recusada pela conferência pode ser corrigida até duas vezes. Cada recusa e cada chamada à equipe ficam no log do contêiner como `donatella_conversa` (tarefa, tipo, detalhe), sem texto do cliente.
- A soma de preços citados na própria resposta é aceita pela conferência (até seis unidades).
- `calcular_frete` simula o checkout do site como visitante: consulta o CEP (ViaCEP), põe um produto simples no carrinho, chama `exwf_update_shipping_fee_bykm` (plugin WooFood, frete por distância) e lê "Valor do Frete" em `update_order_review`. Nenhum pedido é criado. O valor fica em memória por 30 minutos por CEP. Se o plugin ou o tema do checkout mudar, a consulta devolve "indisponível" e ela orienta o cliente a ver o frete no checkout.
- Na conversa, os limites mínimos são 6 chamadas ao modelo, 25 s por chamada e 90 s no total, mesmo que a configuração do painel traga menos.

## Site inteiro como fonte (10/12/2026)

- Todas as páginas publicadas do site são lidas (`/wp-json/wp/v2/pages`), menos as de máquina (checkout, carrinho, minha conta). As principais (`PAGINAS_SITE`, incluindo a página inicial) vão inteiras no prompt; as demais entram num índice (título, endereço, começo do texto) e são lidas por inteiro pela consulta `ler_pagina_site`. Página nova no site aparece sozinha, sem mudar código.
- O checkout é lido como visitante nas opções Entrega e Retirada (`site_checkout`, renovado a cada 10 minutos): primeira data aceita, datas bloqueadas, janelas de horário, regras de data (dia só com retirada, horário especial) e o texto da tela (avisos, campos, pagamento). Os dados vêm do HTML do plugin WooFood (`exwfood_date_deli`, `exwfood_time_deli`) e do `pixel-food-date-rules` (`PixelFoodDates`, `PixelFoodSpecialHours`).
- Em divergência, vale o site sobre conhecimento, condições de entrega e textos do painel.
- Leitura vencida do site é devolvida na hora e renovada por trás.

### Janelas de horário por dia

O leitor do checkout pergunta ao site, para cada um dos próximos 14 dias que o calendário aceita, quais janelas ele oferece (`exwf_time_delivery_slots`, a mesma chamada que a tela faz quando o cliente escolhe a data), em Entrega e em Retirada. A fonte `site_checkout` lista as janelas por dia, juntando dias seguidos iguais; assim o primeiro e o último horário de um domingo ou de uma data especial vêm do site, sem regra escrita à mão. A leitura fica guardada 15 minutos e a primeira leitura termina por trás mesmo se a chamada que a pediu desistir.

### Dia específico consultado na hora

`horarios_disponiveis` recebe a data que o cliente disse e consulta o checkout do site naquele momento (`LeitorSite.dia`): se o calendário aceita o dia em Entrega e em Retirada e quais janelas oferece. O bloco do checkout serve de padrão por dia da semana; a data dita pelo cliente é sempre conferida antes de confirmar horário. A consulta de um mesmo dia fica guardada 3 minutos. Checkout, páginas e catálogo são relidos a cada 5 minutos, então uma mudança no site chega à Donatella em até 5 minutos, sem aviso manual.

## Custo e cache (10/12/2026)

Em 10/12, às 15h, o limite diário de US$ 10 acabou. As mensagens seguintes foram para a
equipe com a frase padrão e com o rótulo "Uma consulta ficou fora do ar". Naquele dia
foram 92 chamadas, cada uma com cerca de 21 mil tokens de entrada, todos pelo preço
cheio. O site inteiro ia em toda chamada, de 1 a 5 por mensagem, sem cache.

- **Parte fixa em cache.** `sistemaConversa` monta primeiro o que não muda entre
  mensagens: instruções, jeito de atender, tom, assuntos, site e regras. Depois vem
  `<desta_mensagem>`, com a hora, o conhecimento do assunto e a resposta da equipe.
  `conversarIA` marca o corte (`sistemaCacheAte`), e o adaptador da Anthropic manda a
  parte fixa num bloco com `cache_control`. No Sonnet 5.5, ler do cache custa 5% da
  entrada, e gravar custa 125%. O cache dura 5 minutos e serve às chamadas da mesma
  mensagem e às mensagens seguintes enquanto o site não mudar.
- **Gasto pelo que a API informa.** `gastoEstimadoCentavos` conta a entrada comum pelo
  preço cheio, a gravação de cache a 1,25× e a leitura a 0,1×, mais 25% de folga.
  Antes, toda a entrada contava como gravação, o que reservava cerca de 56% a mais.
- **Rótulo.** Quando a IA falha ou o limite acaba (`PROVEDOR_OU_LIMITE_INDISPONIVEL`),
  a dúvida da equipe diz "A IA ficou fora do ar ou o limite de gasto do dia acabou".
- **Para conferir depois de publicar.** Em `agente_consumo`, a partir da segunda
  chamada a `consumo->>'tokensCacheLeitura'` deve ficar perto de 20 mil, e a
  `tokensEntrada` deve cair para algumas centenas.
- **Teto.** Em 10/12 o teto do servidor subiu para US$ 30, também no painel, até o cache
  entrar. Depois de medir, rever o valor.

## Nome do contato (11/12/2026)

A conversa recebe o nome com que o cliente está salvo nos contatos. É o nome do perfil do
WhatsApp ou o que a equipe ajustou no Chat. Ele vai em `<nome_no_contato>`, na parte de cada
mensagem, para não quebrar o cache.

- Antes de entrar no prompt, o nome perde emoji, número e símbolo. Se não sobrar nenhuma
  letra, o bloco não vai.
- A instrução fixa diz que nome e sobrenome de pessoa no contato valem como cadastro. Nesse
  caso ela chama o cliente pelo primeiro nome e não pede o nome, mesmo que o jeito de atender
  do painel mande pedir.
- Se vier só o primeiro nome, ela pede só o sobrenome. Se for apelido, nome de empresa ou não
  vier nada, ela pede nome e sobrenome uma vez.

## Pedido do cliente (15/12/2026)

- `consultar_pedido` acha o pedido pelo telefone, sem o número. A loja não busca por telefone: a procura é em `woo_pedido`, que guarda o que o site já mandou por webhook, e cada achado é conferido na loja com o telefone inteiro antes de ser usado. O nono dígito ausente no WhatsApp não atrapalha. Pedido de outro telefone nunca sai.
- A resposta traz a data e o horário de entrega ou retirada, dos campos `exwfood_date_deli_unix`, `exwfood_time_deli` e `exwfood_order_method`. O restante dos metadados não sai do servidor.
- O webhook liga o pedido ao contato com o mesmo telefone (`woo_pedido.contato_id`). Com isso o contato aparece como cliente e o chamado de quem tem pedido em andamento vai para o Suporte. Vínculo existente ou importado não é trocado.
- Sem achar o pedido, o modelo lê que isso não prova que ele não existe. Loja fora do ar volta como "consulta indisponível", não como "nada encontrado".
- A mensagem citada pelo cliente e o que a Grazing mandou antes da primeira fala dele (a notificação do pedido, por exemplo) chegam ao modelo entre colchetes, como contexto. Só entra mensagem do próprio contato.
- Prova no banco fictício: `testes/atendimento/pedido-do-cliente-banco.ts`.

## Compras anteriores (16/12/2026)

Quem já comprou pelo site tem um resumo em `<compras_anteriores>`, na parte de cada mensagem:
quantas vezes comprou, o que costuma pedir e a última compra. Não leva valor nem situação do
pedido, e não vale como fonte de preço ou link. Detalhes em `HISTORICO-CLIENTE.md`.
