/**
 * backend/middleware/errorHandler.js
 *
 * Middleware de Tratamento Centralizado de Erros.
 * Captura todos os erros que ocorrem na aplicação (passados via `next(err)`)
 * e os processa de forma consistente, registrando-os e enviando uma resposta
 * de erro padronizada ao cliente.
 *
 * Dependências: winston (para logger)
 */

const { logger } = require('./auditLogger'); // Usar o logger centralizado

/**
 * Middleware de tratamento de erros global.
 * Esta função deve ser o último middleware a ser registrado no Express.
 *
 * @param {Error} err - O objeto de erro capturado.
 * @param {object} req - Objeto da requisição.
 * @param {object} res - Objeto da resposta.
 * @param {function} next - Próximo middleware (não será chamado neste caso, pois é o último).
 */
function errorHandler(err, req, res, next) {
  // Loga o erro completo para fins de depuração e auditoria
  logger.error(`Erro capturado: ${err.message}`, {
    path: req.path,
    method: req.method,
    userId: req.user?.id,
    username: req.user?.username,
    ip: req.ip,
    stack: err.stack, // Inclui o stack trace para depuração
    errorName: err.name,
    errorCode: err.code // Para erros de banco de dados, por exemplo
  });

  // Determina o status HTTP do erro
  let statusCode = 500; // Padrão: Internal Server Error
  let errorMessage = 'Ocorreu um erro interno no servidor.';
  let errorDetails = null;

  // Trata erros específicos
  if (err.name === 'ValidationError' || err.isJoi) { // Erros de validação Joi
    statusCode = 400; // Bad Request
    errorMessage = 'Falha na validação dos dados fornecidos.';
    errorDetails = err.details ? err.details.map(d => ({
      field: d.path.join('.'),
      message: d.message.replace(/\"/g, '')
    })) : [{ message: err.message }];
  } else if (err.name === 'UnauthorizedError' || err.status === 401) { // Erros de autenticação JWT
    statusCode = 401; // Unauthorized
    errorMessage = err.message || 'Não autorizado. Token inválido ou ausente.';
  } else if (err.name === 'ForbiddenError' || err.status === 403) { // Erros de RBAC
    statusCode = 403; // Forbidden
    errorMessage = err.message || 'Acesso proibido. Você não tem permissão para realizar esta ação.';
  } else if (err.code === '23505') { // Erro de violação de unique constraint do PostgreSQL
    statusCode = 409; // Conflict
    errorMessage = 'Conflito de dados. Um registro com este valor já existe.';
    errorDetails = { message: err.detail };
  } else if (err.code === '23503') { // Erro de violação de foreign key do PostgreSQL
    statusCode = 400; // Bad Request
    errorMessage = 'Violação de chave estrangeira. O recurso referenciado não existe ou não pode ser excluído.';
    errorDetails = { message: err.detail };
  } else if (err.statusCode) { // Erros com statusCode definido (ex: de bibliotecas HTTP)
    statusCode = err.statusCode;
    errorMessage = err.message;
  }

  // Envia a resposta de erro padronizada ao cliente
  res.status(statusCode).json({
    error: err.name || 'ServerError',
    message: errorMessage,
    details: errorDetails,
    timestamp: new Date().toISOString(),
    path: req.path,
    method: req.method
    // Em produção, evite enviar detalhes de erro muito técnicos para o cliente
    // if (process.env.NODE_ENV === 'development') {
    //   response.stack = err.stack;
    // }
  });
}

module.exports = {
  errorHandler
};