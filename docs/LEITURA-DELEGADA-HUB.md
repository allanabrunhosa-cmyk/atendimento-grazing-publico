# Leitura delegada pelo HUB (MCP)

Desde 02/12/2026 o MCP do HUB consulta o Atendimento em nome de um usuário do HUB.
É somente leitura: nada envia mensagem, altera conversa ou grava registro.

## Como funciona

- O HUB grava, no banco central, o hash de um token aleatório válido por 60 segundos e
  chama a API de operação com `Authorization: Bearer <token>`, sem cookie.
- `autenticarDelegado` (`operacao-autenticacao-hub.ts`) confere o hash na view central
  `atendimento_integracao.acesso_delegado`, relê a identidade em
  `atendimento_integracao.identidade` e exige o vínculo local do usuário. A identidade
  resultante leva `delegada: true`.
- O servidor (`operacao-servidor.ts`) só atende identidade delegada em `GET` nas rotas de
  `operacao-acesso-delegado.ts`: `/conversas`, `/historico`, `/contatos`, `/contato`,
  `/pipeline`, `/agenda`, `/atividades`, `/status` e `/equipe`. O resto responde
  `403 ACESSO_DELEGADO_SOMENTE_LEITURA`, mesmo que o usuário tenha a permissão.
- Cada rota continua conferindo as permissões do usuário no HUB, como na sessão normal.
- Páginas do painel, login, eventos em tempo real, anexos e rascunhos não aceitam o token.

## Cuidados

- A view é criada por migration do HUB. Enquanto ela não existir, o token é tratado como
  ausente (`42P01`) e a chamada responde `401`.
- Rota nova de leitura só fica disponível ao HUB se entrar na lista, de propósito. A
  mesma lista existe no HUB (`src/lib/atendimento/leitura-delegada.ts`).
- Não adicionar rota de escrita à lista. Escrita pelo MCP exigiria outra decisão.
- Testes: `testes/atendimento/acesso-delegado-hub.test.ts`, com simulações.
