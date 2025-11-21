/**
 * backend/routes/users.js
 * Rotas para gerenciamento de usuários (CRUD).
 * Acesso restrito a SuperAdmin e Admin via RBAC.
 * Inclui validação de input, hashing de senhas e logging de auditoria.
 */

const express = require('express');
const router = express.Router();
const bcrypt = require('bcrypt');
const { pool } = require('../database');
const { authorize } = require('../middleware/rbac');
const { auditLog } = require('../middleware/auditLogger');
const { validateInput } = require('../middleware/validation');
const { logger } = require('../middleware/auditLogger');

const SALT_ROUNDS = 10; // Fator de custo para bcrypt

// ============================================================================\n// GET /api/users - Listar Usuários\n// ============================================================================\n
router.get('/', authorize('users', 'read'), auditLog, async (req, res, next) => {
  try {
    const { role, limit = 50, offset = 0 } = req.query;
    let query = 'SELECT id, username, role, created_at, updated_at FROM users';
    const params = [];
    let paramIndex = 1;

    if (role) {
      query += ` WHERE role = $${paramIndex++}`;
      params.push(role);
    }

    query += ` ORDER BY username ASC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(limit, offset);

    const result = await pool.query(query, params);
    const totalResult = await pool.query('SELECT COUNT(*) FROM users', params.slice(0, params.length - 2));

    res.json({
      success: true,
      data: result.rows,
      count: result.rows.length,
      total: parseInt(totalResult.rows[0].count)
    });
  } catch (error) {
    logger.error(`Erro ao listar usuários: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// GET /api/users/:id - Obter Usuário por ID\n// ============================================================================\n
router.get('/:id', authorize('users', 'read'), auditLog, async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT id, username, role, created_at, updated_at FROM users WHERE id = $1', [id]);
    const user = result.rows[0];

    if (!user) {
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }
    res.json({ success: true, data: user });
  } catch (error) {
    logger.error(`Erro ao obter usuário ${req.params.id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// POST /api/users - Criar Novo Usuário\n// ============================================================================\n
router.post('/', authorize('users', 'create'), validateInput('userCreate'), auditLog, async (req, res, next) => {
  const { username, password, role } = req.validatedBody; // Dados já validados

  try {
    const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
    const result = await pool.query(
      'INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id, username, role, created_at',
      [username, hashedPassword, role]
    );

    logger.info(`Usuário ${username} (${role}) criado por ${req.user.username}.`, { user: req.user, newUser: result.rows[0] });
    res.status(201).json({
      success: true,
      data: result.rows[0],
      message: 'Usuário criado com sucesso.'
    });
  } catch (error) {
    if (error.code === '23505') { // Código de erro para violação de unique constraint (username já existe)
      return res.status(409).json({ error: 'Nome de usuário já existe.' });
    }
    logger.error(`Erro ao criar usuário ${username}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// PUT /api/users/:id - Atualizar Usuário Existente\n// ============================================================================\n
router.put('/:id', authorize('users', 'update'), validateInput('userUpdate'), auditLog, async (req, res, next) => {
  const { id } = req.params;
  const { username, password, role } = req.validatedBody; // Dados já validados
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const currentResult = await client.query('SELECT id, username, role, password_hash FROM users WHERE id = $1 FOR UPDATE', [id]);
    const currentUser = currentResult.rows[0];

    if (!currentUser) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }

    const updates = [];
    const params = [id];
    let paramIndex = 2; // $1 é o ID

    if (username && username !== currentUser.username) {
      updates.push(`username = $${paramIndex++}`);
      params.push(username);
    }
    if (password) {
      const hashedPassword = await bcrypt.hash(password, SALT_ROUNDS);
      updates.push(`password_hash = $${paramIndex++}`);
      params.push(hashedPassword);
    }
    if (role && role !== currentUser.role) {
      updates.push(`role = $${paramIndex++}`);
      params.push(role);
    }

    if (updates.length === 0) {
      await client.query('ROLLBACK');
      return res.status(200).json({ success: true, message: 'Nenhuma alteração a ser aplicada.' });
    }

    updates.push(`updated_at = NOW()`);
    const updateQuery = `UPDATE users SET ${updates.join(', ')} WHERE id = $1 RETURNING id, username, role, created_at, updated_at`;
    const updateResult = await client.query(updateQuery, params);

    await client.query('COMMIT');

    // Adicionar old_value e new_value ao req para o auditLog
    req.body.old_value = currentUser;
    req.body.new_value = updateResult.rows[0];

    logger.info(`Usuário ${id} atualizado por ${req.user.username}.`, { user: req.user, userId: id, oldData: currentUser, newData: updateResult.rows[0] });
    res.json({
      success: true,
      data: updateResult.rows[0],
      message: 'Usuário atualizado com sucesso.'
    });

  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Nome de usuário já existe.' });
    }
    logger.error(`Erro ao atualizar usuário ${id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  } finally {
    client.release();
  }
});

// ============================================================================\n// DELETE /api/users/:id - Deletar Usuário\n// ============================================================================\n
router.delete('/:id', authorize('users', 'delete'), auditLog, async (req, res, next) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const currentResult = await client.query('SELECT id, username, role FROM users WHERE id = $1 FOR UPDATE', [id]);
    const currentUser = currentResult.rows[0];

    if (!currentUser) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Usuário não encontrado.' });
    }

    // Prevenir que um usuário tente deletar a si mesmo ou um superadmin
    if (req.user.id === parseInt(id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Você não pode deletar sua própria conta.' });
    }
    if (currentUser.role === 'superadmin' && req.user.role !== 'superadmin') {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Apenas um superadmin pode deletar outro superadmin.' });
    }

    const deleteResult = await client.query('DELETE FROM users WHERE id = $1 RETURNING id, username', [id]);

    await client.query('COMMIT');

    // Adicionar old_value ao req para o auditLog
    req.body.old_value = currentUser;
    req.body.new_value = null; // Indicando deleção

    logger.info(`Usuário ${currentUser.username} (ID: ${id}) deletado por ${req.user.username}.`, { user: req.user, deletedUser: currentUser });
    res.json({
      success: true,
      data: deleteResult.rows[0],
      message: 'Usuário deletado com sucesso.'
    });

  } catch (error) {
    await client.query('ROLLBACK');
    logger.error(`Erro ao deletar usuário ${id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  } finally {
    client.release();
  }
});

module.exports = router;