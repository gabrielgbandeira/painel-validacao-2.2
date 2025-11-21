/**
 * backend/routes/auth.js
 * Rotas para autenticação de usuários (login, logout).
 * Inclui validação de input, verificação de credenciais e geração/limpeza de JWT.
 */

const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const { pool } = require('../database');
const { logger } = require('../middleware/auditLogger');
const { auditLog } = require('../middleware/auditLogger'); // Para registrar login/logout
const { validateInput } = require('../middleware/validation');

// ============================================================================\n// Rota de Login\n// ============================================================================\n
router.post('/login', validateInput('login'), auditLog, async (req, res, next) => {
  const { username, password } = req.validatedBody; // Dados já validados

  try {
    const result = await pool.query('SELECT id, username, password_hash, role FROM users WHERE username = $1', [username]);
    const user = result.rows[0];

    if (!user) {
      logger.warn(`Tentativa de login falha para usuário: ${username} (Usuário não encontrado)`);
      return res.status(401).json({ error: 'Credenciais inválidas' });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password_hash);

    if (!isPasswordValid) {
      logger.warn(`Tentativa de login falha para usuário: ${username} (Senha incorreta)`);
      return res.status(401).json({ error: 'Credenciais inválidas' });
    }

    // Gerar JWT
    const token = jwt.sign(
      { id: user.id, username: user.username, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '1h' } // Token expira em 1 hora
    );

    // Opcional: Armazenar token em cookie HTTP-only para maior segurança
    res.cookie('token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production', // Apenas HTTPS em produção
      maxAge: 3600000 // 1 hora
    });

    logger.info(`Login bem-sucedido para usuário: ${username} (Role: ${user.role})`);
    res.status(200).json({
      success: true,
      message: 'Login bem-sucedido',
      user: { id: user.id, username: user.username, role: user.role },
      token: token // Pode ser retornado no corpo ou apenas no cookie
    });

  } catch (error) {
    logger.error(`Erro no login para usuário ${username}: ${error.message}`, { stack: error.stack });
    next(error); // Passa o erro para o middleware de tratamento de erros global
  }
});

// ============================================================================\n// Rota de Logout\n// ============================================================================\n
router.post('/logout', auditLog, (req, res) => {
  // Limpar cookie do token
  res.clearCookie('token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production'
  });

  logger.info(`Logout bem-sucedido para usuário: ${req.user ? req.user.username : 'desconhecido'}`);
  res.status(200).json({ success: true, message: 'Logout bem-sucedido' });
});

module.exports = router;