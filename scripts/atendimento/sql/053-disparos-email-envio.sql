-- Manual e aditiva. Central de Disparos, canal E-mail: envio pela Resend. Cada dia da
-- campanha vira um ou dois lotes (com e sem nome); cada lote é uma campanha (broadcast)
-- na Resend. Guarda também os testes para a equipe. Depende da 052.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_DISPAROS_BANCO_RECUSADO'; END IF;
 IF to_regclass('atendimento_operacao.email_campanha') IS NULL THEN RAISE EXCEPTION 'OPERACAO_DISPAROS_052_AUSENTE'; END IF;
END $$;
ALTER TABLE atendimento_operacao.email_campanha
 ADD COLUMN IF NOT EXISTS iniciada_por text CHECK(iniciada_por IS NULL OR length(iniciada_por) BETWEEN 1 AND 200),
 ADD COLUMN IF NOT EXISTS iniciada_por_nome text CHECK(iniciada_por_nome IS NULL OR length(iniciada_por_nome) BETWEEN 1 AND 200),
 ADD COLUMN IF NOT EXISTS iniciada_em timestamptz,
 ADD COLUMN IF NOT EXISTS retomada_em timestamptz,
 ADD COLUMN IF NOT EXISTS concluida_em timestamptz,
 ADD COLUMN IF NOT EXISTS motivo_pausa text CHECK(motivo_pausa IS NULL OR motivo_pausa ~ '^[A-Z0-9_]{1,60}$');
-- preparado_em: o contato já está na Resend, no grupo do lote.
ALTER TABLE atendimento_operacao.email_contato
 ADD COLUMN IF NOT EXISTS lote smallint CHECK(lote BETWEEN 0 AND 9),
 ADD COLUMN IF NOT EXISTS preparado_em timestamptz;
CREATE INDEX IF NOT EXISTS operacao_email_contato_lote ON atendimento_operacao.email_contato(campanha_id,lote,posicao) WHERE situacao='na_fila';
CREATE TABLE IF NOT EXISTS atendimento_operacao.email_lote(
 id uuid PRIMARY KEY,
 campanha_id uuid NOT NULL REFERENCES atendimento_operacao.email_campanha(id),
 ordem smallint NOT NULL CHECK(ordem BETWEEN 0 AND 9),
 dia smallint NOT NULL CHECK(dia BETWEEN 1 AND 3),
 com_nome boolean NOT NULL,
 -- disparando: o pedido de envio saiu e a resposta ainda não foi confirmada.
 situacao text NOT NULL DEFAULT 'aguardando' CHECK(situacao IN ('aguardando','preparando','conferindo','pronto','disparando','enviado','vazio')),
 segmento_id text CHECK(segmento_id IS NULL OR segmento_id ~ '^[A-Za-z0-9-]{8,64}$'),
 broadcast_id text UNIQUE CHECK(broadcast_id IS NULL OR broadcast_id ~ '^[A-Za-z0-9-]{8,64}$'),
 tentativas smallint NOT NULL DEFAULT 0 CHECK(tentativas BETWEEN 0 AND 100),
 disparado_em timestamptz,
 enviado_em timestamptz,
 limpar_em timestamptz,
 UNIQUE(campanha_id,ordem)
);
CREATE INDEX IF NOT EXISTS operacao_email_lote_segmento ON atendimento_operacao.email_lote(limpar_em) WHERE segmento_id IS NOT NULL;
REVOKE ALL ON atendimento_operacao.email_lote FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.email_lote TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.email_lote TO donatella_operacao_backup;
-- Teste para um e-mail da equipe. Enviar a campanha exige um teste recente do mesmo conteúdo.
CREATE TABLE IF NOT EXISTS atendimento_operacao.email_teste(
 id uuid PRIMARY KEY,
 assinatura text NOT NULL CHECK(assinatura ~ '^[a-z0-9-]{3,40}$'),
 email text NOT NULL CHECK(length(email) BETWEEN 6 AND 254),
 autor_id text NOT NULL CHECK(length(autor_id) BETWEEN 1 AND 200),
 em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS operacao_email_teste_em ON atendimento_operacao.email_teste(em DESC);
REVOKE ALL ON atendimento_operacao.email_teste FROM PUBLIC;
GRANT SELECT,INSERT ON atendimento_operacao.email_teste TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.email_teste TO donatella_operacao_backup;
COMMIT;
