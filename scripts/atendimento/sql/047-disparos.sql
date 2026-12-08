-- Manual e aditiva. Central de Disparos, parte do servidor: campanhas guardadas como
-- rascunho, os contatos de cada campanha e a lista de quem pediu para não receber.
-- As regras ficam em configuracao, chave 'disparos_regras', criada no primeiro
-- salvamento. Não envia mensagens: o envio entra numa etapa própria.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_DISPAROS_BANCO_RECUSADO'; END IF;
END $$;
-- Campanha. As exclusões são as contas por motivo feitas ao salvar.
CREATE TABLE atendimento_operacao.disparo_campanha(
 id uuid PRIMARY KEY,
 nome text NOT NULL CHECK(length(btrim(nome)) BETWEEN 1 AND 120),
 situacao text NOT NULL DEFAULT 'rascunho' CHECK(situacao IN ('rascunho','agendada','enviando','pausada','concluida','cancelada')),
 modelo_id text NOT NULL CHECK(length(modelo_id) BETWEEN 1 AND 180),
 modelo_nome text NOT NULL CHECK(length(modelo_nome) BETWEEN 1 AND 512),
 variavel text NOT NULL CHECK(variavel IN ('primeiro_nome','texto_fixo')),
 quem_responde text NOT NULL CHECK(quem_responde IN ('donatella','comercial')),
 inicio timestamptz,
 ritmo smallint NOT NULL CHECK(ritmo IN (10,20,30,40,50,60)),
 lista_nome text NOT NULL CHECK(length(btrim(lista_nome)) BETWEEN 1 AND 120),
 linhas integer NOT NULL CHECK(linhas BETWEEN 0 AND 20000),
 exclusoes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(exclusoes)='array'),
 criada_por text NOT NULL CHECK(length(criada_por) BETWEEN 1 AND 200),
 criada_por_nome text NOT NULL CHECK(length(criada_por_nome) BETWEEN 1 AND 200),
 versao bigint NOT NULL DEFAULT 1 CHECK(versao>=1),
 criada_em timestamptz NOT NULL DEFAULT now(),
 atualizada_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operacao_disparo_campanha_criada ON atendimento_operacao.disparo_campanha(criada_em DESC);
REVOKE ALL ON atendimento_operacao.disparo_campanha FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.disparo_campanha TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.disparo_campanha TO donatella_operacao_backup;
-- Quem recebe a campanha, na ordem da lista. A chave junta o celular com e sem o
-- nono dígito. enviado_em fica vazio até o envio existir.
CREATE TABLE atendimento_operacao.disparo_contato(
 campanha_id uuid NOT NULL REFERENCES atendimento_operacao.disparo_campanha(id),
 chave text NOT NULL CHECK(chave ~ '^[1-9][0-9]{7,14}$'),
 posicao integer NOT NULL CHECK(posicao BETWEEN 0 AND 19999),
 telefone text NOT NULL CHECK(telefone ~ '^[1-9][0-9]{7,14}$'),
 nome text NOT NULL DEFAULT '' CHECK(length(nome)<=30),
 situacao text NOT NULL DEFAULT 'na_fila' CHECK(situacao IN ('na_fila','enviado','entregue','lido','falhou')),
 enviado_em timestamptz,
 PRIMARY KEY(campanha_id,chave),
 UNIQUE(campanha_id,posicao)
);
CREATE INDEX operacao_disparo_contato_enviado ON atendimento_operacao.disparo_contato(chave,enviado_em) WHERE enviado_em IS NOT NULL;
REVOKE ALL ON atendimento_operacao.disparo_contato FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.disparo_contato TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.disparo_contato TO donatella_operacao_backup;
-- Quem pediu para não receber disparos. Vale para toda campanha.
CREATE TABLE atendimento_operacao.disparo_descadastro(
 chave text PRIMARY KEY CHECK(chave ~ '^[1-9][0-9]{7,14}$'),
 id uuid NOT NULL UNIQUE,
 telefone text NOT NULL CHECK(telefone ~ '^[1-9][0-9]{7,14}$'),
 nome text NOT NULL DEFAULT '' CHECK(length(nome)<=200),
 como text NOT NULL CHECK(como IN ('botao','palavra','equipe','bloqueio')),
 detalhe text NOT NULL DEFAULT '' CHECK(length(detalhe)<=200),
 campanha_id uuid REFERENCES atendimento_operacao.disparo_campanha(id),
 autor_id text CHECK(autor_id IS NULL OR length(autor_id) BETWEEN 1 AND 200),
 em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operacao_disparo_descadastro_em ON atendimento_operacao.disparo_descadastro(em DESC);
REVOKE ALL ON atendimento_operacao.disparo_descadastro FROM PUBLIC;
GRANT SELECT,INSERT ON atendimento_operacao.disparo_descadastro TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.disparo_descadastro TO donatella_operacao_backup;
COMMIT;
