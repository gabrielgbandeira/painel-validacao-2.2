/**
 * evidence-report-worker.js - Worker de Relatórios de Evidências
 * Gera relatórios detalhados de evidências processadas
 * Inclui análise de qualidade e estatísticas
 */

const ExcelJS = require('exceljs');
const fs = require('fs').promises;
const path = require('path');
const pool = require('./database');
const logger = require('./middleware/auditLogger').logger;

class EvidenceReportWorker {
  constructor() {
    this.reportsDir = path.join(__dirname, 'public', 'reports');
    this.init();
  }

  async init() {
    try {
      await fs.mkdir(this.reportsDir, { recursive: true });
      logger.info('✅ EvidenceReportWorker inicializado');
    } catch (error) {
      logger.error('❌ Erro ao inicializar EvidenceReportWorker:', error);
    }
  }

  /**
   * Gerar relatório de processamento
   */
  async generateProcessingReport(startDate, endDate) {
    const client = await pool.connect();
    try {
      logger.info(`📊 Gerando relatório de processamento: ${startDate} a ${endDate}`);

      const query = `
        SELECT 
          e.id,
          e.camera_id,
          e.license_plate,
          e.status,
          e.capture_timestamp,
          e.validated_at,
          e.processed_by,
          EXTRACT(EPOCH FROM (e.validated_at - e.capture_timestamp)) as processing_time_seconds
        FROM evidences e
        WHERE e.created_at >= $1 AND e.created_at <= $2
        ORDER BY e.capture_timestamp DESC
      `;

      const result = await client.query(query, [startDate, endDate]);
      const evidences = result.rows;

      if (evidences.length === 0) {
        logger.warn('⚠️ Nenhuma evidência encontrada para o período');
        return null;
      }

      // Criar workbook
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Processamento');

      worksheet.columns = [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Câmera', key: 'camera_id', width: 12 },
        { header: 'Placa', key: 'license_plate', width: 12 },
        { header: 'Status', key: 'status', width: 15 },
        { header: 'Data de Captura', key: 'capture_timestamp', width: 20 },
        { header: 'Data de Validação', key: 'validated_at', width: 20 },
        { header: 'Tempo de Processamento (s)', key: 'processing_time_seconds', width: 20 },
        { header: 'Processado por', key: 'processed_by', width: 15 }
      ];

      worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0066CC' } };

      // Calcular estatísticas
      let totalProcessingTime = 0;
      let validatedCount = 0;
      const processorStats = {};

      evidences.forEach((evidence, index) => {
        const processingTime = evidence.processing_time_seconds || 0;

        const row = worksheet.addRow({
          id: evidence.id,
          camera_id: evidence.camera_id,
          license_plate: evidence.license_plate || 'N/A',
          status: evidence.status,
          capture_timestamp: new Date(evidence.capture_timestamp).toLocaleString('pt-BR'),
          validated_at: evidence.validated_at ? new Date(evidence.validated_at).toLocaleString('pt-BR') : 'N/A',
          processing_time_seconds: processingTime.toFixed(2),
          processed_by: evidence.processed_by || 'N/A'
        });

        if (index % 2 === 0) {
          row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F9FA' } };
        }

        // Acumular estatísticas
        if (evidence.status === 'Validada') {
          validatedCount++;
          totalProcessingTime += processingTime;

          const processor = evidence.processed_by || 'Desconhecido';
          processorStats[processor] = (processorStats[processor] || 0) + 1;
        }
      });

      // Adicionar sheet de resumo
      const summarySheet = workbook.addWorksheet('Resumo');
      summarySheet.columns = [
        { header: 'Métrica', key: 'metric', width: 30 },
        { header: 'Valor', key: 'value', width: 20 }
      ];

      summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      summarySheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0066CC' } };

      const avgProcessingTime = validatedCount > 0 ? (totalProcessingTime / validatedCount).toFixed(2) : 0;

      summarySheet.addRow({ metric: 'Total de Evidências', value: evidences.length });
      summarySheet.addRow({ metric: 'Validadas', value: validatedCount });
      summarySheet.addRow({ metric: 'Taxa de Validação (%)', value: ((validatedCount / evidences.length) * 100).toFixed(2) });
      summarySheet.addRow({ metric: 'Tempo Médio de Processamento (s)', value: avgProcessingTime });
      summarySheet.addRow({ metric: 'Período', value: `${startDate} a ${endDate}` });

      summarySheet.addRow([]);
      summarySheet.addRow({ metric: 'Processadores', value: '' });

      Object.entries(processorStats).forEach(([processor, count]) => {
        summarySheet.addRow({ metric: `  - ${processor}`, value: count });
      });

      // Salvar arquivo
      const filename = `processamento-${Date.now()}.xlsx`;
      const filepath = path.join(this.reportsDir, filename);

      await workbook.xlsx.writeFile(filepath);

      logger.info(`✅ Relatório de processamento gerado: ${filename}`);
      return { filename, filepath, count: evidences.length };

    } catch (error) {
      logger.error('❌ Erro ao gerar relatório de processamento:', error);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Gerar relatório de qualidade
   */
  async generateQualityReport(startDate, endDate) {
    const client = await pool.connect();
    try {
      logger.info(`📊 Gerando relatório de qualidade: ${startDate} a ${endDate}`);

      const query = `
        SELECT 
          e.camera_id,
          COUNT(*) as total,
          COUNT(CASE WHEN e.status = 'Validada' THEN 1 END) as validadas,
          COUNT(CASE WHEN e.status = 'Rejeitada' THEN 1 END) as rejeitadas,
          COUNT(CASE WHEN e.license_plate IS NOT NULL THEN 1 END) as com_placa
        FROM evidences e
        WHERE e.created_at >= $1 AND e.created_at <= $2
        GROUP BY e.camera_id
        ORDER BY total DESC
      `;

      const result = await client.query(query, [startDate, endDate]);
      const cameraStats = result.rows;

      if (cameraStats.length === 0) {
        logger.warn('⚠️ Nenhuma estatística de câmera encontrada');
        return null;
      }

      // Criar workbook
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Qualidade por Câmera');

      worksheet.columns = [
        { header: 'Câmera ID', key: 'camera_id', width: 12 },
        { header: 'Total', key: 'total', width: 10 },
        { header: 'Validadas', key: 'validadas', width: 12 },
        { header: 'Rejeitadas', key: 'rejeitadas', width: 12 },
        { header: 'Com Placa', key: 'com_placa', width: 12 },
        { header: 'Taxa de Validação (%)', key: 'validation_rate', width: 18 },
        { header: 'Taxa de Placa (%)', key: 'plate_rate', width: 15 }
      ];

      worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0066CC' } };

      cameraStats.forEach((stat, index) => {
        const validationRate = ((stat.validadas / stat.total) * 100).toFixed(2);
        const plateRate = ((stat.com_placa / stat.total) * 100).toFixed(2);

        const row = worksheet.addRow({
          camera_id: stat.camera_id,
          total: stat.total,
          validadas: stat.validadas,
          rejeitadas: stat.rejeitadas,
          com_placa: stat.com_placa,
          validation_rate: validationRate,
          plate_rate: plateRate
        });

        if (index % 2 === 0) {
          row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F9FA' } };
        }
      });

      const filename = `qualidade-${Date.now()}.xlsx`;
      const filepath = path.join(this.reportsDir, filename);

      await workbook.xlsx.writeFile(filepath);

      logger.info(`✅ Relatório de qualidade gerado: ${filename}`);
      return { filename, filepath, count: cameraStats.length };

    } catch (error) {
      logger.error('❌ Erro ao gerar relatório de qualidade:', error);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Gerar relatório de usuários
   */
  async generateUsersReport() {
    const client = await pool.connect();
    try {
      logger.info('📊 Gerando relatório de usuários');

      const query = `
        SELECT 
          u.id,
          u.username,
          u.role,
          COUNT(DISTINCT e.id) as evidences_processed,
          COUNT(DISTINCT ai.id) as autuacoes_created,
          MAX(e.validated_at) as last_activity
        FROM users u
        LEFT JOIN evidences e ON u.username = e.processed_by
        LEFT JOIN autuadas_infractions ai ON u.id = ai.autuado_por_user_id
        GROUP BY u.id, u.username, u.role
        ORDER BY u.role, u.username
      `;

      const result = await client.query(query);
      const users = result.rows;

      if (users.length === 0) {
        logger.warn('⚠️ Nenhum usuário encontrado');
        return null;
      }

      // Criar workbook
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Usuários');

      worksheet.columns = [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Usuário', key: 'username', width: 15 },
        { header: 'Papel', key: 'role', width: 15 },
        { header: 'Evidências Processadas', key: 'evidences_processed', width: 20 },
        { header: 'Autuações Criadas', key: 'autuacoes_created', width: 18 },
        { header: 'Última Atividade', key: 'last_activity', width: 20 }
      ];

      worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0066CC' } };

      users.forEach((user, index) => {
        const row = worksheet.addRow({
          id: user.id,
          username: user.username,
          role: user.role,
          evidences_processed: user.evidences_processed || 0,
          autuacoes_created: user.autuacoes_created || 0,
          last_activity: user.last_activity ? new Date(user.last_activity).toLocaleString('pt-BR') : 'N/A'
        });

        if (index % 2 === 0) {
          row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F9FA' } };
        }
      });

      const filename = `usuarios-${Date.now()}.xlsx`;
      const filepath = path.join(this.reportsDir, filename);

      await workbook.xlsx.writeFile(filepath);

      logger.info(`✅ Relatório de usuários gerado: ${filename}`);
      return { filename, filepath, count: users.length };

    } catch (error) {
      logger.error('❌ Erro ao gerar relatório de usuários:', error);
      throw error;
    } finally {
      client.release();
    }
  }
}

// Exportar instância
module.exports = new EvidenceReportWorker();

// Se executado diretamente
if (require.main === module) {
  const worker = new EvidenceReportWorker();

  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - 7 * 24 * 60 * 60 * 1000);

  Promise.all([
    worker.generateProcessingReport(
      startDate.toISOString().split('T')[0],
      endDate.toISOString().split('T')[0]
    ),
    worker.generateQualityReport(
      startDate.toISOString().split('T')[0],
      endDate.toISOString().split('T')[0]
    ),
    worker.generateUsersReport()
  ]).then(results => {
    console.log('✅ Relatórios gerados:', results);
    process.exit(0);
  }).catch(error => {
    console.error('❌ Erro:', error);
    process.exit(1);
  });
}