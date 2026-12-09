-- Manual e aditiva. Central de Disparos, envio: cada contato da campanha vira uma
-- intenção na fila comum do Chat (atendimento_operacao.intencao), no ritmo e no
-- horário das Regras. O status de entregue/lido/falhou vem dessa intenção e da
-- mensagem; aqui ficam só o vínculo, o motivo de quem saiu na hora do envio, os
-- testes e a imagem do cabeçalho enviada à Meta. Depende da 047.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_DISPAROS_BANCO_RECUSADO'; END IF;
 IF to_regclass('atendimento_operacao.disparo_campanha') IS NULL THEN RAISE EXCEPTION 'OPERACAO_DISPAROS_047_AUSENTE'; END IF;
END $$;
-- Quem mandou enviar, quando começou, foi retomada e terminou, e por que parou sozinha.
-- As pausas automáticas contam só o que aconteceu depois da última retomada.
ALTER TABLE atendimento_operacao.disparo_campanha
 ADD COLUMN IF NOT EXISTS iniciada_por text CHECK(iniciada_por IS NULL OR length(iniciada_por) BETWEEN 1 AND 200),
 ADD COLUMN IF NOT EXISTS iniciada_por_nome text CHECK(iniciada_por_nome IS NULL OR length(iniciada_por_nome) BETWEEN 1 AND 200),
 ADD COLUMN IF NOT EXISTS iniciada_em timestamptz,
 ADD COLUMN IF NOT EXISTS retomada_em timestamptz,
 ADD COLUMN IF NOT EXISTS concluida_em timestamptz,
 ADD COLUMN IF NOT EXISTS qualidade_inicio text CHECK(qualidade_inicio IS NULL OR qualidade_inicio IN ('alta','media','baixa','desconhecida')),
 ADD COLUMN IF NOT EXISTS motivo_pausa text CHECK(motivo_pausa IS NULL OR motivo_pausa ~ '^[A-Z0-9_]{1,60}$');
-- O contato aponta para a intenção que o levou. 'fora' é quem saiu por uma regra
-- da casa na hora do envio (motivo em codigo); 'falhou' antes da fila também tem codigo.
ALTER TABLE atendimento_operacao.disparo_contato
 ADD COLUMN IF NOT EXISTS intencao_id uuid,
 ADD COLUMN IF NOT EXISTS conversa_id uuid,
 ADD COLUMN IF NOT EXISTS enfileirado_em timestamptz,
 ADD COLUMN IF NOT EXISTS tentativa smallint NOT NULL DEFAULT 0 CHECK(tentativa BETWEEN 0 AND 50),
 ADD COLUMN IF NOT EXISTS codigo text CHECK(codigo IS NULL OR codigo ~ '^[A-Za-z0-9_]{1,80}$');
ALTER TABLE atendimento_operacao.disparo_contato DROP CONSTRAINT IF EXISTS disparo_contato_situacao_check;
ALTER TABLE atendimento_operacao.disparo_contato ADD CONSTRAINT disparo_contato_situacao_check CHECK(situacao IN ('na_fila','enviado','entregue','lido','falhou','fora'));
CREATE UNIQUE INDEX IF NOT EXISTS operacao_disparo_contato_intencao ON atendimento_operacao.disparo_contato(intencao_id) WHERE intencao_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS operacao_disparo_contato_fila ON atendimento_operacao.disparo_contato(campanha_id,posicao) WHERE situacao='na_fila';
CREATE INDEX IF NOT EXISTS operacao_disparo_contato_enfileirado ON atendimento_operacao.disparo_contato(enfileirado_em) WHERE enfileirado_em IS NOT NULL;
-- Teste enviado a um número da equipe. Enviar a campanha exige um teste recente do template.
CREATE TABLE IF NOT EXISTS atendimento_operacao.disparo_teste(
 id uuid PRIMARY KEY,
 modelo_id text NOT NULL CHECK(length(modelo_id) BETWEEN 1 AND 180),
 variavel text NOT NULL CHECK(variavel IN ('primeiro_nome','texto_fixo')),
 telefone text NOT NULL CHECK(telefone ~ '^[1-9][0-9]{7,14}$'),
 intencao_id uuid NOT NULL UNIQUE,
 autor_id text NOT NULL CHECK(length(autor_id) BETWEEN 1 AND 200),
 autor_nome text NOT NULL CHECK(length(autor_nome) BETWEEN 1 AND 200),
 em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS operacao_disparo_teste_em ON atendimento_operacao.disparo_teste(modelo_id,em DESC);
REVOKE ALL ON atendimento_operacao.disparo_teste FROM PUBLIC;
GRANT SELECT,INSERT ON atendimento_operacao.disparo_teste TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.disparo_teste TO donatella_operacao_backup;
-- Imagem do cabeçalho do template, enviada uma vez à Meta. O id vale 30 dias e
-- muda quando o template muda (contrato).
CREATE TABLE IF NOT EXISTS atendimento_operacao.disparo_midia(
 modelo_id text PRIMARY KEY CHECK(length(modelo_id) BETWEEN 1 AND 180),
 contrato text NOT NULL CHECK(contrato ~ '^[a-f0-9]{64}$'),
 midia_id text NOT NULL CHECK(midia_id ~ '^[0-9]{5,100}$'),
 enviada_em timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON atendimento_operacao.disparo_midia FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.disparo_midia TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.disparo_midia TO donatella_operacao_backup;
-- Descadastro pela conversa: a mensagem que pediu e a confirmação enviada.
ALTER TABLE atendimento_operacao.disparo_descadastro
 ADD COLUMN IF NOT EXISTS mensagem_id uuid,
 ADD COLUMN IF NOT EXISTS conversa_id uuid,
 ADD COLUMN IF NOT EXISTS confirmar boolean NOT NULL DEFAULT false,
 ADD COLUMN IF NOT EXISTS confirmacao_intencao_id uuid;
CREATE UNIQUE INDEX IF NOT EXISTS operacao_disparo_descadastro_confirmacao ON atendimento_operacao.disparo_descadastro(confirmacao_intencao_id) WHERE confirmacao_intencao_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS operacao_disparo_descadastro_confirmar ON atendimento_operacao.disparo_descadastro(em) WHERE confirmar AND confirmacao_intencao_id IS NULL;
GRANT UPDATE ON atendimento_operacao.disparo_descadastro TO donatella_operacao_app;
COMMIT;
