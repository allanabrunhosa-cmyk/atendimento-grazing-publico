-- Manual e aditiva. Dúvidas da Donatella para o consultor (o celular cadastrado no painel)
-- antes da equipe, e as mensagens dela para esse celular. Não altera tabelas existentes nem
-- liga IA, envios ou automações: as perguntas só saem com a configuração "duvidas_consultor"
-- salva no painel e a Donatella ligada.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '15s';
DO $$ BEGIN
 IF current_database() NOT IN ('donatella_operacao','donatella_ensaio_operacao') THEN RAISE EXCEPTION 'OPERACAO_DUVIDA_CONSULTOR_BANCO_RECUSADO'; END IF;
END $$;
-- Uma dúvida por caso de apoio. A resposta do consultor vale como fonte só da conversa dela.
CREATE TABLE atendimento_operacao.duvida_consultor (
 id uuid PRIMARY KEY,
 empresa_id text NOT NULL CHECK(length(empresa_id) BETWEEN 1 AND 128),
 caso_id uuid NOT NULL,
 conversa_id uuid NOT NULL REFERENCES atendimento_operacao.conversa(id),
 tarefa_id uuid NOT NULL REFERENCES atendimento_operacao.agente_tarefa(id),
 motivo text NOT NULL CHECK(motivo ~ '^[A-Z_]{1,100}$'),
 estado text NOT NULL DEFAULT 'aguardando_envio' CHECK(estado IN ('aguardando_envio','enviada','respondida','retomada','concluida','equipe','assumo','encerrada')),
 resposta_mensagem_id uuid UNIQUE REFERENCES atendimento_operacao.mensagem(id),
 resposta_texto text CHECK(resposta_texto IS NULL OR length(resposta_texto) BETWEEN 1 AND 4000),
 respondida_em timestamptz,
 proposta jsonb CHECK(proposta IS NULL OR jsonb_typeof(proposta)='object'),
 chamado_em timestamptz,
 criada_em timestamptz NOT NULL DEFAULT now(),
 atualizada_em timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(empresa_id,caso_id) REFERENCES atendimento_apoio.casos(empresa_id,id),
 UNIQUE(empresa_id,caso_id),
 CHECK((resposta_mensagem_id IS NULL)=(resposta_texto IS NULL) AND (resposta_texto IS NULL)=(respondida_em IS NULL))
);
CREATE INDEX operacao_duvida_consultor_abertas ON atendimento_operacao.duvida_consultor(empresa_id,criada_em) WHERE estado IN ('aguardando_envio','enviada','respondida','retomada','equipe');
CREATE INDEX operacao_duvida_consultor_conversa ON atendimento_operacao.duvida_consultor(conversa_id,criada_em);
-- Mensagens da Donatella para o celular do consultor: a pergunta (template), a proposta
-- de conhecimento e os avisos curtos. A citação da resposta casa com mensagem_id.
CREATE TABLE atendimento_operacao.duvida_consultor_mensagem (
 id uuid PRIMARY KEY,
 empresa_id text NOT NULL CHECK(length(empresa_id) BETWEEN 1 AND 128),
 duvida_id uuid REFERENCES atendimento_operacao.duvida_consultor(id),
 tipo text NOT NULL CHECK(tipo IN ('pergunta','proposta','aviso')),
 texto text CHECK(texto IS NULL OR length(texto) BETWEEN 1 AND 4096),
 estado text NOT NULL CHECK(estado IN ('pendente','enfileirada','descartada')),
 origem_mensagem_id uuid REFERENCES atendimento_operacao.mensagem(id),
 intencao_id uuid UNIQUE REFERENCES atendimento_operacao.intencao(id),
 mensagem_id uuid UNIQUE REFERENCES atendimento_operacao.mensagem(id),
 config_hash text CHECK(config_hash ~ '^[a-f0-9]{64}$'),
 modelo_hash text CHECK(modelo_hash ~ '^[a-f0-9]{64}$'),
 variaveis jsonb CHECK(variaveis IS NULL OR jsonb_typeof(variaveis)='array'),
 criada_em timestamptz NOT NULL DEFAULT now(),
 CHECK((estado='enfileirada')=(intencao_id IS NOT NULL AND mensagem_id IS NOT NULL AND config_hash IS NOT NULL)),
 CHECK(tipo='pergunta' OR texto IS NOT NULL),
 CHECK(tipo<>'pergunta' OR estado<>'enfileirada' OR modelo_hash IS NOT NULL AND variaveis IS NOT NULL)
);
CREATE UNIQUE INDEX operacao_duvida_consultor_pergunta ON atendimento_operacao.duvida_consultor_mensagem(duvida_id) WHERE tipo='pergunta';
CREATE UNIQUE INDEX operacao_duvida_consultor_proposta ON atendimento_operacao.duvida_consultor_mensagem(duvida_id) WHERE tipo='proposta';
CREATE INDEX operacao_duvida_consultor_pendentes ON atendimento_operacao.duvida_consultor_mensagem(empresa_id,criada_em) WHERE estado='pendente';
REVOKE ALL ON atendimento_operacao.duvida_consultor,atendimento_operacao.duvida_consultor_mensagem FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON atendimento_operacao.duvida_consultor,atendimento_operacao.duvida_consultor_mensagem TO donatella_operacao_app;
GRANT SELECT ON atendimento_operacao.duvida_consultor,atendimento_operacao.duvida_consultor_mensagem TO donatella_operacao_backup;
COMMIT;
