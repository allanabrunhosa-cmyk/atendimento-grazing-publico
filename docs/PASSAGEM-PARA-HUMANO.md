# Passagem para humano — 30/11/2026

## Objetivo e critérios

Quando a Donatella chama a equipe, o chamado vai para a equipe certa e alguém é avisado na hora. Antes, todo chamado caía numa fila única `apoio`, sem aviso: o alerta de plantão legado fica desligado no modo painel (`automacoesApoioHabilitadas=!painelDonatellaPreparado`).

- [x] Chamado aberto na mesma rodada do caso de apoio, um por caso e um aberto por conversa.
- [x] Comercial: pedido corporativo, orçamento e dificuldade no site. Suporte: tema pedido, alergia ou exceção, ou cliente com pedido em andamento. O resto vai para o Comercial.
- [x] Aviso por WhatsApp ao plantão da equipe na hora, a qualquer horário. Sem ninguém assumir: novo aviso aos 15 minutos e o gestor aos 30.
- [x] Assumir ou encerrar a conversa fecha o chamado. Aviso pendente de chamado já assumido é recusado no envio.
- [x] Faixa fixa no topo da lista do Chat com os chamados aguardando, equipe e tempo de espera. Som próprio, diferente do de mensagem nova, na chegada e aos 15 minutos.
- [x] Cartão "Passagem para humano" em Agente & IA: liga o aviso, escolhe o template e cadastra os celulares (Comercial, Suporte e gestor opcional).
- [x] A Donatella não responde aos celulares de plantão.
- [x] Independente do alerta legado e do follow-up: ligar os chamados não religa esses.

## Contrato e operação

A SQL manual e aditiva `043-chamado-humano.sql` cria `atendimento_operacao.chamado_humano` e `atendimento_operacao.chamado_aviso`. Aplicar em `donatella_operacao` e `donatella_ensaio_operacao`. Não altera tabelas existentes. A aplicação pode consultar, inserir e atualizar; o backup pode consultar. Sem as tabelas, o código não abre chamados nem avisa, e a faixa fica vazia: a ordem entre publicar e aplicar a SQL não quebra o atendimento.

A configuração fica na chave `chamados_humano` da tabela de configuração, salva pelo painel (`ia.editar`):

```json
{"habilitado":true,"modeloNome":"chamado_donatella","telefones":{"comercial":"55DDDNUMERO","suporte":"55DDDNUMERO","gestor":""}}
```

Telefones só com dígitos e DDI. No Brasil, celular com 9 dígitos começando com 9, ou fixo com 8 começando de 2 a 5. O gestor é opcional; sem ele não há escalada.

O template do aviso precisa estar aprovado na biblioteca, com 0 ou 3 variáveis, nessa ordem: equipe, cliente e motivo. Usar categoria Utilidade: template de Marketing cai no limite por pessoa da Meta (código 131049). Sugestão:

```
Novo chamado da Donatella para a equipe {{1}}.

Cliente: {{2}}
Motivo: {{3}}

Abra o painel de atendimento para assumir a conversa.
```

O aviso sai pela fila comum de envio, com a identidade da Donatella, para o contato do próprio WhatsApp de cada plantão (`whatsapp:<número>:<telefone>`). Se o número já é um contato, ele é reaproveitado; a resposta do plantão no celular cai na mesma conversa. Antes do POST, o worker confere de novo: chamado ainda aberto, configuração, template, variáveis e destino iguais aos registrados.

Rotas: `GET /agente/chamados` (estado e configuração, `ia.visualizar`), `POST /agente/chamados/configurar` (`ia.editar`) e `GET /chamados` (abertos, `consultar`).

Os avisos só saem com a Donatella ligada. Em homologação, só para conversas fictícias. Um chamado aberto há mais de 12 horas não recebe aviso; aberto há mais de 24, expira.

A Donatella continua respondendo o cliente enquanto o chamado espera um humano. Isso não mudou.

Com as dúvidas ao consultor ligadas (`docs/DUVIDAS-CONSULTOR.md`), o chamado só abre quando o consultor não responde no prazo, pede `equipe`, não pode ser avisado ou a retomada não consegue responder. Os casos marcados para ir direto à equipe continuam abrindo o chamado na hora.

## Aviso ao cliente nos casos de pedido — 04/12/2026

Antes, toda passagem era silenciosa: o cliente não recebia nada. Agora, nos casos de pedido, a Donatella responde antes de chamar a equipe.

Casos cobertos (`src/lib/atendimento/passagem-avisada.ts`):
- cancelamento ou mudança de pedido já feito;
- reclamação, reembolso e estorno;
- problema no pedido recebido: item que faltou ou não veio, produto errado, trocado, estragado, quebrado ou aberto.

Como fica a resposta:
- A Donatella lê o Conhecimento e explica a regra em até três frases, sem prometer cancelamento, estorno, reenvio, troca ou vale-compra.
- O servidor acrescenta o aviso fixo: "Vou acionar o setor responsável, nosso time de suporte, que continua o seu atendimento por aqui."
- Vai só o aviso quando:
  - não há regra;
  - nenhuma skill de exceções consulta o Conhecimento;
  - o modelo falha ou pede apoio;
  - o texto traz fato sem fonte.

Como sai:
- O chamado abre como antes, para o Suporte (tema `excecao`).
- O aviso só sai depois que o caso abre. Se o caso falhar, o aviso fica guardado na pendência e sai na nova tentativa.
- A conversa vai para a fila `apoio` antes do envio.
- O envio usa a mesma fila das respostas, com `automatico_preparado` para retomar se o processo cair. Depois do aviso não há follow-up da Donatella.

Ficam como antes, sem aviso:
- alergia;
- desconto;
- pedido de atendente;
- venda que já está com a equipe (corporativo, orçamento, dificuldade no site);
- mídia sem transcrição confiável.

Para a regra entrar na resposta, uma skill precisa ter "exceções" em "Entra quando o cliente fala de" e "Conhecimento aprovado" em "Pode consultar". Sem isso, vai só o aviso.

Na mesma mudança, perguntas de entrega, agenda, pedido, preço e estoque passam a ler o Conhecimento junto da ferramenta. O que cita preço, valor, estoque, disponibilidade, frete ou prazo continua de fora; produto segue a regra anterior, que também exclui entrega. Também aqui a skill do assunto precisa ter "Conhecimento aprovado".

## Validação

- Testes de unidade: roteamento, etapas dos avisos, variáveis do template, configuração e telefones.
- Prova PostgreSQL isolada `testes/atendimento/chamado-humano-banco.ts`: 84 verificações, sem chamada ao modelo nem à rede. Cobre:
  - chamado Comercial com aviso, novo aviso e escalada;
  - chamado Suporte assumido antes do envio;
  - resposta do plantão sem virar tarefa;
  - celular de plantão que já era contato;
  - template retirado;
  - cancelamento com aviso ao cliente, uma vez só, e conversa na fila da equipe (04/12);
  - encerramento e Donatella desligada.
- `agente-fluxo-preparado-banco.ts` continua passando.
- Painel fictício conferido no navegador: faixa, abrir conversa, assumir e configuração.
