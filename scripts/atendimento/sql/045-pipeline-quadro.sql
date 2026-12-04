-- Manual e aditiva. Quadro do Pipeline: colunas fixas (Novo lead, Orçamento, Pago,
-- Impresso, Entregue e Perdido), dados do pedido no negócio e o histórico de cada
-- mudança de coluna. As etapas antigas e os negócios migrados ficam como estão: o
-- quadro só mostra negócios de etapas com chave. Não envia mensagens nem liga IA.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_PIPELINE_QUADRO_BANCO_RECUSADO'; END IF;
END $$;
-- A chave liga a coluna ao status do pedido no site. Etapa sem chave não aparece no quadro.
ALTER TABLE atendimento_operacao.etapa ADD COLUMN chave text UNIQUE CHECK(chave IS NULL OR chave IN ('novo_lead','orcamento','pago','impresso','entregue','perdido'));
INSERT INTO atendimento_operacao.etapa(id,titulo,posicao,ativa,chave) VALUES
 ('7b2d0001-6c3e-4d20-9b00-000000000001','Novo lead',1001,true,'novo_lead'),
 ('7b2d0002-6c3e-4d20-9b00-000000000002','Orçamento',1002,true,'orcamento'),
 ('7b2d0003-6c3e-4d20-9b00-000000000003','Pago',1003,true,'pago'),
 ('7b2d0004-6c3e-4d20-9b00-000000000004','Impresso',1004,true,'impresso'),
 ('7b2d0005-6c3e-4d20-9b00-000000000005','Entregue',1005,true,'entregue'),
 ('7b2d0006-6c3e-4d20-9b00-000000000006','Perdido',1006,true,'perdido');
-- Dados do card. O pedido do site preenche valor, datas, origem e cliente.
ALTER TABLE atendimento_operacao.negocio ADD COLUMN pedido_externo_id text CHECK(pedido_externo_id IS NULL OR pedido_externo_id ~ '^[0-9]{1,20}$');
ALTER TABLE atendimento_operacao.negocio ADD COLUMN status_pedido text CHECK(status_pedido IS NULL OR status_pedido ~ '^[a-z0-9-]{1,80}$');
ALTER TABLE atendimento_operacao.negocio ADD COLUMN origem text CHECK(origem IS NULL OR length(origem) BETWEEN 1 AND 60);
ALTER TABLE atendimento_operacao.negocio ADD COLUMN cliente jsonb CHECK(cliente IS NULL OR jsonb_typeof(cliente)='object' AND octet_length(cliente::text)<=4096);
ALTER TABLE atendimento_operacao.negocio ADD COLUMN orcamento_em timestamptz;
ALTER TABLE atendimento_operacao.negocio ADD COLUMN entrega_em date;
ALTER TABLE atendimento_operacao.negocio ADD COLUMN etapa_desde timestamptz NOT NULL DEFAULT now();
CREATE UNIQUE INDEX operacao_negocio_pedido ON atendimento_operacao.negocio(pedido_externo_id) WHERE pedido_externo_id IS NOT NULL;
CREATE INDEX operacao_negocio_contato ON atendimento_operacao.negocio(contato_id,criada_em) WHERE contato_id IS NOT NULL;
-- Cada mudança de coluna: quem moveu (site, equipe ou Donatella) e o status do pedido.
-- Serve aos números do quadro (conversão e tempo entre etapas).
CREATE TABLE atendimento_operacao.negocio_movimento (
 id uuid PRIMARY KEY,
 negocio_id uuid NOT NULL REFERENCES atendimento_operacao.negocio(id),
 etapa_anterior_id uuid REFERENCES atendimento_operacao.etapa(id),
 etapa_id uuid NOT NULL REFERENCES atendimento_operacao.etapa(id),
 origem text NOT NULL CHECK(origem IN ('site','equipe','donatella')),
 autor_id text NOT NULL CHECK(length(autor_id) BETWEEN 1 AND 200),
 pedido_externo_id text CHECK(pedido_externo_id IS NULL OR pedido_externo_id ~ '^[0-9]{1,20}$'),
 status_pedido text CHECK(status_pedido IS NULL OR status_pedido ~ '^[a-z0-9-]{1,80}$'),
 criado_em timestamptz NOT NULL DEFAULT now(),
 CHECK(etapa_anterior_id IS DISTINCT FROM etapa_id)
);
CREATE INDEX operacao_negocio_movimento_negocio ON atendimento_operacao.negocio_movimento(negocio_id,criado_em);
CREATE INDEX operacao_negocio_movimento_data ON atendimento_operacao.negocio_movimento(criado_em);
REVOKE ALL ON atendimento_operacao.negocio_movimento FROM PUBLIC;
GRANT SELECT,INSERT ON atendimento_operacao.negocio_movimento TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.negocio_movimento TO donatella_operacao_backup;
COMMIT;
