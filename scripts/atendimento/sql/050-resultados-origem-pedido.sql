-- Manual e aditiva. Origem e pagamento de cada pedido do site, para a aba Resultados.
-- lancado_equipe: a equipe criou o pedido no painel da loja (verdadeiro) ou o cliente
-- comprou no site (falso). Nulo é pedido guardado antes desta SQL, até ser relido.
-- pago_em: quando foi pago. A venda conta nesse dia, como no relatório da loja.
-- versao_campos: o serviço relê a loja uma vez quando passa a guardar campos novos.
-- A versão anterior do serviço continua funcionando com estas colunas.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_RESULTADOS_BANCO_RECUSADO'; END IF;
END $$;
ALTER TABLE atendimento_operacao.woo_historico ADD COLUMN IF NOT EXISTS lancado_equipe boolean;
ALTER TABLE atendimento_operacao.woo_historico ADD COLUMN IF NOT EXISTS pago_em timestamptz;
CREATE INDEX IF NOT EXISTS woo_historico_venda ON atendimento_operacao.woo_historico(empresa_id,(coalesce(pago_em,criado_em)));
ALTER TABLE atendimento_operacao.woo_historico_carga ADD COLUMN IF NOT EXISTS versao_campos integer NOT NULL DEFAULT 1 CHECK(versao_campos BETWEEN 1 AND 1000);
COMMIT;
