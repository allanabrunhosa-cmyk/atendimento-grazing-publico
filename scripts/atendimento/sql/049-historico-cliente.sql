-- Manual e aditiva. Histórico de pedidos do site por telefone, para a coluna do cliente
-- no Chat e para o resumo da Donatella. Guarda o mínimo: telefone do comprador, datas,
-- situação, total, dia e horário da entrega e os produtos. Sem nome, e-mail, endereço,
-- CPF, CNPJ, observação ou opções escritas pelo cliente.
-- Separada de woo_pedido, que controla as notificações: carregar o histórico não cria
-- evento, não dispara aviso e não mexe no quadro do Pipeline.
-- Não envia mensagens nem liga IA. A carga é feita pelo serviço, só leitura na loja.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_HISTORICO_CLIENTE_BANCO_RECUSADO'; END IF;
END $$;
-- Pedido sem telefone utilizável também entra, com telefone nulo: não aparece para
-- ninguém, mas permite conferir a carga contra o total da loja.
CREATE TABLE IF NOT EXISTS atendimento_operacao.woo_historico(
 empresa_id text NOT NULL CHECK(length(empresa_id) BETWEEN 1 AND 100),
 external_id text NOT NULL CHECK(external_id ~ '^[1-9][0-9]{0,19}$'),
 telefone text CHECK(telefone IS NULL OR telefone ~ '^[1-9][0-9]{7,14}$'),
 status text NOT NULL CHECK(status ~ '^[a-z0-9-]{1,80}$'),
 criado_em timestamptz NOT NULL,
 modificado_em timestamptz NOT NULL,
 valor numeric(15,2) CHECK(valor IS NULL OR valor>=0),
 entrega_em date,
 entrega_horario text CHECK(entrega_horario IS NULL OR length(entrega_horario) BETWEEN 1 AND 40),
 modalidade text CHECK(modalidade IS NULL OR modalidade IN ('entrega','retirada')),
 itens jsonb NOT NULL CHECK(jsonb_typeof(itens)='array' AND octet_length(itens::text)<=65536),
 atualizado_em timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(empresa_id,external_id)
);
CREATE INDEX IF NOT EXISTS woo_historico_telefone ON atendimento_operacao.woo_historico(empresa_id,telefone,criado_em DESC) WHERE telefone IS NOT NULL;
-- Até onde a leitura da loja chegou. A carga anda pela data de alteração do pedido e
-- continua de onde parou depois de uma queda ou publicação.
CREATE TABLE IF NOT EXISTS atendimento_operacao.woo_historico_carga(
 empresa_id text PRIMARY KEY CHECK(length(empresa_id) BETWEEN 1 AND 100),
 cursor_em timestamptz,
 pagina integer NOT NULL DEFAULT 1 CHECK(pagina BETWEEN 1 AND 10000),
 recusados bigint NOT NULL DEFAULT 0 CHECK(recusados>=0),
 iniciada_em timestamptz NOT NULL DEFAULT now(),
 concluida_em timestamptz,
 conferida_em timestamptz
);
REVOKE ALL ON atendimento_operacao.woo_historico,atendimento_operacao.woo_historico_carga FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.woo_historico,atendimento_operacao.woo_historico_carga TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.woo_historico,atendimento_operacao.woo_historico_carga TO donatella_operacao_backup;
COMMIT;
