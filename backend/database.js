/**
 * backend/database.js
 * 
 * Configuração do Pool de Conexão PostgreSQL.
 * Inclui lógica de retry para conexão inicial e uma função para testar a conectividade.
 * 
 * Dependências: pg, dotenv
 */

require('dotenv').config();
const { Pool } = require('pg');
const { logger } = require('./middleware/auditLogger'); // Usar o logger centralizado

const dbConfig = {
  user: process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_DATABASE,
  password: process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
  max: 20, // Número máximo de clientes no pool
  idleTimeoutMillis: 30000, // Tempo que um cliente pode ficar ocioso antes de ser removido
  connectionTimeoutMillis: 2000, // Tempo máximo para o cliente se conectar ao servidor
};

const pool = new Pool(dbConfig);

/**
 * Tenta conectar ao banco de dados com retries.
 * Essencial para garantir que a aplicação não falhe ao iniciar se o DB não estiver pronto.
 * @param {number} retries - Número de tentativas restantes.
 */
const connectWithRetry = async (retries = 5) => {
  while (retries) {
    try {
      await pool.query('SELECT 1');
      logger.info('✅ Conexão PostgreSQL estabelecida com sucesso!');
      return;
    } catch (err) {
      logger.error(`❌ Falha ao conectar ao PostgreSQL. Tentativas restantes: ${retries - 1}`);
      logger.error(`Erro: ${err.message}`);
      retries--;
      await new Promise(res => setTimeout(res, 5000)); // Espera 5 segundos antes de tentar novamente
    }
  }
  logger.error('❌ Todas as tentativas de conexão ao PostgreSQL falharam. Encerrando aplicação.');
  process.exit(1); // Encerra a aplicação se não conseguir conectar
};

/**
 * Função para testar a conectividade do banco de dados.
 * Usada para health checks.
 * @returns {Promise<boolean>} True se a conexão for bem-sucedida, false caso contrário.
 */
const testConnection = async () => {
  try {
    await pool.query('SELECT 1');
    return true;
  } catch (error) {
    logger.error('Erro no teste de conexão com o banco de dados:', error.message);
    return false;
  }
};

// Iniciar a conexão com retry ao carregar o módulo
connectWithRetry();

// Monitorar erros do pool
pool.on('error', (err, client) => {
  logger.error('Erro inesperado no cliente ocioso do pool:', err.message, err.stack);
});

module.exports = {
  pool,
  testConnection
};