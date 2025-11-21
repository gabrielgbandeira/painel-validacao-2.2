/**
 * backend/middleware/auth.js
 *
 * Middleware de Autenticação JWT.
 * Responsável por gerar tokens, verificar credenciais de login e autenticar
 * requisições subsequentes usando JSON Web Tokens.
 *
 * Dependências: jsonwebtoken, bcrypt, dotenv, pg (para database), winston (para logger)
 */

require('dotenv').config();
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const { pool } = require('../database'); // Assumindo que database.js exporta 'pool'
const { logger } = require('./auditLogger'); // Usar o logger centralizado

const JWT_SECRET = process.env.JWT_SECRET || 'super_secret_jwt_key_fallback';
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '1h'; // Token expira em 1 hora

/**
 * Gera um token JWT para o usuário fornecido.
 * @param {object} user - Objeto do usuário com id, username e role.
 * @returns {string} - Token JWT assinado.
 */
function generateToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN }
  );
}

/**
 * Middleware para autenticar requisições usando JWT.
 * Verifica a presença e validade do token no cabeçalho 'Authorization'.
 * Adiciona o objeto do usuário (req.user) à requisição se o token for válido.
 * @param {object} req - Objeto da requisição.
 * @param {object} res - Objeto da resposta.
 * @param {function} next - Próximo middleware.
 */
async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    logger.warn('Tentativa de acesso não autorizado: Token Bearer ausente ou mal formatado.', { ip: req.ip });
    return res.status(401).json({ error: 'Unauthorized', message: 'Token de autenticação ausente ou inválido.' });
  }

  const token = authHeader.split(' ')[1];

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded; // Adiciona informações do usuário à requisição
    logger.debug(`Usuário autenticado: ${req.user.username} (${req.user.role})`, { userId: req.user.id, ip: req.ip });
    next();
  } catch (error) {
    if (error instanceof jwt.TokenExpiredError) {
      logger.warn('Tentativa de acesso com token expirado.', { ip: req.ip });
      return res.status(401).json({ error: 'Unauthorized', message: 'Token de autenticação expirado.' });
    }
    logger.error('Erro na verificação do token JWT:', { error: error.message, ip: req.ip });
    return res.status(401).json({ error: 'Unauthorized', message: 'Token de autenticação inválido.' });
  }
}

/**
 * Controlador para o endpoint de login.
 * Verifica as credenciais do usuário e, se válidas, retorna um token JWT.
 * @param {object} req - Objeto da requisição (espera username e password no body).
 * @param {object} res - Objeto da resposta.
 * @param {function} next - Próximo middleware (para tratamento de erros).
 */
async function login(req, res, next) {
  const { username, password } = req.body;

  if (!username || !password) {
    logger.warn('Tentativa de login com credenciais incompletas.', { ip: req.ip });
    return res.status(400).json({ error: 'Bad Request', message: 'Usuário e senha são obrigatórios.' });
  }

  try {
    const result = await pool.query('SELECT id, username, password_hash, role FROM users WHERE username = $1', [username]);
    const user = result.rows[0];

    if (!user) {
      logger.warn(`Tentativa de login falha: Usuário '${username}' não encontrado.`, { ip: req.ip });
      return res.status(401).json({ error: 'Unauthorized', message: 'Credenciais inválidas.' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password_hash);

    if (!isPasswordValid) {
      logger.warn(`Tentativa de login falha: Senha incorreta para o usuário '${username}'.`, { ip: req.ip });
      return res.status(401).json({ error: 'Unauthorized', message: 'Credenciais inválidas.' });
    }

    const token = generateToken(user);
    logger.info(`Login bem-sucedido para o usuário '${username}' (${user.role}).`, { userId: user.id, ip: req.ip });

    res.json({
      success: true,
      message: 'Login bem-sucedido',
      token: token,
      user: {
        id: user.id,
        username: user.username,
        role: user.role
      }
    });
  } catch (error) {
    logger.error(`Erro durante o processo de login para '${username}':`, { error: error.message, stack: error.stack, ip: req.ip });
    next(error); // Passa o erro para o errorHandler global
  }
}

/**
 * Controlador para o endpoint de logout.
 * Em um sistema JWT, o logout é geralmente tratado no lado do cliente,
 * descartando o token. Este endpoint pode ser usado para limpar cookies
 * ou para um futuro mecanismo de blacklist de tokens (se implementado).
 * Por enquanto, apenas informa que o token deve ser descartado pelo cliente.
 * @param {object} req - Objeto da requisição.
 * @param {object} res - Objeto da resposta.
 */
function logout(req, res) {
  // Em JWT, o token é descartado pelo cliente.
  // Se houver cookies de sessão, eles seriam limpos aqui.
  // Ex: res.clearCookie('jwt');
  logger.info(`Logout solicitado pelo usuário ${req.user?.username || 'desconhecido'}.`, { userId: req.user?.id, ip: req.ip });
  res.json({ success: true, message: 'Logout bem-sucedido. O token deve ser descartado pelo cliente.' });
}

module.exports = {
  generateToken,
  authenticate,
  login,
  logout
};