// backend/database.js
const { Pool } = require('pg');
const bcrypt = require('bcrypt');
const path = require("path");

// Carrega o .env a partir da pasta 'backend'
require('dotenv').config({ path: path.join(__dirname, '.env') });

const DEFAULT_ADMIN_PASSWORD = process.env.DEFAULT_ADMIN_PASSWORD || "admin123";

// Configuração do Pool de Conexão do PostgreSQL
const pool = new Pool({
    user: process.env.DB_USER || 'sunpower_admin',
    host: process.env.DB_HOST || 'localhost',
    database: process.env.DB_DATABASE || 'painel_validacao_db', 
    password: process.env.DB_PASSWORD || '[SENHA_DO_SEU_POSTGRES]',
    port: process.env.DB_PORT || 5432,
});

pool.on('connect', () => {
    console.log('Conectado ao banco de dados PostgreSQL.');
});

// Função auxiliar para adicionar colunas de forma segura (ignora se a coluna já existe)
const addColumnIfNotExists = async (client, tableName, columnName, columnDefinition) => {
    const checkSql = `
        SELECT column_name FROM information_schema.columns 
        WHERE table_name = $1 AND column_name = $2
    `;
    const checkResult = await client.query(checkSql, [tableName, columnName]);

    if (checkResult.rows.length === 0) {
        await client.query(`ALTER TABLE "${tableName}" ADD COLUMN "${columnName}" ${columnDefinition}`);
        console.log(` -> Coluna "${tableName}"."${columnName}" adicionada.`);
    }
};

// Função para criar as tabelas
const createTables = async () => {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        // 1. Tabela de Usuários (users)
        await client.query(`
            CREATE TABLE IF NOT EXISTS users (
                id SERIAL PRIMARY KEY,
                username TEXT NOT NULL UNIQUE,
                password_hash TEXT NOT NULL,
                role TEXT NOT NULL
            )
        `);
        console.log('Tabela "users" verificada/criada.');
        
        // 2. Tabela de Evidências (evidences)
        // Mantemos a estrutura base aqui e adicionamos as colunas V2.0 abaixo
        await client.query(`
            CREATE TABLE IF NOT EXISTS evidences (
                id SERIAL PRIMARY KEY,
                image_filename TEXT NOT NULL UNIQUE,
                original_filepath TEXT,
                capture_timestamp TIMESTAMP WITH TIME ZONE,
                license_plate TEXT,
                status TEXT NOT NULL DEFAULT 'Pendente',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                camera_id TEXT 
            )
        `);
        console.log('Tabela "evidences" verificada/criada.');

        // 2b. Adicionar colunas V2.0 à 'evidences' de forma segura
        await addColumnIfNotExists(client, 'evidences', 'processed_by', 'TEXT');
        await addColumnIfNotExists(client, 'evidences', 'validated_at', 'TIMESTAMP WITH TIME ZONE');
        await addColumnIfNotExists(client, 'evidences', 'is_edited', 'BOOLEAN DEFAULT FALSE');
        
        // 3. Tabela de Tipificações Padrão (tipificacoes_padrao) - V2.0
        await client.query(`
            CREATE TABLE IF NOT EXISTS tipificacoes_padrao (
                id SERIAL PRIMARY KEY,
                code TEXT NOT NULL UNIQUE,
                description TEXT NOT NULL,
                gravidade TEXT NOT NULL,
                points INTEGER
            )
        `);
        console.log('Tabela "tipificacoes_padrao" verificada/criada.');
        
        // 4. Tabela de Câmeras (cameras) - V2.0
        await client.query(`
            CREATE TABLE IF NOT EXISTS cameras (
                id SERIAL PRIMARY KEY,
                camera_id TEXT NOT NULL UNIQUE,
                address TEXT,
                status TEXT NOT NULL DEFAULT 'Endereço Pendente', 
                last_seen TIMESTAMP WITH TIME ZONE DEFAULT NOW()
            )
        `);
        console.log('Tabela "cameras" verificada/criada.');
        
        // 5. Tabela de Sugestões de Melhoria (suggestions) - V2.0
        await client.query(`
            CREATE TABLE IF NOT EXISTS suggestions (
                id SERIAL PRIMARY KEY,
                suggested_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
                suggestion_text TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'Aguardando', 
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                accepted_at TIMESTAMP
            )
        `);
        console.log('Tabela "suggestions" verificada/criada.');

        // 6. Tabela de Infrações Autuadas (autuadas_infractions)
        // Mantemos a estrutura V1.7 base para compatibilidade e adicionamos colunas V2.0 abaixo
        await client.query(`
            CREATE TABLE IF NOT EXISTS autuadas_infractions (
                id SERIAL PRIMARY KEY,
                evidence_id INTEGER NOT NULL REFERENCES evidences(id) ON DELETE CASCADE,
                autuado_por_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                license_plate TEXT NOT NULL,
                infraction_type TEXT NOT NULL,
                autuado_em TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                is_edited BOOLEAN DEFAULT FALSE,
                UNIQUE (evidence_id, infraction_type)
            )
        `);
        console.log('Tabela "autuadas_infractions" verificada/criada.');
        
        // 6b. Adicionar colunas V2.0 à 'autuadas_infractions' de forma segura
        await addColumnIfNotExists(client, 'autuadas_infractions', 'autuador_username', 'TEXT');
        await addColumnIfNotExists(client, 'autuadas_infractions', 'autuador_role', 'TEXT');
        
        // 7. Tabela de Logs de Auditoria de Autuações (audit_autuations) - V2.0
        await client.query(`
            CREATE TABLE IF NOT EXISTS audit_autuations (
                id SERIAL PRIMARY KEY,
                filename TEXT NOT NULL,
                processed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
                status TEXT NOT NULL,        
                details JSONB,               
                raw_data TEXT,               
                processed_by_user TEXT       
            )
        `);
        console.log('Tabela "audit_autuations" verificada/criada.');
        
        // --- Criação do Admin ---
        const adminUser = 'admin';
        const adminPass = DEFAULT_ADMIN_PASSWORD;
        
        const hash = await bcrypt.hash(adminPass, 10);

        const insertAdminQuery = `
            INSERT INTO users (username, password_hash, role)
            VALUES ($1, $2, $3)
            ON CONFLICT (username) DO NOTHING
        `;
        
        const result = await client.query(insertAdminQuery, [adminUser, hash, 'admin']);
        
        if (result.rowCount > 0) {
            console.log(`[SUCESSO] Utilizador 'admin' foi criado com a senha padrão.`);
        } else {
            console.log("Utilizador 'admin' já existente. Nenhuma ação necessária.");
        }
        
        await client.query('COMMIT');

    } catch (err) {
        await client.query('ROLLBACK');
        console.error("ERRO FATAL DURANTE CRIAÇÃO DE TABELAS:", err.message);
        throw err;
    } finally {
        client.release();
    }
};

// Inicializa o banco e as tabelas
const dbReady = createTables().catch(err => { 
    console.error("Falha fatal ao conectar ou criar tabelas:", err);
    // Não encerramos o processo aqui para permitir que o PM2 tente novamente
});

// Exporta o pool e a promise de prontidão
pool.ready = dbReady;
module.exports = pool;