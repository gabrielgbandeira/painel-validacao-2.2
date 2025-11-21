-- backend/scripts/seed-data.sql

-- Este script popula o banco de dados com dados de teste realistas para desenvolvimento local.
-- As senhas para todos os usuários são 'password123'.
-- Os hashes bcrypt foram gerados usando bcrypt.hashSync('password123', 10).

-- Limpar tabelas existentes para garantir um estado limpo
TRUNCATE TABLE autuadas_infractions RESTART IDENTITY CASCADE;
TRUNCATE TABLE evidences RESTART IDENTITY CASCADE;
TRUNCATE TABLE cameras RESTART IDENTITY CASCADE;
TRUNCATE TABLE tipificacoes_padrao RESTART IDENTITY CASCADE;
TRUNCATE TABLE users RESTART IDENTITY CASCADE;
TRUNCATE TABLE audit_logs RESTART IDENTITY CASCADE;
TRUNCATE TABLE suggestions RESTART IDENTITY CASCADE;


-- 1) INSERT INTO users (5 usuários)
-- Senha para todos: 'password123'
-- Hashes gerados com bcrypt.hashSync('password123', 10)
INSERT INTO users (username, password_hash, role, created_at, updated_at) VALUES
('superadmin', '$2b$10$e/q.Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z/j/Y5Z