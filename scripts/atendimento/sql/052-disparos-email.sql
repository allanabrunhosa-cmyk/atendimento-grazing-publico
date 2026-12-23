-- Manual e aditiva. Central de Disparos, canal E-mail, parte do servidor: campanhas em
-- rascunho, quem recebe, quem saiu da lista e as fotos dos e-mails. As regras ficam em
-- configuracao, chave 'disparos_email_regras', criada no primeiro salvamento.
-- Não envia e-mails: o envio entra numa etapa própria.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_DISPAROS_BANCO_RECUSADO'; END IF;
END $$;
CREATE TABLE atendimento_operacao.email_campanha(
 id uuid PRIMARY KEY,
 nome text NOT NULL CHECK(length(btrim(nome)) BETWEEN 1 AND 120),
 situacao text NOT NULL DEFAULT 'rascunho' CHECK(situacao IN ('rascunho','agendada','enviando','pausada','concluida','cancelada')),
 conteudo jsonb NOT NULL CHECK(jsonb_typeof(conteudo)='object' AND length(conteudo::text)<=40000),
 inicio timestamptz,
 dias smallint NOT NULL CHECK(dias IN (1,2,3)),
 lista_nome text NOT NULL CHECK(length(btrim(lista_nome)) BETWEEN 1 AND 120),
 linhas integer NOT NULL CHECK(linhas BETWEEN 0 AND 20000),
 exclusoes jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(exclusoes)='array'),
 criada_por text NOT NULL CHECK(length(criada_por) BETWEEN 1 AND 200),
 criada_por_nome text NOT NULL CHECK(length(criada_por_nome) BETWEEN 1 AND 200),
 versao bigint NOT NULL DEFAULT 1 CHECK(versao>=1),
 criada_em timestamptz NOT NULL DEFAULT now(),
 atualizada_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operacao_email_campanha_criada ON atendimento_operacao.email_campanha(criada_em DESC);
REVOKE ALL ON atendimento_operacao.email_campanha FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.email_campanha TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.email_campanha TO donatella_operacao_backup;
-- Quem recebe, na ordem da lista. enviado_em e situacao_em ficam vazios até o envio existir.
-- DELETE serve para trocar a lista de um rascunho.
CREATE TABLE atendimento_operacao.email_contato(
 campanha_id uuid NOT NULL REFERENCES atendimento_operacao.email_campanha(id),
 email text NOT NULL CHECK(length(email) BETWEEN 6 AND 254 AND email=lower(email) AND email LIKE '%_@_%'),
 posicao integer NOT NULL CHECK(posicao BETWEEN 0 AND 19999),
 nome text NOT NULL DEFAULT '' CHECK(length(nome)<=30),
 situacao text NOT NULL DEFAULT 'na_fila' CHECK(situacao IN ('na_fila','enviado','entregue','aberto','clicou','falhou','fora')),
 codigo text CHECK(codigo IS NULL OR codigo ~ '^[A-Za-z0-9_]{1,40}$'),
 enviado_em timestamptz,
 situacao_em timestamptz,
 PRIMARY KEY(campanha_id,email),
 UNIQUE(campanha_id,posicao)
);
CREATE INDEX operacao_email_contato_enviado ON atendimento_operacao.email_contato(email,enviado_em) WHERE enviado_em IS NOT NULL;
CREATE INDEX operacao_email_contato_enviado_em ON atendimento_operacao.email_contato(enviado_em) WHERE enviado_em IS NOT NULL;
REVOKE ALL ON atendimento_operacao.email_contato FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE,DELETE ON atendimento_operacao.email_contato TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.email_contato TO donatella_operacao_backup;
-- Quem não recebe mais e-mail: saiu pelo link, marcou como spam, ou o endereço não existe.
CREATE TABLE atendimento_operacao.email_descadastro(
 email text PRIMARY KEY CHECK(length(email) BETWEEN 6 AND 254 AND email=lower(email) AND email LIKE '%_@_%'),
 id uuid NOT NULL UNIQUE,
 nome text NOT NULL DEFAULT '' CHECK(length(nome)<=200),
 como text NOT NULL CHECK(como IN ('link','denuncia','voltou','equipe')),
 campanha_id uuid REFERENCES atendimento_operacao.email_campanha(id),
 autor_id text CHECK(autor_id IS NULL OR length(autor_id) BETWEEN 1 AND 200),
 em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX operacao_email_descadastro_em ON atendimento_operacao.email_descadastro(em DESC);
CREATE INDEX operacao_email_descadastro_campanha ON atendimento_operacao.email_descadastro(campanha_id) WHERE campanha_id IS NOT NULL;
REVOKE ALL ON atendimento_operacao.email_descadastro FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.email_descadastro TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.email_descadastro TO donatella_operacao_backup;
-- Foto do e-mail. O endereço público é o resumo do conteúdo: a mesma foto entra uma vez só
-- e nunca muda, porque os e-mails já enviados continuam apontando para ela.
CREATE TABLE atendimento_operacao.email_imagem(
 resumo text PRIMARY KEY CHECK(resumo ~ '^[a-f0-9]{64}$'),
 mime text NOT NULL CHECK(mime IN ('image/jpeg','image/png')),
 bytes bytea NOT NULL CHECK(octet_length(bytes) BETWEEN 100 AND 307200),
 autor_id text NOT NULL CHECK(length(autor_id) BETWEEN 1 AND 200),
 criada_em timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON atendimento_operacao.email_imagem FROM PUBLIC;
GRANT SELECT,INSERT ON atendimento_operacao.email_imagem TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.email_imagem TO donatella_operacao_backup;
COMMIT;
