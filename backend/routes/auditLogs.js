/**
 * backend/routes/auditLogs.js
 * Rotas para visualização de logs de auditoria.
 * Acesso restrito a SuperAdmin e Admin via RBAC.
 * Permite filtrar logs por usuário, ação, recurso, status e período.
 */

const express = require('express');
const router = express.Router();
const { pool } = require('../database');
const { authorize } = require('../middleware/rbac');
const { auditLog } = require('../middleware/auditLogger');
const { validateInput } = require('../middleware/validation');
const { logger } = require('../middleware/auditLogger');

// ============================================================================\n// GET /api/audit-logs - Listar Logs de Auditoria\n// ============================================================================\n
router.get('/', authorize('audit_logs', 'read'), validateInput('auditLogFilter'), auditLog, async (req, res, next) => {
  try {
    const {
      limit = 100,
      offset = 0,
      user_id,
      action,
      resource_type,
      status,
      start_date,
      end_date
    } = req.validatedBody; // Dados já validados

    let query = `
      SELECT
        al.id, al.user_id, u.username AS username, al.action, al.resource_type, al.resource_id,
        al.old_value, al.new_value, al.status, al.error_message, al.ip_address, al.user_agent, al.created_at
      FROM audit_logs al
      LEFT JOIN users u ON al.user_id = u.id
      WHERE 1=1
    `;
    const params = [];
    let paramIndex = 1;

    if (user_id) {
      query += ` AND al.user_id = $${paramIndex++}`;
      params.push(user_id);
    }
    if (action) {
      query += ` AND al.action ILIKE $${paramIndex++}`; // ILIKE para case-insensitive
      params.push(`%${action}%`);
    }
    if (resource_type) {
      query += ` AND al.resource_type ILIKE $${paramIndex++}`;
      params.push(`%${resource_type}%`);
    }
    if (status) {
      query += ` AND al.status = $${paramIndex++}`;
      params.push(status);
    }
    if (start_date) {
      query += ` AND al.created_at >= $${paramIndex++}`;
      params.push(new Date(start_date));
    }
    if (end_date) {
      query += ` AND al.created_at <= $${paramIndex++}`;
      params.push(new Date(end_date));
    }

    query += ` ORDER BY al.created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(limit, offset);

    const result = await pool.query(query, params);

    // Para o total, removemos limit e offset
    const countQuery = `SELECT COUNT(*) FROM audit_logs al LEFT JOIN users u ON al.user_id = u.id WHERE 1=1`;
    const countParams = params.slice(0, params.length - 2); // Remove limit e offset
    const totalResult = await pool.query(countQuery, countParams);

    res.json({
      success: true,
      data: result.rows,
      count: result.rows.length,
      total: parseInt(totalResult.rows[0].count)
    });
  } catch (error) {
    logger.error(`Erro ao listar logs de auditoria: ${error.message}`, { stack: error.stack, user: req.user, filters: req.query });
    next(error);
  }
});

module.exports = router;