/**
 * backend/routes/reports.js
 * Rotas para geração de relatórios.
 * Permite gerar relatórios de evidências e autuações em formato Excel (XLSX).
 * Inclui RBAC, validação de input e logging de auditoria.
 */

const express = require('express');
const router = express.Router();
const { pool } = require('../database');
const { authorize } = require('../middleware/rbac');
const { auditLog } = require('../middleware/auditLogger');
const { validateInput } = require('../middleware/validation');
const { logger } = require('../middleware/auditLogger');
const ExcelJS = require('exceljs'); // Necessário instalar: npm install exceljs

// ============================================================================\n// GET /api/reports - Gerar Relatório\n// ============================================================================\n
router.get('/', authorize('reports', 'read'), validateInput('reportGenerate'), auditLog, async (req, res, next) => {
  const { type, start_date, end_date, status, camera_id, user_id } = req.validatedBody; // Dados já validados

  try {
    let query = '';
    let params = [];
    let filename = '';
    let headers = [];

    // Construir query e headers baseados no tipo de relatório
    if (type === 'evidences') {
      filename = `relatorio_evidencias_${new Date().toISOString().slice(0, 10)}.xlsx`;
      headers = [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Filename', key: 'image_filename', width: 30 },
        { header: 'Captura', key: 'capture_timestamp', width: 20 },
        { header: 'Placa', key: 'license_plate', width: 15 },
        { header: 'Status', key: 'status', width: 15 },
        { header: 'Câmera ID', key: 'camera_id', width: 15 },
        { header: 'Processado Por', key: 'processed_by_username', width: 20 },
        { header: 'Validado Em', key: 'validated_at', width: 20 }
      ];

      query = `
        SELECT
          e.id, e.image_filename, e.capture_timestamp, e.license_plate, e.status, e.camera_id,
          u.username AS processed_by_username, e.validated_at
        FROM evidences e
        LEFT JOIN users u ON e.processed_by = u.id
        WHERE 1=1
      `;
      let paramIndex = 1;

      if (start_date) {
        query += ` AND e.capture_timestamp >= $${paramIndex++}`;
        params.push(new Date(start_date));
      }
      if (end_date) {
        query += ` AND e.capture_timestamp <= $${paramIndex++}`;
        params.push(new Date(end_date));
      }
      if (status) {
        query += ` AND e.status = $${paramIndex++}`;
        params.push(status);
      }
      if (camera_id) {
        query += ` AND e.camera_id = $${paramIndex++}`;
        params.push(camera_id);
      }
      if (user_id) {
        query += ` AND e.processed_by = $${paramIndex++}`;
        params.push(user_id);
      }
      query += ` ORDER BY e.capture_timestamp DESC`;

    } else if (type === 'autuacoes') {
      filename = `relatorio_autuacoes_${new Date().toISOString().slice(0, 10)}.xlsx`;
      headers = [
        { header: 'ID Autuação', key: 'id', width: 15 },
        { header: 'ID Evidência', key: 'evidence_id', width: 15 },
        { header: 'Placa', key: 'license_plate', width: 15 },
        { header: 'Tipo Infração', key: 'infraction_type', width: 20 },
        { header: 'Descrição Infração', key: 'infraction_description', width: 30 },
        { header: 'Autuado Por', key: 'autuado_por_username', width: 20 },
        { header: 'Autuado Em', key: 'autuado_em', width: 20 }
      ];

      query = `
        SELECT
          ai.id, ai.evidence_id, ai.license_plate, ai.infraction_type,
          t.description AS infraction_description,
          u.username AS autuado_por_username, ai.autuado_em
        FROM autuadas_infractions ai
        LEFT JOIN users u ON ai.autuado_por_user_id = u.id
        LEFT JOIN tipificacoes t ON ai.infraction_type = t.code
        WHERE 1=1
      `;
      let paramIndex = 1;

      if (start_date) {
        query += ` AND ai.autuado_em >= $${paramIndex++}`;
        params.push(new Date(start_date));
      }
      if (end_date) {
        query += ` AND ai.autuado_em <= $${paramIndex++}`;
        params.push(new Date(end_date));
      }
      if (user_id) {
        query += ` AND ai.autuado_por_user_id = $${paramIndex++}`;
        params.push(user_id);
      }
      query += ` ORDER BY ai.autuado_em DESC`;

    } else {
      return res.status(400).json({ error: 'Tipo de relatório inválido. Use "evidences" ou "autuacoes".' });
    }

    const result = await pool.query(query, params);
    const data = result.rows;

    if (data.length === 0) {
      return res.status(404).json({ message: 'Nenhum dado encontrado para o relatório com os filtros fornecidos.' });
    }

    // Criar workbook e worksheet
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Relatório');

    // Definir cabeçalhos
    worksheet.columns = headers;

    // Adicionar dados
    worksheet.addRows(data);

    // Estilizar cabeçalhos
    worksheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFCCCCCC' }
      };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' }
      };
    });

    // Configurar resposta para download do arquivo Excel
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename=${filename}`);

    // Escrever o workbook para o stream de resposta
    await workbook.xlsx.write(res);
    res.end();

    logger.info(`Relatório de ${type} gerado por ${req.user.username}.`, { user: req.user, reportType: type, filters: req.query });

  } catch (error) {
    logger.error(`Erro ao gerar relatório de ${type}: ${error.message}`, { stack: error.stack, user: req.user, reportType: type, filters: req.query });
    next(error);
  }
});

module.exports = router;