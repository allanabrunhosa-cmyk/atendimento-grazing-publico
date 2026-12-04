# Acesso delegado pelo HUB (MCP)

Desde 02/12/2026 o MCP do HUB consulta o Atendimento em nome de um usuário do HUB.
Desde 04/12/2026 ele também executa uma lista fechada de escritas, por decisão do responsável.

## Leitura

- O HUB grava, no banco central, o hash de um token aleatório válido por 60 segundos e
  chama a API de operação com `Authorization: Bearer <token>`, sem cookie.
- `autenticarDelegado` (`operacao-autenticacao-hub.ts`) confere o hash na view central
  `atendimento_integracao.acesso_delegado`, relê a identidade em
  `atendimento_integracao.identidade` e exige o vínculo local do usuário. A identidade
  resultante leva `delegada: true`.
- O servidor (`operacao-servidor.ts`) atende o token de leitura só em `GET` nas rotas de
  `operacao-acesso-delegado.ts`: `/conversas`, `/historico`, `/contatos`, `/contato`,
  `/pipeline`, `/agenda`, `/atividades`, `/status`, `/equipe`, `/modelos` e
  `/mensagens/estado`. O resto responde `403 ACESSO_DELEGADO_SOMENTE_LEITURA`.
- Cada rota continua conferindo as permissões do usuário no HUB, como na sessão normal.
- Páginas do painel, login, eventos em tempo real, anexos e rascunhos não aceitam o token.

## Escrita

- Fora do `GET`, o token é conferido em outra view, `atendimento_integracao.acesso_delegado_escrita`,
  que devolve também `pedido_hash`: o SHA-256 de método, rota e corpo, calculado pelo HUB.
  O servidor recalcula o hash com o corpo recebido. Diferente: `403 ACESSO_DELEGADO_PEDIDO_RECUSADO`.
  O token serve para um único pedido.
- Rotas aceitas (`rotaEscritaDelegada`): `POST /conversa/{id}/acao`, `POST /conversa/{id}/lembrete`,
  `POST /mensagens/envio`, `POST /mensagens/tentar-novamente`, `POST /contatos/criar`,
  `PUT /contatos/editar`, `POST /contatos/iniciar-conversa`, `POST /pipeline` e `PUT /agenda`.
  Fora da lista, ou com consulta na URL: `403 ACESSO_DELEGADO_ROTA_RECUSADA`.
- O envio delegado aceita só `text` e `template`, sem anexo.
- Sem cookie não há CSRF a conferir: a origem e o CSRF continuam obrigatórios na sessão normal.
- Valem as mesmas regras da tela: permissões do usuário, versão, conversa assumida, janela
  de 24 horas, modo do serviço e fase do chat (`escritaChatPermitida`).
- A mensagem sai como autor humano, assinada com o nome do usuário do HUB que autorizou a
  conexão. Para separar a IA das pessoas, o HUB autoriza a conexão por um usuário dedicado.

## Cuidados

- As views são criadas por migrations do HUB. Enquanto não existirem, o token é tratado
  como ausente (`42P01`) e a chamada responde `401`.
- Rota nova só fica disponível ao HUB se entrar na lista, de propósito. As mesmas listas
  existem no HUB (`src/lib/atendimento/leitura-delegada.ts`).
- Ficam fora da escrita: configuração, modelos, atalhos, anexos, rascunhos, leitura de
  mensagens, controle e conhecimento da agente, dúvidas ao consultor.
- Testes: `testes/atendimento/acesso-delegado-hub.test.ts`, com simulações.
