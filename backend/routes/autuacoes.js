/**
 * backend/routes/autuacoes.js
 * Rotas para criação de autuações (infrações) e consulta de logs de autuação.
 * Inclui rate limiting, RBAC, validação de input, transações DB e logging de auditoria.
 */

const express = require('express');
const router = express.Router();
const { pool } = require('../database');
const { authorize } = require('../middleware/rbac');
const { auditLog } = require('../middleware/auditLogger');
const { validateInput } = require('../middleware/validation');
const { logger } = require('../middleware/auditLogger');
const rateLimit = require('express-rate-limit'); // Necessário instalar: npm install express-rate-limit

// ============================================================================\n// Rate Limiting para Autuações\n// ============================================================================\n
const autuacaoLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minuto
  max: 100, // Limite de 100 requisições por IP por minuto
  message: 'Muitas tentativas de autuação a partir deste IP, tente novamente mais tarde.',
  handler: (req, res, next) => {
    logger.warn(`Rate limit excedido para autuação. IP: ${req.ip}, User: ${req.user?.username}`);
    res.status(429).json({ error: 'Too many requests', message: 'Muitas tentativas de autuação. Por favor, aguarde.' });
  }
});

// ============================================================================\n// POST /api/autuacoes - Criar Autuação\n// ============================================================================\n
router.post(
  '/',
  autuacaoLimiter, // Aplica rate limiting
  authorize('infractions', 'create'), // Apenas usuários com permissão de criar infrações
  validateInput('autuacao'), // Validação Joi para evidence_id, license_plate, infraction_type
  auditLog,
  async (req, res, next) => {
    const { evidence_id, license_plate, infraction_type } = req.validatedBody; // Dados já validados
    const client = await pool.connect(); // Usar cliente para transação

    try {
      await client.query('BEGIN'); // Iniciar transação

      // 1. Verificar se a evidência existe e está 'Validada'
      const evidenceCheck = await client.query(
        'SELECT id, status, license_plate FROM evidences WHERE id = $1 FOR UPDATE', // Bloqueia a linha para evitar race conditions
        [evidence_id]
      );
      const evidence = evidenceCheck.rows[0];

      if (!evidence) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Evidência não encontrada.' });
      }
      if (evidence.status !== 'Validada') {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Evidência não está no status 'Validada'. Status atual: ${evidence.status}.` });
      }
      if (evidence.license_plate !== license_plate) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Placa da evidência não corresponde à placa informada para autuação.' });
      }

      // 2. Verificar se a tipificação da infração existe
      const tipificacaoCheck = await client.query('SELECT id FROM tipificacoes WHERE code = $1', [infraction_type]);
      if (tipificacaoCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Tipo de infração inválido ou não encontrado.' });
      }

      // 3. Inserir a autuação
      const autuacaoResult = await client.query(
        `INSERT INTO autuadas_infractions
         (evidence_id, autuado_por_user_id, license_plate, infraction_type)
         VALUES ($1, $2, $3, $4)
         RETURNING *`,
        [evidence_id, req.user.id, license_plate, infraction_type]
      );

      // 4. Atualizar o status da evidência para 'Autuada'
      await client.query(
        'UPDATE evidences SET status = $1 WHERE id = $2',
        ['Autuada', evidence_id]
      );

      await client.query('COMMIT'); // Confirmar transação

      // Adicionar old_value e new_value ao req para o auditLog
      req.body.old_value = { evidence_status: evidence.status };
      req.body.new_value = { autuacao: autuacaoResult.rows[0], evidence_status: 'Autuada' };

      logger.info(`Autuação criada para evidência ${evidence_id} por ${req.user.username}.`, { user: req.user, autuacao: autuacaoResult.rows[0] });
      res.status(201).json({
        success: true,
        data: autuacaoResult.rows[0],
        message: 'Autuação criada com sucesso.'
      });

    } catch (error) {
      await client.query('ROLLBACK'); // Reverter transação em caso de erro
      logger.error(`Erro ao criar autuação para evidência ${evidence_id}: ${error.message}`, { stack: error.stack, user: req.user, evidence_id });
      next(error);
    } finally {
      client.release(); // Liberar cliente do pool
    }
  }
);

// ============================================================================\n// GET /api/autuacoes/logs - Listar Logs de Autuação (via Audit Logs)\n// ============================================================================\n
// Esta rota pode ser redundante se /api/audit-logs já permite filtrar por ação.
// Mantida para clareza, mas pode ser removida se /api/audit-logs for suficiente.
router.get('/logs', authorize('audit_logs', 'read'), auditLog, async (req, res, next) => {
  try {
    const { limit = 100, offset = 0, user_id, status, start_date, end_date } = req.query;

    let query = 'SELECT * FROM audit_logs WHERE action LIKE \'%/api/autuacoes%\'';
    const params = [];
    let paramIndex = 1;

    if (user_id) {
      query += ` AND user_id = $${paramIndex++}`;
      params.push(user_id);
    }
    if (status) {
      query += ` AND status = $${paramIndex++}`;
      params.push(status);
    }
    if (start_date) {
      query += ` AND created_at >= $${paramIndex++}`;
      params.push(new Date(start_date));
    }
    if (end_date) {
      query += ` AND created_at <= $${paramIndex++}`;
      params.push(new Date(end_date));
    }

    query += ` ORDER BY created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(limit, offset);

    const result = await pool.query(query, params);
    const totalResult = await pool.query('SELECT COUNT(*) FROM audit_logs WHERE action LIKE \'%/api/autuacoes%\'', params.slice(0, params.length - 2)); // Remove limit/offset para o count

    res.json({
      success: true,
      data: result.rows,
      count: result.rows.length,
      total: parseInt(totalResult.rows[0].count)
    });
  } catch (error) {
    logger.error(`Erro ao listar logs de autuação: ${error.message}`, { stack: error.stack, user: req.user });
    next(error);
  }
});

module.exports = router;