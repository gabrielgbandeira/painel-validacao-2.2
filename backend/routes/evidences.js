/**
 * backend/routes/evidences.js
 * Rotas para gerenciamento de evidências (imagens de câmeras).
 * Permite listar evidências pendentes, validar ou descartar.
 * Inclui RBAC, validação de input e logging de auditoria.
 */

const express = require('express');
const router = express.Router();
const { pool } = require('../database');
const { authorize } = require('../middleware/rbac');
const { auditLog } = require('../middleware/auditLogger');
const { validateInput } = require('../middleware/validation');
const { logger } = require('../middleware/auditLogger');

// ============================================================================\n// GET /api/evidences - Listar Evidências Pendentes\n// ============================================================================\n
router.get('/', authorize('evidences', 'read'), auditLog, async (req, res, next) => {
  try {
    const { status = 'Pendente', limit = 50, offset = 0 } = req.query;

    // Garante que o status seja um dos permitidos para evitar injeção
    const allowedStatuses = ['Pendente', 'Validada', 'Rejeitada', 'Autuada', 'Descartada'];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ error: 'Status de evidência inválido.' });
    }

    const result = await pool.query(
      `SELECT id, image_filename, capture_timestamp, license_plate, status, camera_id, processed_by, validated_at
       FROM evidences
       WHERE status = $1
       ORDER BY capture_timestamp ASC
       LIMIT $2 OFFSET $3`,
      [status, limit, offset]
    );

    res.json({
      success: true,
      data: result.rows,
      count: result.rows.length,
      total: await pool.query('SELECT COUNT(*) FROM evidences WHERE status = $1', [status]).then(r => parseInt(r.rows[0].count))
    });
  } catch (error) {
    logger.error(`Erro ao listar evidências: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

// ============================================================================\n// PUT /api/evidences/:id - Validar ou Descartar Evidência\n// ============================================================================\n
router.put(
  '/:id',
  authorize('evidences', 'update'),
  validateInput('evidenceUpdate'), // Validação Joi para action, license_plate
  auditLog,
  async (req, res, next) => {
    const { id } = req.params;
    const { action, license_plate } = req.validatedBody; // Dados já validados

    const client = await pool.connect(); // Usar cliente para transação

    try {
      await client.query('BEGIN'); // Iniciar transação

      // 1. Obter evidência atual para verificar status e registrar old_value
      const currentEvidenceResult = await client.query('SELECT * FROM evidences WHERE id = $1 FOR UPDATE', [id]);
      const currentEvidence = currentEvidenceResult.rows[0];

      if (!currentEvidence) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Evidência não encontrada.' });
      }

      if (currentEvidence.status !== 'Pendente') {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Evidência já foi ${currentEvidence.status}. Não pode ser alterada.` });
      }

      let newStatus;
      let newLicensePlate = license_plate || null;

      if (action === 'validar') {
        if (!newLicensePlate) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Placa é obrigatória para validar a evidência.' });
        }
        newStatus = 'Validada';
      } else if (action === 'descartar') {
        newStatus = 'Descartada';
        newLicensePlate = null; // Limpa a placa se descartada
      } else {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Ação inválida. Use "validar" ou "descartar".' });
      }

      // 2. Atualizar a evidência
      const updateResult = await client.query(
        `UPDATE evidences
         SET status = $1, license_plate = $2, processed_by = $3, validated_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [newStatus, newLicensePlate, req.user.id, id]
      );

      await client.query('COMMIT'); // Confirmar transação

      // Adicionar old_value e new_value ao req para o auditLog
      req.body.old_value = currentEvidence;
      req.body.new_value = updateResult.rows[0];

      logger.info(`Evidência ${id} ${newStatus} por ${req.user.username}.`, { user: req.user, evidenceId: id, newStatus });
      res.json({
        success: true,
        data: updateResult.rows[0],
        message: `Evidência ${newStatus} com sucesso.`
      });

    } catch (error) {
      await client.query('ROLLBACK'); // Reverter transação em caso de erro
      logger.error(`Erro ao ${action} evidência ${id}: ${error.message}`, { stack: error.stack, user: req.user, evidenceId: id });
      next(error);
    } finally {
      client.release(); // Liberar cliente do pool
    }
  }
);

module.exports = router;