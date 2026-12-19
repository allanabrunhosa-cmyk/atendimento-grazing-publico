-- Manual e aditiva. Central de Disparos, edição: trocar a lista de um rascunho ou de uma
-- campanha agendada apaga os contatos guardados e grava os da lista nova. O servidor só
-- apaga contatos de campanha que ainda não pôs ninguém na fila do Chat. Depende da 048.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_DISPAROS_BANCO_RECUSADO'; END IF;
 IF to_regclass('atendimento_operacao.disparo_teste') IS NULL THEN RAISE EXCEPTION 'OPERACAO_DISPAROS_048_AUSENTE'; END IF;
END $$;
GRANT DELETE ON atendimento_operacao.disparo_contato TO donatella_operacao_app;
COMMIT;
