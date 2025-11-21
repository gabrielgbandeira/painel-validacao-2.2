/**
 * autuacao-report-worker.js - Worker de Relatórios de Autuação
 * Gera relatórios em Excel com dados de autuações
 * Executa sob demanda ou agendado
 */

const ExcelJS = require('exceljs');
const fs = require('fs').promises;
const path = require('path');
const pool = require('./database');
const logger = require('./middleware/auditLogger').logger;

class AutoacaoReportWorker {
  constructor() {
    this.reportsDir = path.join(__dirname, 'public', 'reports');
    this.init();
  }

  async init() {
    try {
      // Criar diretório de relatórios se não existir
      await fs.mkdir(this.reportsDir, { recursive: true });
      logger.info('✅ AutoacaoReportWorker inicializado');
    } catch (error) {
      logger.error('❌ Erro ao inicializar AutoacaoReportWorker:', error);
    }
  }

  /**
   * Gerar relatório de autuações
   */
  async generateAutuacaoReport(startDate, endDate) {
    const client = await pool.connect();
    try {
      logger.info(`📊 Gerando relatório de autuações: ${startDate} a ${endDate}`);

      // Buscar dados de autuações
      const query = `
        SELECT 
          ai.id,
          ai.evidence_id,
          ai.license_plate,
          ai.infraction_type,
          ai.is_edited,
          ai.autuador_username,
          ai.autuador_role,
          ai.autuado_em,
          e.camera_id,
          e.capture_timestamp,
          e.image_filename,
          tp.description AS infraction_description,
          tp.gravidade,
          tp.points
        FROM autuadas_infractions ai
        JOIN evidences e ON ai.evidence_id = e.id
        LEFT JOIN tipificacoes_padrao tp ON ai.infraction_type = tp.code
        WHERE ai.autuado_em >= $1 AND ai.autuado_em <= $2
        ORDER BY ai.autuado_em DESC
      `;

      const result = await client.query(query, [startDate, endDate]);
      const autuacoes = result.rows;

      if (autuacoes.length === 0) {
        logger.warn('⚠️ Nenhuma autuação encontrada para o período');
        return null;
      }

      // Criar workbook
      const workbook = new ExcelJS.Workbook();
      const worksheet = workbook.addWorksheet('Autuações');

      // Configurar colunas
      worksheet.columns = [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Placa', key: 'license_plate', width: 12 },
        { header: 'Câmera', key: 'camera_id', width: 12 },
        { header: 'Tipificação', key: 'infraction_type', width: 15 },
        { header: 'Descrição', key: 'infraction_description', width: 30 },
        { header: 'Severidade', key: 'gravidade', width: 12 },
        { header: 'Pontos', key: 'points', width: 8 },
        { header: 'Autuador', key: 'autuador_username', width: 15 },
        { header: 'Papel', key: 'autuador_role', width: 12 },
        { header: 'Data de Captura', key: 'capture_timestamp', width: 20 },
        { header: 'Data de Autuação', key: 'autuado_em', width: 20 },
        { header: 'Editado', key: 'is_edited', width: 10 }
      ];

      // Estilizar header
      worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0066CC' } };
      worksheet.getRow(1).alignment = { horizontal: 'center', vertical: 'center' };

      // Adicionar dados
      autuacoes.forEach((autuacao, index) => {
        const row = worksheet.addRow({
          id: autuacao.id,
          license_plate: autuacao.license_plate,
          camera_id: autuacao.camera_id,
          infraction_type: autuacao.infraction_type,
          infraction_description: autuacao.infraction_description || 'N/A',
          gravidade: autuacao.gravidade || 'N/A',
          points: autuacao.points || 0,
          autuador_username: autuacao.autuador_username,
          autuador_role: autuacao.autuador_role,
          capture_timestamp: new Date(autuacao.capture_timestamp).toLocaleString('pt-BR'),
          autuado_em: new Date(autuacao.autuado_em).toLocaleString('pt-BR'),
          is_edited: autuacao.is_edited ? 'Sim' : 'Não'
        });

        // Alternar cores de linha
        if (index % 2 === 0) {
          row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F9FA' } };
        }

        // Alinhar células
        row.alignment = { horizontal: 'center', vertical: 'center' };
      });

      // Adicionar resumo
      const summaryRow = worksheet.addRow([]);
      summaryRow.height = 20;

      const summarySheet = workbook.addWorksheet('Resumo');
      summarySheet.columns = [
        { header: 'Métrica', key: 'metric', width: 30 },
        { header: 'Valor', key: 'value', width: 20 }
      ];

      summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      summarySheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0066CC' } };

      // Calcular estatísticas
      const totalAutuacoes = autuacoes.length;
      const totalPontos = autuacoes.reduce((sum, a) => sum + (a.points || 0), 0);
      const placarUnicas = new Set(autuacoes.map(a => a.license_plate)).size;
      const autuadoresUnicos = new Set(autuacoes.map(a => a.autuador_username)).size;

      const gravidades = {};
      autuacoes.forEach(a => {
        gravidades[a.gravidade || 'N/A'] = (gravidades[a.gravidade || 'N/A'] || 0) + 1;
      });

      summarySheet.addRow({ metric: 'Total de Autuações', value: totalAutuacoes });
      summarySheet.addRow({ metric: 'Total de Pontos', value: totalPontos });
      summarySheet.addRow({ metric: 'Placas Únicas', value: placarUnicas });
      summarySheet.addRow({ metric: 'Autuadores Únicos', value: autuadoresUnicos });
      summarySheet.addRow({ metric: 'Período', value: `${startDate} a ${endDate}` });

      summarySheet.addRow([]);
      summarySheet.addRow({ metric: 'Distribuição por Severidade', value: '' });

      Object.entries(gravidades).forEach(([severidade, count]) => {
        summarySheet.addRow({ metric: `  - ${severidade}`, value: count });
      });

      // Salvar arquivo
      const filename = `autuacoes-${Date.now()}.xlsx`;
      const filepath = path.join(this.reportsDir, filename);

      await workbook.xlsx.writeFile(filepath);

      logger.info(`✅ Relatório de autuações gerado: ${filename}`);
      return { filename, filepath, count: totalAutuacoes };

    } catch (error) {
      logger.error('❌ Erro ao gerar relatório de autuações:', error);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Gerar relatório de evidências
   */
  async generateEvidencesReport(startDate, endDate) {
    const client = await pool.connect();
    try {
      logger.info(`📊 Gerando relatório de evidências: ${startDate} a ${endDate}`);

      const query = `
        SELECT 
          e.id,
          e.camera_id,
          e.license_plate,
          e.status,
          e.capture_timestamp,
          e.validated_at,
          e.processed_by,
          e.image_filename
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
      const worksheet = workbook.addWorksheet('Evidências');

      worksheet.columns = [
        { header: 'ID', key: 'id', width: 10 },
        { header: 'Câmera', key: 'camera_id', width: 12 },
        { header: 'Placa', key: 'license_plate', width: 12 },
        { header: 'Status', key: 'status', width: 15 },
        { header: 'Data de Captura', key: 'capture_timestamp', width: 20 },
        { header: 'Data de Validação', key: 'validated_at', width: 20 },
        { header: 'Processado por', key: 'processed_by', width: 15 },
        { header: 'Arquivo', key: 'image_filename', width: 30 }
      ];

      worksheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      worksheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0066CC' } };

      evidences.forEach((evidence, index) => {
        const row = worksheet.addRow({
          id: evidence.id,
          camera_id: evidence.camera_id,
          license_plate: evidence.license_plate || 'N/A',
          status: evidence.status,
          capture_timestamp: new Date(evidence.capture_timestamp).toLocaleString('pt-BR'),
          validated_at: evidence.validated_at ? new Date(evidence.validated_at).toLocaleString('pt-BR') : 'N/A',
          processed_by: evidence.processed_by || 'N/A',
          image_filename: evidence.image_filename
        });

        if (index % 2 === 0) {
          row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F9FA' } };
        }
      });

      const filename = `evidencias-${Date.now()}.xlsx`;
      const filepath = path.join(this.reportsDir, filename);

      await workbook.xlsx.writeFile(filepath);

      logger.info(`✅ Relatório de evidências gerado: ${filename}`);
      return { filename, filepath, count: evidences.length };

    } catch (error) {
      logger.error('❌ Erro ao gerar relatório de evidências:', error);
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Gerar relatório completo
   */
  async generateCompleteReport(startDate, endDate) {
    try {
      logger.info(`📊 Gerando relatório completo: ${startDate} a ${endDate}`);

      const autuacaoResult = await this.generateAutuacaoReport(startDate, endDate);
      const evidencesResult = await this.generateEvidencesReport(startDate, endDate);

      return {
        autuacao: autuacaoResult,
        evidences: evidencesResult,
        generatedAt: new Date().toISOString()
      };

    } catch (error) {
      logger.error('❌ Erro ao gerar relatório completo:', error);
      throw error;
    }
  }

  /**
   * Limpar relatórios antigos
   */
  async cleanupOldReports(daysOld = 30) {
    try {
      logger.info(`🧹 Limpando relatórios com mais de ${daysOld} dias`);

      const files = await fs.readdir(this.reportsDir);
      const now = Date.now();
      const maxAge = daysOld * 24 * 60 * 60 * 1000;

      let deletedCount = 0;

      for (const file of files) {
        const filepath = path.join(this.reportsDir, file);
        const stats = await fs.stat(filepath);
        const age = now - stats.mtimeMs;

        if (age > maxAge) {
          await fs.unlink(filepath);
          deletedCount++;
          logger.info(`🗑️ Deletado: ${file}`);
        }
      }

      logger.info(`✅ ${deletedCount} relatórios antigos deletados`);
      return deletedCount;

    } catch (error) {
      logger.error('❌ Erro ao limpar relatórios antigos:', error);
    }
  }
}

// Exportar instância
module.exports = new AutoacaoReportWorker();

// Se executado diretamente
if (require.main === module) {
  const worker = new AutoacaoReportWorker();

  // Exemplo: gerar relatório dos últimos 7 dias
  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - 7 * 24 * 60 * 60 * 1000);

  worker.generateCompleteReport(
    startDate.toISOString().split('T')[0],
    endDate.toISOString().split('T')[0]
  ).then(result => {
    console.log('✅ Relatório gerado:', result);
    process.exit(0);
  }).catch(error => {
    console.error('❌ Erro:', error);
    process.exit(1);
  });
}