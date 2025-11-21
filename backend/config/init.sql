-- ============================================================
-- ARQUIVO: init.sql
-- DESCRIÇÃO: Schema completo do banco de dados PostgreSQL para o Painel Validação 2.2,
--            incluindo tabelas, índices e dados iniciais para configuração.
-- ============================================================

-- Desabilitar mensagens de NOTICE para uma saída mais limpa
SET client_min_messages TO WARNING;

-- ============================================================
-- TABELA: users (Usuários do Sistema)
-- DESCRIÇÃO: Armazena informações dos usuários que acessam o sistema,
--            incluindo credenciais e perfil de acesso (role).
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('superadmin', 'admin', 'autuador', 'processamento')),
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TABELA: cameras (Câmeras de Monitoramento)
-- DESCRIÇÃO: Registra as câmeras de monitoramento, seus endereços
--            e o último status de atividade.
-- ============================================================
CREATE TABLE IF NOT EXISTS cameras (
    id SERIAL PRIMARY KEY,
    camera_id TEXT UNIQUE NOT NULL,
    address TEXT,
    status TEXT DEFAULT 'Ativo',
    last_seen TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TABELA: tipificacoes_padrao (Tipos de Infrações)
-- DESCRIÇÃO: Contém a lista de tipificações de infrações padrão,
--            com código, descrição, gravidade e pontos.
-- ============================================================
CREATE TABLE IF NOT EXISTS tipificacoes_padrao (
    id SERIAL PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    description TEXT NOT NULL,
    gravidade TEXT,
    points INTEGER,
    created_at TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TABELA: evidences (Evidências/Imagens Capturadas)
-- DESCRIÇÃO: Armazena metadados das imagens capturadas pelas câmeras,
--            incluindo status de processamento e placa identificada.
-- ============================================================
CREATE TABLE IF NOT EXISTS evidences (
    id SERIAL PRIMARY KEY,
    image_filename TEXT UNIQUE NOT NULL,
    capture_timestamp TIMESTAMP NOT NULL,
    license_plate TEXT,
    status TEXT NOT NULL CHECK (status IN ('Pendente', 'Validada', 'Rejeitada', 'Autuada', 'Descartada')),
    camera_id TEXT REFERENCES cameras(camera_id),
    processed_by TEXT, -- Nome do usuário que processou (para auditoria)
    validated_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TABELA: autuadas_infractions (Infrações Autuadas)
-- DESCRIÇÃO: Registra as infrações que foram autuadas, vinculando-as
--            à evidência, usuário autuador e detalhes da infração.
-- ============================================================
CREATE TABLE IF NOT EXISTS autuadas_infractions (
    id SERIAL PRIMARY KEY,
    evidence_id INTEGER NOT NULL REFERENCES evidences(id) ON DELETE CASCADE,
    autuado_por_user_id INTEGER NOT NULL REFERENCES users(id),
    license_plate TEXT NOT NULL,
    infraction_type TEXT NOT NULL, -- Código da tipificação
    is_edited BOOLEAN DEFAULT FALSE, -- Indica se a placa foi editada manualmente
    autuador_username TEXT, -- Nome do usuário que autuou (para auditoria)
    autuador_role TEXT,     -- Perfil do usuário que autuou (para auditoria)
    autuado_em TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TABELA: audit_logs (Logs de Auditoria)
-- DESCRIÇÃO: Registra todas as ações significativas realizadas no sistema
--            para fins de auditoria e segurança.
-- ============================================================
CREATE TABLE IF NOT EXISTS audit_logs (
    id SERIAL PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id INTEGER,
    old_value JSONB,
    new_value JSONB,
    status TEXT, -- SUCCESS, FAILED
    error_message TEXT,
    ip_address INET,
    user_agent TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TABELA: suggestions (Sugestões de Melhoria)
-- DESCRIÇÃO: Armazena sugestões de melhoria enviadas pelos usuários,
--            com status de acompanhamento.
-- ============================================================
CREATE TABLE IF NOT EXISTS suggestions (
    id SERIAL PRIMARY KEY,
    suggested_by_user_id INTEGER NOT NULL REFERENCES users(id),
    suggestion_text TEXT NOT NULL,
    status TEXT DEFAULT 'Aguardando' CHECK (status IN ('Aguardando', 'Produção', 'Concluídas', 'Descartada')),
    accepted_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- ============================================================
-- TABELA: audit_autuations (Logs de Autuação)
-- DESCRIÇÃO: Tabela específica para logs detalhados de processos de autuação,
--            útil para depuração e auditoria de fluxos de trabalho.
-- ============================================================
CREATE TABLE IF NOT EXISTS audit_autuations (
    id SERIAL PRIMARY KEY,
    filename TEXT,
    processed_at TIMESTAMP DEFAULT NOW(),
    status TEXT, -- e.g., 'SUCCESS', 'FAILED', 'PENDING'
    details TEXT,
    raw_data JSONB,
    processed_by_user TEXT
);

-- ============================================================
-- ÍNDICES DE PERFORMANCE
-- DESCRIÇÃO: Cria índices para otimizar consultas frequentes
--            e melhorar o desempenho do banco de dados.
-- ============================================================
CREATE INDEX IF NOT EXISTS idx_evidences_status ON evidences(status);
CREATE INDEX IF NOT EXISTS idx_evidences_timestamp ON evidences(capture_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_autuadas_data ON autuadas_infractions(autuado_em DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_user ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_suggestions_status ON suggestions(status);
CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_cameras_camera_id ON cameras(camera_id);
CREATE INDEX IF NOT EXISTS idx_tipificacoes_code ON tipificacoes_padrao(code);


-- ============================================================
-- DADOS INICIAIS: Usuários de Teste
-- DESCRIÇÃO: Insere usuários padrão com diferentes perfis para
--            facilitar o desenvolvimento e testes iniciais.
--            As senhas são 'password123' (hash bcrypt).
-- ============================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM users WHERE username = 'superadmin') THEN
        INSERT INTO users (username, password_hash, role) VALUES
        ('superadmin', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcg7b3XeKeUxWdeS86E36P4/eWK', 'superadmin');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE username = 'admin') THEN
        INSERT INTO users (username, password_hash, role) VALUES
        ('admin', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcg7b3XeKeUxWdeS86E36P4/eWK', 'admin');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE username = 'operador_proc') THEN
        INSERT INTO users (username, password_hash, role) VALUES
        ('operador_proc', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcg7b3XeKeUxWdeS86E36P4/eWK', 'processamento');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE username = 'operador_aut') THEN
        INSERT INTO users (username, password_hash, role) VALUES
        ('operador_aut', '$2b$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcg7b3XeKeUxWdeS86E36P4/eWK', 'autuador');
    END IF;
END $$;


-- ============================================================
-- DADOS INICIAIS: Câmeras
-- DESCRIÇÃO: Insere algumas câmeras de exemplo para simular
--            o ambiente de monitoramento.
-- ============================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM cameras WHERE camera_id = 'CAM001') THEN
        INSERT INTO cameras (camera_id, address, status) VALUES
        ('CAM001', 'Avenida Paulista, São Paulo - SP', 'Ativo');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cameras WHERE camera_id = 'CAM002') THEN
        INSERT INTO cameras (camera_id, address, status) VALUES
        ('CAM002', 'Rua Augusta, São Paulo - SP', 'Ativo');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cameras WHERE camera_id = 'CAM003') THEN
        INSERT INTO cameras (camera_id, address, status) VALUES
        ('CAM003', 'Avenida Tiradentes, São Paulo - SP', 'Ativo');
    END IF;
END $$;


-- ============================================================
-- DADOS INICIAIS: Tipificações Padrão
-- DESCRIÇÃO: Popula a tabela de tipificações com infrações comuns.
-- ============================================================
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM tipificacoes_padrao WHERE code = '574-63') THEN
        INSERT INTO tipificacoes_padrao (code, description, gravidade, points) VALUES
        ('574-63', 'Transitar em local proibido', 'Média', 3);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM tipificacoes_padrao WHERE code = '574-64') THEN
        INSERT INTO tipificacoes_padrao (code, description, gravidade, points) VALUES
        ('574-64', 'Estacionar em local proibido', 'Baixa', 2);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM tipificacoes_padrao WHERE code = '574-65') THEN
        INSERT INTO tipificacoes_padrao (code, description, gravidade, points) VALUES
        ('574-65', 'Excesso de velocidade', 'Alta', 5);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM tipificacoes_padrao WHERE code = '574-66') THEN
        INSERT INTO tipificacoes_padrao (code, description, gravidade, points) VALUES
        ('574-66', 'Avançar sinal vermelho', 'Alta', 5);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM tipificacoes_padrao WHERE code = '574-67') THEN
        INSERT INTO tipificacoes_padrao (code, description, gravidade, points) VALUES
        ('574-67', 'Não respeitar faixa de pedestres', 'Média', 3);
    END IF;
END $$;

-- Reabilitar mensagens de NOTICE
SET client_min_messages TO NOTICE;

-- Fim do arquivo init.sql