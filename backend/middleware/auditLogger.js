/**
 * backend/middleware/auditLogger.js
 *
 * Middleware de Logging Estruturado e Auditoria.
 * Configura um logger Winston para registrar eventos em arquivos e console.
 * Inclui um middleware Express para capturar e registrar ações de usuário
 * no banco de dados (tabela `audit_logs`) e nos logs de arquivo.
 *
 * Dependências: winston, pg (para database), dotenv
 */

require('dotenv').config();
const winston = require('winston');
const { pool } = require('../database'); // Assumindo que database.js exporta 'pool'

// ============================================================================\
// CONFIGURAÇÃO DO LOGGER WINSTON
// ============================================================================\

const LOG_LEVEL = process.env.LOG_LEVEL || 'info'; // Nível de log padrão (debug, info, warn, error)
const LOG_FILE_COMBINED = process.env.LOG_FILE_COMBINED || './logs/combined.log';
const LOG_FILE_ERROR = process.env.LOG_FILE_ERROR || './logs/error.log';

const logger = winston.createLogger({
  level: LOG_LEVEL,
  // Formato JSON para logs estruturados, fácil de parsear por ferramentas de monitoramento
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }), // Inclui stack trace para erros
    winston.format.json()
  ),
  transports: [
    // Log para console em ambiente de desenvolvimento ou se LOG_LEVEL for debug
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple() // Formato mais legível para console
      ),
      level: LOG_LEVEL === 'debug' ? 'debug' : 'info' // Console mostra debug apenas se LOG_LEVEL for debug
    }),
    // Log para arquivo combinado (todos os níveis)
    new winston.transports.File({ filename: LOG_FILE_COMBINED, level: LOG_LEVEL }),
    // Log para arquivo de erros (apenas nível 'error')
    new winston.transports.File({ filename: LOG_FILE_ERROR, level: 'error' })
  ],
  exceptionHandlers: [
    new winston.transports.File({ filename: './logs/exceptions.log' })
  ],
  rejectionHandlers: [
    new winston.transports.File({ filename: './logs/rejections.log' })
  ]
});

// ============================================================================\
// FUNÇÕES AUXILIARES PARA AUDITORIA
// ============================================================================\

/**
 * Extrai o tipo de recurso de uma URL de requisição.
 * Ex: '/api/users/123' -> 'users'
 * @param {string} path - O caminho da URL da requisição.
 * @returns {string} - O tipo de recurso ou 'unknown'.
 */
function extractResourceType(path) {
  const match = path.match(/^\/api\/([a-z-]+)/); // Captura a primeira parte após /api/
  return match ? match[1] : 'unknown';
}

/**
 * Extrai o ID do recurso de uma URL de requisição.
 * Ex: '/api/users/123' -> 123
 * @param {string} path - O caminho da URL da requisição.
 * @returns {number|null} - O ID do recurso ou null.
 */
function extractResourceId(path) {
  const match = path.match(/^\/api\/[a-z-]+\/(\d+)/); // Captura o número após /api/recurso/
  return match ? parseInt(match[1], 10) : null;
}

// ============================================================================\
// MIDDLEWARE DE AUDITORIA
// ============================================================================\

/**
 * Middleware de Auditoria.
 * Intercepta as requisições e respostas para registrar detalhes da operação
 * na tabela `audit_logs` do banco de dados.
 *
 * @param {object} req - Objeto da requisição.
 * @param {object} res - Objeto da resposta.
 * @param {function} next - Próximo middleware.
 */
async function auditLog(req, res, next) {
  // Armazena a função original res.json para chamá-la depois
  const originalJson = res.json;
  const originalEnd = res.end; // Também intercepta res.end para casos sem res.json

  // Variáveis para capturar a resposta
  let responseBody = null;
  let responseStatus = null;

  // Sobrescreve res.json para capturar o corpo da resposta
  res.json = function(data) {
    responseBody = data;
    responseStatus = res.statusCode;
    return originalJson.call(this, data);
  };

  // Sobrescreve res.end para capturar o status mesmo se json não for chamado
  res.end = function(...args) {
    if (responseStatus === null) { // Se res.json não foi chamado
      responseStatus = res.statusCode;
    }
    originalEnd.apply(this, args);
  };

  // Quando a requisição termina, registra o log de auditoria
  res.on('finish', async () => {
    const userId = req.user?.id || null;
    const username = req.user?.username || 'anonymous';
    const action = `${req.method} ${req.path}`;
    const resourceType = extractResourceType(req.path);
    const resourceId = extractResourceId(req.path);
    const ipAddress = req.ip;
    const userAgent = req.get('user-agent');
    const requestBody = req.body ? JSON.stringify(req.body) : null; // Captura o corpo da requisição
    const responseData = responseBody ? JSON.stringify(responseBody) : null; // Captura o corpo da resposta
    const statusCode = responseStatus || res.statusCode; // Usa o status capturado ou o final
    const isSuccess = statusCode >= 200 && statusCode < 300;
    const status = isSuccess ? 'SUCCESS' : 'FAILED';
    const errorMessage = !isSuccess && responseBody?.error ? responseBody.error : null;

    try {
      await pool.query(
        `INSERT INTO audit_logs (
          user_id, username, action, resource_type, resource_id,
          request_body, response_data, status_code, status, error_message,
          ip_address, user_agent
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [
          userId, username, action, resourceType, resourceId,
          requestBody, responseData, statusCode, status, errorMessage,
          ipAddress, userAgent
        ]
      );
      logger.debug(`Log de auditoria registrado para ${action} por ${username}.`, {
        userId, username, action, resourceType, resourceId, statusCode, status, ipAddress
      });
    } catch (dbError) {
      logger.error('Erro ao inserir log de auditoria no banco de dados:', {
        dbError: dbError.message,
        auditData: { userId, username, action, resourceType, resourceId, statusCode, status, ipAddress }
      });
    }
  });

  next();
}

module.exports = {
  logger, // Exporta o logger Winston para ser usado em outros módulos
  auditLog // Exporta o middleware de auditoria
};