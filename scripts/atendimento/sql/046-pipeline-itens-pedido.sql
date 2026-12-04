-- Manual e aditiva. Produtos do pedido no card do Pipeline: nome, quantidade e as
-- opções escolhidas (sabor, montagem). Vem do pedido no site; sem preço nem endereço.
-- Não envia mensagens nem liga IA.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_PIPELINE_ITENS_BANCO_RECUSADO'; END IF;
END $$;
ALTER TABLE atendimento_operacao.negocio ADD COLUMN itens jsonb CHECK(itens IS NULL OR jsonb_typeof(itens)='array' AND octet_length(itens::text)<=32768);
COMMIT;
