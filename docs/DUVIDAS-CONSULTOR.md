# Dúvidas ao consultor — 30/11/2026

## Objetivo e critérios

A Donatella resolve sozinha o máximo possível. Quando trava, ela pergunta primeiro ao consultor (o celular cadastrado no painel), continua o atendimento com a resposta e aprende com ela. A equipe só entra quando o consultor não responde no prazo, pede o plantão ou decide assumir.

- [x] No lugar do chamado, a Donatella registra uma dúvida para o consultor. Os casos marcados no painel vão direto à equipe (padrão: alergia, reembolso e desconto).
- [x] A pergunta chega no WhatsApp do consultor por um template de Utilidade, com cliente, pergunta e o que faltou.
- [x] O consultor responde em cima da mensagem (a citação liga a resposta à dúvida). Com uma dúvida aberta só, nem precisa citar.
- [x] `equipe` chama o plantão na hora. `assumo` deixa a conversa esperando o consultor no painel, sem retomada e sem plantão.
- [x] A resposta vira fonte só daquela conversa, por 24 horas, em qualquer tema. A tarefa volta à fila e a Donatella escreve a resposta ao cliente pelo caminho normal: validação, horário e conferência antes do envio.
- [x] Depois ela propõe guardar a resposta como conhecimento: `1` guarda, `2` não guarda, ou o consultor manda o texto corrigido. Guardado, vira conhecimento oficial aprovado por 6 meses, em nome de quem configurou.
- [x] Preço, frete, agenda, estoque, pedido, exceção e dado pessoal não viram conhecimento fixo: valem só para a conversa, e o consultor fica sabendo.
- [x] Sem resposta no prazo (padrão 10 minutos), o chamado abre e segue a passagem para humano. Resposta atrasada ainda retoma o cliente, se ninguém assumiu, e fecha o chamado como encerrado.
- [x] Sem ciclo: se a retomada não consegue responder, o chamado abre direto, sem nova pergunta. Conversa assumida fecha a dúvida. Janela de 24 horas do cliente fechada passa para o plantão.
- [x] Cartão "Perguntar a mim antes da equipe" em Agente & IA. A faixa do Chat mostra as dúvidas com o selo "Dúvida" e o tempo até o plantão.

## Contrato e operação

A SQL manual e aditiva `044-duvida-consultor.sql` cria `atendimento_operacao.duvida_consultor` (uma por caso de apoio) e `atendimento_operacao.duvida_consultor_mensagem` (pergunta, proposta e avisos ao consultor). Aplicar em `donatella_operacao` e `donatella_ensaio_operacao`. A aplicação pode consultar, inserir e atualizar; o backup pode consultar. Sem as tabelas, tudo segue como antes: o chamado abre na hora.

A configuração fica na chave `duvidas_consultor`, salva pelo painel (`ia.editar`):

```json
{"habilitado":true,"telefone":"55DDDNUMERO","modeloNome":"duvida_donatella","esperaMin":10,"diretoEquipe":["revisao"],"delegacao":{"usuarioId":"…","nome":"…","perfilId":"…","sessaoVersao":1}}
```

`diretoEquipe` aceita `humano` (cliente pediu atendente), `venda` (corporativo, orçamento, dificuldade no site), `revisao` (alergia, reembolso, desconto) e `midia` (áudio ou imagem ilegível). `esperaMin` vai de 5 a 30.

**Delegação.** Ao salvar, o painel grava quem salvou. A resposta do celular vale em nome dessa pessoa, e cada ação confere no HUB se o usuário está ativo, com a mesma sessão e com a permissão:
- `duvidas.adicionar` para responder;
- `conhecimento.adicionar` e `conhecimento.editar` para guardar.

Ligar exige `duvidas.adicionar`. Sem permissão de conhecimento, o `1` não guarda e o consultor recebe o motivo.

Template sugerido (Utilidade, 0 ou 3 variáveis: cliente, pergunta e o que faltou):

```
Dúvida da Donatella no atendimento de {{1}}.

O cliente perguntou: {{2}}
O que faltou: {{3}}

Responda em cima desta mensagem que eu continuo o atendimento. Se preferir, responda equipe para chamar o plantão.
```

**Celular com e sem o nono dígito.**
- O WhatsApp entrega o celular brasileiro de contas antigas sem o 9 (wa_id de 12 dígitos), enquanto o painel guarda com ele.
- A recepção, a marcação de contato interno e a conferência antes do envio comparam os números sem o 9. Isso vale para o consultor e para os plantões.
- Só celulares cujo número antigo começava de 6 a 9 são tratados assim; fixos nunca mudam.
- As mensagens ao consultor e aos plantões saem para o contato de onde a pessoa de fato escreve.
- A citação é reconhecida pelo wamid mesmo quando a resposta chega por outro contato.

**Resposta pelo painel (Donatella › Dúvidas).** A resposta dada por lá (gravada no caso de apoio) vale como a resposta do consultor: a Donatella retoma o cliente com ela e propõe guardar. Só conta a resposta mais nova que a última mudança da dúvida, para a retomada não se repetir. Na mesma tela a pessoa já pode guardar a informação no conhecimento; a proposta “1/2” pelo WhatsApp continua sendo enviada.

**Mensagens ao consultor.**
- A pergunta é template, na conversa interna do próprio WhatsApp do consultor (`whatsapp:<número>:<telefone>`).
- Propostas e avisos são texto e só saem dentro da janela de 24 horas do consultor; fora dela, são descartados.
- Antes do POST, o worker confere de novo a configuração, o destino, o template, as variáveis e o estado da dúvida.
- A Donatella não responde ao celular do consultor.

**Recepção.** A captura da resposta roda dentro do commit da mensagem recebida, num savepoint: uma falha nela nunca derruba a recepção. Gravar no caso, retomar e guardar conhecimento acontecem no worker, uma ação por rodada, antes dos avisos de plantão.

**Orquestrador.**
- A tarefa retomada leva `retomada` (dúvida, caso e as chamadas e o custo já usados, para os limites da tarefa contarem de novo).
- A fonte `origem: 'apoio'` entra em qualquer tema e não passa pelo filtro de conteúdo comercial mutável.
- Na retomada, as checagens de pedido de atendente, revisão, venda e mídia não se repetem.
- Ferramenta fora do ar não barra a retomada.

**Custo por dúvida.** Uma chamada ao modelo para a resposta ao cliente, que conta no limite diário. A proposta de conhecimento é montada sem modelo (pergunta do cliente + resposta do consultor); o consultor pode corrigir o texto.

## Validação

- Testes de unidade: configuração e delegação, casos que vão direto à equipe, variáveis do template, palavras `equipe`, `assumo`, `1` e `2`, o que vira conhecimento, a faixa e a retomada no orquestrador.
- Prova PostgreSQL isolada `testes/atendimento/duvida-consultor-banco.ts`: 348 verificações, com provedor falso e sem rede. Cobre:
  - fluxo completo com conhecimento guardado e o cliente seguinte respondido por ele;
  - prazo vencido com resposta atrasada;
  - `equipe`, `assumo` e caso ambíguo;
  - texto corrigido;
  - conversa assumida;
  - alergia direto à equipe;
  - retomada que falha;
  - janela fechada;
  - falta de permissão;
  - pergunta pendente recusada;
  - resposta vinda do celular sem o nono dígito;
  - resposta pelo painel, gravada no caso de apoio;
  - dúvidas desligadas.
- `chamado-humano-banco.ts` e `agente-fluxo-preparado-banco.ts` continuam passando. `agente-painel-banco.ts` já falhava na main antes desta mudança.
- Painel fictício conferido no navegador: cartão salvo, faixa com a dúvida e tela de celular.

## Próximos passos (fase 2)

- O palpite dela na pergunta.
- A caixa de dúvidas no painel em um passo.
- Aprender com as conversas assumidas.
- Resumo semanal do que aprendeu.
- Autonomia por assunto.
- Resposta por áudio.
