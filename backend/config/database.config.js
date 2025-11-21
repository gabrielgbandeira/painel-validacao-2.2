// backend/config/database.config.js

/**
 * @file Configuração e Gerenciamento do Pool de Conexões PostgreSQL.
 * @description Este módulo configura e gerencia o pool de conexões com o banco de dados PostgreSQL,
 *              incluindo retry logic com exponential backoff, timeouts e logging estruturado.
 *              Ele garante que a aplicação tente se conectar ao DB de forma resiliente
 *              e que as conexões sejam gerenciadas eficientemente.
 */

const { Pool } = require('pg');
const winston = require('winston');
const path = require('path');

// Carrega variáveis de ambiente do arquivo .env localizado na raiz do backend
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

/**
 * @constant {object} dbLogger - Logger Winston para eventos de banco de dados.
 * @description Configura um logger específico para eventos de conexão e erros do DB,
 *              garantindo que todas as operações críticas sejam registradas.
 */
const dbLogger = winston.createLogger({
    level: process.env.LOG_LEVEL || 'info', // Nível de log configurável (ex: 'debug', 'info', 'error')
    format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.json() // Formato JSON para logs estruturados
    ),
    transports: [
        new winston.transports.Console({
            format: winston.format.combine(
                winston.format.colorize(),
                winston.format.simple()
            )
        }),
        new winston.transports.File({
            filename: path.resolve(__dirname, '../logs/database.log'),
            maxsize: 5 * 1024 * 1024, // 5MB
            maxFiles: 5,
            tailable: true
        })
    ],
    exitOnError: false, // Não sair em caso de erro no logger
});

/**
 * @constant {object} dbConfig - Configurações do banco de dados e do pool.
 * @description Define os parâmetros de conexão e comportamento do pool,
 *              obtidos das variáveis de ambiente para flexibilidade.
 */
const dbConfig = {
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_DATABASE,
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '5432', 10),

    // Configurações do Pool de Conexões
    max: parseInt(process.env.DB_POOL_MAX || '20', 10), // Número máximo de clientes no pool
    connectionTimeoutMillis: parseInt(process.env.DB_CONNECTION_TIMEOUT_MILLIS || '10000', 10), // Tempo máximo para estabelecer uma conexão (10 segundos)
    idleTimeoutMillis: parseInt(process.env.DB_IDLE_TIMEOUT_MILLIS || '30000', 10), // Tempo máximo que um cliente pode ficar ocioso antes de ser fechado (30 segundos)
    statement_timeout: parseInt(process.env.DB_STATEMENT_TIMEOUT_MILLIS || '15000', 10), // Termina qualquer statement que demore mais que este tempo (15 segundos)
};

// Validação básica das variáveis de ambiente críticas
if (!dbConfig.user || !dbConfig.host || !dbConfig.database || !dbConfig.password) {
    dbLogger.error('ERRO FATAL: Variáveis de ambiente do banco de dados (DB_USER, DB_HOST, DB_DATABASE, DB_PASSWORD) não estão configuradas. Verifique o arquivo .env.');
    process.exit(1); // Encerra a aplicação se as credenciais essenciais não estiverem presentes
}

/**
 * @constant {number} MAX_RETRIES - Número máximo de tentativas de conexão ao DB.
 * @constant {number} RETRY_DELAY_BASE_MS - Atraso base em milissegundos para o retry.
 */
const MAX_RETRIES = parseInt(process.env.DB_MAX_RETRIES || '5', 10);
const RETRY_DELAY_BASE_MS = parseInt(process.env.DB_RETRY_DELAY_BASE_MS || '1000', 10); // 1 segundo

let poolInstance; // Instância do pool de conexões

/**
 * @function connectWithRetry
 * @description Tenta conectar ao banco de dados com um mecanismo de retry e exponential backoff.
 *              Em caso de falha persistente, a aplicação é encerrada.
 * @param {number} attempt - O número da tentativa atual.
 * @returns {Promise<Pool>} Uma promessa que resolve com a instância do pool de conexões.
 */
async function connectWithRetry(attempt = 1) {
    try {
        dbLogger.info(`Tentando conectar ao PostgreSQL (tentativa ${attempt}/${MAX_RETRIES})...`);
        poolInstance = new Pool(dbConfig);

        // Testar a conexão imediatamente para verificar se as credenciais estão corretas
        await poolInstance.query('SELECT 1');
        dbLogger.info('Conexão PostgreSQL estabelecida com sucesso!');

        // Configura listeners para eventos do pool para monitoramento
        poolInstance.on('error', (err, client) => {
            dbLogger.error('Erro inesperado em cliente ocioso do pool', { error: err.message, stack: err.stack, client_pid: client?.processID });
        });
        poolInstance.on('connect', (client) => {
            dbLogger.debug('Cliente conectado ao PostgreSQL', { client_pid: client.processID });
        });
        poolInstance.on('acquire', (client) => {
            dbLogger.debug('Cliente adquirido do pool', { client_pid: client.processID });
        });
        poolInstance.on('remove', (client) => {
            dbLogger.debug('Cliente removido do pool', { client_pid: client.processID });
        });

        return poolInstance;
    } catch (error) {
        dbLogger.error(`Falha na conexão PostgreSQL na tentativa ${attempt}: ${error.message}`);
        if (attempt < MAX_RETRIES) {
            const delay = RETRY_DELAY_BASE_MS * Math.pow(2, attempt - 1); // Exponential backoff
            dbLogger.info(`Tentando reconectar em ${delay / 1000} segundos...`);
            await new Promise(resolve => setTimeout(resolve, delay));
            return connectWithRetry(attempt + 1);
        } else {
            dbLogger.error('Número máximo de tentativas de conexão PostgreSQL atingido. Encerrando o processo da aplicação.');
            process.exit(1); // Falha crítica, encerra a aplicação
        }
    }
}

/**
 * @function checkDbHealth
 * @description Realiza um health check simples no banco de dados para verificar a conectividade.
 * @returns {Promise<object>} Um objeto com o status da saúde do DB e a latência.
 */
async function checkDbHealth() {
    try {
        const start = process.hrtime.bigint(); // Início da medição de latência
        await poolInstance.query('SELECT 1'); // Query simples para verificar a conexão
        const end = process.hrtime.bigint(); // Fim da medição
        const latency = Number(end - start) / 1_000_000; // Converte nanosegundos para milissegundos
        dbLogger.debug('Health check do banco de dados bem-sucedido.', { latency_ms: latency });
        return { status: 'ok', latency_ms: latency };
    } catch (error) {
        dbLogger.error('Health check do banco de dados falhou.', { error: error.message, stack: error.stack });
        return { status: 'error', error: error.message };
    }
}

// Inicia o processo de conexão ao carregar o módulo
const dbConnectionPromise = connectWithRetry();

/**
 * @exports {function} getPool - Retorna a instância do pool de conexões.
 * @exports {function} checkDbHealth - Função para verificar a saúde do DB.
 * @exports {Promise<Pool>} dbConnectionPromise - Promessa da conexão inicial.
 */
module.exports = {
    /**
     * @function getPool
     * @description Retorna a instância do pool de conexões. Garante que o pool seja inicializado
     *              antes de ser retornado.
     * @returns {Promise<Pool>} A instância do pool de conexões PostgreSQL.
     */
    getPool: async () => {
        if (!poolInstance) {
            await dbConnectionPromise; // Espera a conexão inicial ser estabelecida
        }
        return poolInstance;
    },
    checkDbHealth,
    dbConnectionPromise // Exporta a promessa para que outros módulos possam esperar pela conexão inicial
};