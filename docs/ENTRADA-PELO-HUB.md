# Entrada pelo HUB, sem novo login

Desde 09/12/2026 quem já está autenticado no HUB abre o Atendimento sem digitar a senha de novo.
O login com e-mail e senha continua igual para quem chega direto pelo endereço do Atendimento.

## Como funciona

- No HUB, o atalho do Atendimento confere sessão e permissão, grava no banco central o hash de
  um passe aleatório válido por 60 segundos e redireciona para `/operacao/entrada-hub?passe=…`.
- `entrarPeloHub` (`operacao-autenticacao-hub.ts`) confere o hash na view central
  `atendimento_integracao.entrada_hub`, relê a identidade em `atendimento_integracao.identidade`
  e aplica as condições do login: conta ativa, não excluída, com senha definida e permissão de
  consultar. No lugar da senha, exige que a versão da sessão gravada com o passe seja a atual.
- O vínculo local é provisionado como no login. Vínculo revogado explicitamente continua recusado.
- O token da sessão deriva do passe com o segredo do servidor (HMAC). Repetir o passe colide na
  chave primária de `atendimento_acesso.sessao` e não abre outra sessão. Conhecer o passe não
  revela o cookie. A sessão dura 8 horas, como a do login.
- A rota (`operacao-runtime.ts`) sempre responde 303 para `/operacao/chat`, sem cache e sem
  Referer. Com passe válido leva o cookie. Sem ele, o chat mantém a sessão existente ou leva ao login.

## Cuidados

- A view é criada por migration do HUB. Enquanto ela não existir, o passe é tratado como
  ausente (`42P01`) e a pessoa cai no login.
- O passe não substitui o token do acesso delegado do MCP nem o contrário. São views diferentes.
- Não há tabela nova neste banco nem SQL a aplicar: o uso único usa a chave primária da sessão.
- Testes: `testes/atendimento/entrada-hub.test.ts`, com simulações.
