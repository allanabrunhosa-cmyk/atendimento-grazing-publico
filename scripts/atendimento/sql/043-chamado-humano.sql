-- Manual e aditiva. Chamados da Donatella para a equipe humana e os avisos de plantão de cada chamado.
-- Não altera tabelas existentes nem liga IA, envios ou automações: os avisos só saem com a
-- configuração "chamados_humano" salva no painel e a Donatella ligada.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_CHAMADO_HUMANO_BANCO_RECUSADO'; END IF;
END $$;
CREATE TABLE atendimento_operacao.chamado_humano (
 id uuid PRIMARY KEY,
 empresa_id text NOT NULL CHECK(length(empresa_id) BETWEEN 1 AND 128),
 conversa_id uuid NOT NULL REFERENCES atendimento_operacao.conversa(id),
 caso_id uuid NOT NULL,
 tarefa_id uuid NOT NULL REFERENCES atendimento_operacao.agente_tarefa(id),
 equipe text NOT NULL CHECK(equipe IN ('comercial','suporte')),
 motivo text NOT NULL CHECK(motivo ~ '^[A-Z_]{1,100}$'),
 resumo text NOT NULL CHECK(length(resumo) BETWEEN 1 AND 300),
 estado text NOT NULL DEFAULT 'aberto' CHECK(estado IN ('aberto','assumido','encerrado','expirado')),
 aberto_em timestamptz NOT NULL DEFAULT now(),
 resolvido_em timestamptz,
 atualizado_em timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(empresa_id,caso_id) REFERENCES atendimento_apoio.casos(empresa_id,id),
 CHECK((estado='aberto')=(resolvido_em IS NULL))
);
-- Um chamado aberto por conversa; um chamado por caso de apoio.
CREATE UNIQUE INDEX operacao_chamado_aberto_unico ON atendimento_operacao.chamado_humano(empresa_id,conversa_id) WHERE estado='aberto';
CREATE UNIQUE INDEX operacao_chamado_caso_unico ON atendimento_operacao.chamado_humano(empresa_id,caso_id);
CREATE INDEX operacao_chamado_abertos ON atendimento_operacao.chamado_humano(empresa_id,aberto_em) WHERE estado='aberto';
CREATE TABLE atendimento_operacao.chamado_aviso (
 id uuid PRIMARY KEY,
 chamado_id uuid NOT NULL REFERENCES atendimento_operacao.chamado_humano(id),
 etapa text NOT NULL CHECK(etapa IN ('aviso','reaviso','escalada')),
 destino text NOT NULL CHECK(destino IN ('comercial','suporte','gestor')),
 estado text NOT NULL CHECK(estado IN ('enfileirado','sem_destino')),
 intencao_id uuid UNIQUE REFERENCES atendimento_operacao.intencao(id),
 config_hash text CHECK(config_hash ~ '^[a-f0-9]{64}$'),
 modelo_hash text CHECK(modelo_hash ~ '^[a-f0-9]{64}$'),
 variaveis jsonb CHECK(variaveis IS NULL OR jsonb_typeof(variaveis)='array'),
 criado_em timestamptz NOT NULL DEFAULT now(),
 UNIQUE(chamado_id,etapa),
 CHECK((estado='enfileirado')=(intencao_id IS NOT NULL AND config_hash IS NOT NULL AND modelo_hash IS NOT NULL AND variaveis IS NOT NULL))
);
REVOKE ALL ON atendimento_operacao.chamado_humano,atendimento_operacao.chamado_aviso FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.chamado_humano,atendimento_operacao.chamado_aviso TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.chamado_humano,atendimento_operacao.chamado_aviso TO donatella_operacao_backup;
COMMIT;
