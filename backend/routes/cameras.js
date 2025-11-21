/**
 * backend/routes/cameras.js
 * Rotas para gerenciamento de câmeras (CRUD).
 * Inclui RBAC, validação de input e logging de auditoria.
 */

const express = require('express');
const router = express.Router();
const { pool } = require('../database');
const { authorize } = require('../middleware/rbac');
const { auditLog } = require('../middleware/auditLogger');
const { validateInput } = require('../middleware/validation');
const { logger } = require('../middleware/auditLogger');

// ============================================================================\n// GET /api/cameras - Listar Câmeras\n// ============================================================================\n
router.get('/', authorize('cameras', 'read'), auditLog, async (req, res, next) => {
  try {
    const { status, limit = 50, offset = 0 } = req.query;
    let query = 'SELECT id, camera_id, address, status, last_seen FROM cameras';
    const params = [];
    let paramIndex = 1;

    if (status) {
      query += ` WHERE status = $${paramIndex++}`;
      params.push(status);
    }

    query += ` ORDER BY camera_id ASC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(limit, offset);

    const result = await pool.query(query, params);
    const totalResult = await pool.query('SELECT COUNT(*) FROM cameras', params.slice(0, params.length - 2));

    res.json({
      success: true,
      data: result.rows,
      count: result.rows.length,
      total: parseInt(totalResult.rows[0].count)
    });
  } catch (error) {
    logger.error(`Erro ao listar câmeras: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// GET /api/cameras/:id - Obter Câmera por ID\n// ============================================================================\n
router.get('/:id', authorize('cameras', 'read'), auditLog, async (req, res, next) => {
  try {
    const { id } = req.params;
    const result = await pool.query('SELECT id, camera_id, address, status, last_seen FROM cameras WHERE id = $1', [id]);
    const camera = result.rows[0];

    if (!camera) {
      return res.status(404).json({ error: 'Câmera não encontrada.' });
    }
    res.json({ success: true, data: camera });
  } catch (error) {
    logger.error(`Erro ao obter câmera ${req.params.id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// POST /api/cameras - Criar Nova Câmera\n// ============================================================================\n
router.post('/', authorize('cameras', 'create'), validateInput('cameraCreate'), auditLog, async (req, res, next) => {
  const { camera_id, address, status } = req.validatedBody; // Dados já validados

  try {
    const result = await pool.query(
      'INSERT INTO cameras (camera_id, address, status) VALUES ($1, $2, $3) RETURNING *',
      [camera_id, address, status || 'Ativo']
    );

    logger.info(`Câmera ${camera_id} criada por ${req.user.username}.`, { user: req.user, newCamera: result.rows[0] });
    res.status(201).json({
      success: true,
      data: result.rows[0],
      message: 'Câmera criada com sucesso.'
    });
  } catch (error) {
    if (error.code === '23505') { // Código de erro para violação de unique constraint (camera_id já existe)
      return res.status(409).json({ error: 'ID da câmera já existe.' });
    }
    logger.error(`Erro ao criar câmera ${camera_id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// PUT /api/cameras/:id - Atualizar Câmera Existente\n// ============================================================================\n
router.put('/:id', authorize('cameras', 'update'), validateInput('cameraUpdate'), auditLog, async (req, res, next) => {
  const { id } = req.params;
  const { camera_id, address, status } = req.validatedBody; // Dados já validados
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const currentResult = await client.query('SELECT * FROM cameras WHERE id = $1 FOR UPDATE', [id]);
    const currentCamera = currentResult.rows[0];

    if (!currentCamera) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Câmera não encontrada.' });
    }

    const updates = [];
    const params = [id];
    let paramIndex = 2;

    if (camera_id && camera_id !== currentCamera.camera_id) {
      updates.push(`camera_id = $${paramIndex++}`);
      params.push(camera_id);
    }
    if (address && address !== currentCamera.address) {
      updates.push(`address = $${paramIndex++}`);
      params.push(address);
    }
    if (status && status !== currentCamera.status) {
      updates.push(`status = $${paramIndex++}`);
      params.push(status);
    }

    if (updates.length === 0) {
      await client.query('ROLLBACK');
      return res.status(200).json({ success: true, message: 'Nenhuma alteração a ser aplicada.' });
    }

    const updateQuery = `UPDATE cameras SET ${updates.join(', ')} WHERE id = $1 RETURNING *`;
    const updateResult = await client.query(updateQuery, params);

    await client.query('COMMIT');

    // Adicionar old_value e new_value ao req para o auditLog
    req.body.old_value = currentCamera;
    req.body.new_value = updateResult.rows[0];

    logger.info(`Câmera ${id} atualizada por ${req.user.username}.`, { user: req.user, cameraId: id, oldData: currentCamera, newData: updateResult.rows[0] });
    res.json({
      success: true,
      data: updateResult.rows[0],
      message: 'Câmera atualizada com sucesso.'
    });

  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return res.status(409).json({ error: 'ID da câmera já existe.' });
    }
    logger.error(`Erro ao atualizar câmera ${id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  } finally {
    client.release();
  }
});

// ============================================================================\n// DELETE /api/cameras/:id - Deletar Câmera\n// ============================================================================\n
router.delete('/:id', authorize('cameras', 'delete'), auditLog, async (req, res, next) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const currentResult = await client.query('SELECT * FROM cameras WHERE id = $1 FOR UPDATE', [id]);
    const currentCamera = currentResult.rows[0];

    if (!currentCamera) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Câmera não encontrada.' });
    }

    // Verificar se existem evidências associadas a esta câmera
    const evidenceCountResult = await client.query('SELECT COUNT(*) FROM evidences WHERE camera_id = $1', [currentCamera.camera_id]);
    if (parseInt(evidenceCountResult.rows[0].count) > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Não é possível deletar a câmera, existem evidências associadas a ela.' });
    }

    const deleteResult = await client.query('DELETE FROM cameras WHERE id = $1 RETURNING *', [id]);

    await client.query('COMMIT');

    // Adicionar old_value ao req para o auditLog
    req.body.old_value = currentCamera;
    req.body.new_value = null; // Indicando deleção

    logger.info(`Câmera ${currentCamera.camera_id} (ID: ${id}) deletada por ${req.user.username}.`, { user: req.user, deletedCamera: currentCamera });
    res.json({
      success: true,
      data: deleteResult.rows[0],
      message: 'Câmera deletada com sucesso.'
    });

  } catch (error) {
    await client.query('ROLLBACK');
    logger.error(`Erro ao deletar câmera ${id}: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  } finally {
    client.release();
  }
});

module.exports = router;