/**
 * backend/routes/tipificacoes.js
 * Rotas para gerenciamento de tipificações de infrações (CRUD).
 * Inclui RBAC, validação de input e logging de auditoria.
 */

const express = require('express');
const router = express.Router();
const { pool } = require('../database');
const { authorize } = require('../middleware/rbac');
const { auditLog } = require('../middleware/auditLogger');
const { validateInput } = require('../middleware/validation');
const { logger } = require('../middleware/auditLogger');

// ============================================================================\n// GET /api/tipificacoes - Listar Tipificações\n// ============================================================================\n
router.get('/', authorize('tipificacoes', 'read'), auditLog, async (req, res, next) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    const result = await pool.query(
      `SELECT id, code, description, severity, points, created_at
       FROM tipificacoes
       ORDER BY code ASC
       LIMIT $1 OFFSET $2`,
      [limit, offset]
    );
    const totalResult = await pool.query('SELECT COUNT(*) FROM tipificacoes');

    res.json({
      success: true,
      data: result.rows,
      count: result.rows.length,
      total: parseInt(totalResult.rows[0].count)
    });
  } catch (error) {
    logger.error(`Erro ao listar tipificações: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// GET /api/tipificacoes/:id - Obter Tipificação por ID\n// ============================================================================\n
router.get('/:id', authorize('tipificacoes', 'read'), auditLog, async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT id, code, description, severity, points, created_at FROM tipificacoes WHERE id = $1', [id]);
    const tipificacao = result.rows[0];

    if (!tipificacao) {
      return res.status(404).json({ error: 'Tipificação não encontrada.' });
    }
    res.json({ success: true, data: tipificacao });
  } catch (error) {
    logger.error(`Erro ao obter tipificação ${req.params.id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// POST /api/tipificacoes - Criar Nova Tipificação\n// ============================================================================\n
router.post('/', authorize('tipificacoes', 'create'), validateInput('tipificacaoCreate'), auditLog, async (req, res, next) => {
  const { code, description, severity, points } = req.validatedBody; // Dados já validados

  try {
    const result = await pool.query(
      'INSERT INTO tipificacoes (code, description, severity, points) VALUES ($1, $2, $3, $4) RETURNING *',
      [code, description, severity, points]
    );

    logger.info(`Tipificação ${code} criada por ${req.user.username}.`, { user: req.user, newTipificacao: result.rows[0] });
    res.status(201).json({
      success: true,
      data: result.rows[0],
      message: 'Tipificação criada com sucesso.'
    });
  } catch (error) {
    if (error.code === '23505') { // Código de erro para violação de unique constraint (code já existe)
      return res.status(409).json({ error: 'Código de tipificação já existe.' });
    }
    logger.error(`Erro ao criar tipificação ${code}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// PUT /api/tipificacoes/:id - Atualizar Tipificação Existente\n// ============================================================================\n
router.put('/:id', authorize('tipificacoes', 'update'), validateInput('tipificacaoUpdate'), auditLog, async (req, res, next) => {
  const { id } = req.params;
  const { code, description, severity, points } = req.validatedBody; // Dados já validados
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const currentResult = await client.query('SELECT * FROM tipificacoes WHERE id = $1 FOR UPDATE', [id]);
    const currentTipificacao = currentResult.rows[0];

    if (!currentTipificacao) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Tipificação não encontrada.' });
    }

    const updates = [];
    const params = [id];
    let paramIndex = 2;

    if (code && code !== currentTipificacao.code) {
      updates.push(`code = $${paramIndex++}`);
      params.push(code);
    }
    if (description && description !== currentTipificacao.description) {
      updates.push(`description = $${paramIndex++}`);
      params.push(description);
    }
    if (severity && severity !== currentTipificacao.severity) {
      updates.push(`severity = $${paramIndex++}`);
      params.push(severity);
    }
    if (points !== undefined && points !== currentTipificacao.points) {
      updates.push(`points = $${paramIndex++}`);
      params.push(points);
    }

    if (updates.length === 0) {
      await client.query('ROLLBACK');
      return res.status(200).json({ success: true, message: 'Nenhuma alteração a ser aplicada.' });
    }

    const updateQuery = `UPDATE tipificacoes SET ${updates.join(', ')} WHERE id = $1 RETURNING *`;
    const updateResult = await client.query(updateQuery, params);

    await client.query('COMMIT');

    // Adicionar old_value e new_value ao req para o auditLog
    req.body.old_value = currentTipificacao;
    req.body.new_value = updateResult.rows[0];

    logger.info(`Tipificação ${id} atualizada por ${req.user.username}.`, { user: req.user, tipificacaoId: id, oldData: currentTipificacao, newData: updateResult.rows[0] });
    res.json({
      success: true,
      data: updateResult.rows[0],
      message: 'Tipificação atualizada com sucesso.'
    });

  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return res.status(409).json({ error: 'Código de tipificação já existe.' });
    }
    logger.error(`Erro ao atualizar tipificação ${id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  } finally {
    client.release();
  }
});

// ============================================================================\n// DELETE /api/tipificacoes/:id - Deletar Tipificação\n// ============================================================================\n
router.delete('/:id', authorize('tipificacoes', 'delete'), auditLog, async (req, res, next) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const currentResult = await client.query('SELECT * FROM tipificacoes WHERE id = $1 FOR UPDATE', [id]);
    const currentTipificacao = currentResult.rows[0];

    if (!currentTipificacao) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Tipificação não encontrada.' });
    }

    // Verificar se existem autuações associadas a esta tipificação
    const autuacaoCountResult = await client.query('SELECT COUNT(*) FROM autuadas_infractions WHERE infraction_type = $1', [currentTipificacao.code]);
    if (parseInt(autuacaoCountResult.rows[0].count) > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Não é possível deletar a tipificação, existem autuações associadas a ela.' });
    }

    const deleteResult = await client.query('DELETE FROM tipificacoes WHERE id = $1 RETURNING *', [id]);

    await client.query('COMMIT');

    // Adicionar old_value ao req para o auditLog
    req.body.old_value = currentTipificacao;
    req.body.new_value = null; // Indicando deleção

    logger.info(`Tipificação ${currentTipificacao.code} (ID: ${id}) deletada por ${req.user.username}.`, { user: req.user, deletedTipificacao: currentTipificacao });
    res.json({
      success: true,
      data: deleteResult.rows[0],
      message: 'Tipificação deletada com sucesso.'
    });

  } catch (error) {
    await client.query('ROLLBACK');
    logger.error(`Erro ao deletar tipificação ${id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  } finally {
    client.release();
  }
});

module.exports = router;