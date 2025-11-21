/**
 * report-worker.js - Worker Central de Relatórios
 * Orquestra a geração de todos os tipos de relatórios
 * Executa agendamentos e gerencia fila de relatórios
 */

const cron = require('node-cron');
const fs = require('fs').promises;
const path = require('path');
const pool = require('./database');
const logger = require('./middleware/auditLogger').logger;
const AutoacaoReportWorker = require('./autuacao-report-worker');
const EvidenceReportWorker = require('./evidence-report-worker');

class ReportWorker {
  constructor() {
    this.reportsDir = path.join(__dirname, 'public', 'reports');
    this.reportQueue = [];
    this.isProcessing = false;
    this.maxConcurrentReports = 2;
    this.init();
  }

  async init() {
    try {
      // Criar diretório de relatórios
      await fs.mkdir(this.reportsDir, { recursive: true });

      logger.info('✅ ReportWorker inicializado');

      // Agendar limpeza de relatórios antigos (diariamente às 2 AM)
      this.scheduleCleanup();

      // Agendar relatório diário (diariamente às 8 AM)
      this.scheduleDailyReport();

      // Agendar relatório semanal (segundas às 9 AM)
      this.scheduleWeeklyReport();

    } catch (error) {
      logger.error('❌ Erro ao inicializar ReportWorker:', error);
    }
  }

  /**
   * Agendar limpeza de relatórios antigos
   */
  scheduleCleanup() {
    // Executar diariamente às 2 AM
    cron.schedule('0 2 * * *', async () => {
      try {
        logger.info('🧹 Iniciando limpeza de relatórios antigos...');
        await this.cleanupOldReports(30); // Manter últimos 30 dias
        logger.info('✅ Limpeza de relatórios concluída');
      } catch (error) {
        logger.error('❌ Erro na limpeza de relatórios:', error);
      }
    });

    logger.info('📅 Agendamento de limpeza configurado (2 AM diariamente)');
  }

  /**
   * Agendar relatório diário
   */
  scheduleDailyReport() {
    // Executar diariamente às 8 AM
    cron.schedule('0 8 * * *', async () => {
      try {
        logger.info('📊 Gerando relatório diário...');

        const endDate = new Date();
        const startDate = new Date(endDate.getTime() - 24 * 60 * 60 * 1000);

        await this.generateCompleteReport(
          startDate.toISOString().split('T')[0],
          endDate.toISOString().split('T')[0],
          'daily'
        );

        logger.info('✅ Relatório diário gerado com sucesso');
      } catch (error) {
        logger.error('❌ Erro ao gerar relatório diário:', error);
      }
    });

    logger.info('📅 Agendamento de relatório diário configurado (8 AM)');
  }

  /**
   * Agendar relatório semanal
   */
  scheduleWeeklyReport() {
    // Executar segundas às 9 AM
    cron.schedule('0 9 * * 1', async () => {
      try {
        logger.info('📊 Gerando relatório semanal...');

        const endDate = new Date();
        const startDate = new Date(endDate.getTime() - 7 * 24 * 60 * 60 * 1000);

        await this.generateCompleteReport(
          startDate.toISOString().split('T')[0],
          endDate.toISOString().split('T')[0],
          'weekly'
        );

        logger.info('✅ Relatório semanal gerado com sucesso');
      } catch (error) {
        logger.error('❌ Erro ao gerar relatório semanal:', error);
      }
    });

    logger.info('📅 Agendamento de relatório semanal configurado (segundas às 9 AM)');
  }

  /**
   * Gerar relatório sob demanda
   */
  async generateOnDemandReport(reportType, startDate, endDate) {
    try {
      logger.info(`📊 Gerando relatório sob demanda: ${reportType} (${startDate} a ${endDate})`);

      const report = await this.generateReport(reportType, startDate, endDate);

      logger.info(`✅ Relatório sob demanda gerado: ${report.filename}`);
      return report;

    } catch (error) {
      logger.error('❌ Erro ao gerar relatório sob demanda:', error);
      throw error;
    }
  }

  /**
   * Gerar relatório completo
   */
  async generateCompleteReport(startDate, endDate, type = 'custom') {
    try {
      logger.info(`📊 Gerando relatório completo (${type}): ${startDate} a ${endDate}`);

      const reports = {
        autuacoes: null,
        evidencias: null,
        processamento: null,
        qualidade: null,
        usuarios: null
      };

      // Gerar todos os relatórios em paralelo
      const [autuacaoResult, processamentResult, qualidadeResult, usuariosResult] = await Promise.all([
        AutoacaoReportWorker.generateAutuacaoReport(startDate, endDate).catch(e => {
          logger.warn('⚠️ Erro ao gerar relatório de autuações:', e.message);
          return null;
        }),
        EvidenceReportWorker.generateProcessingReport(startDate, endDate).catch(e => {
          logger.warn('⚠️ Erro ao gerar relatório de processamento:', e.message);
          return null;
        }),
        EvidenceReportWorker.generateQualityReport(startDate, endDate).catch(e => {
          logger.warn('⚠️ Erro ao gerar relatório de qualidade:', e.message);
          return null;
        }),
        EvidenceReportWorker.generateUsersReport().catch(e => {
          logger.warn('⚠️ Erro ao gerar relatório de usuários:', e.message);
          return null;
        })
      ]);

      reports.autuacoes = autuacaoResult;
      reports.evidencias = await AutoacaoReportWorker.generateEvidencesReport(startDate, endDate).catch(e => {
        logger.warn('⚠️ Erro ao gerar relatório de evidências:', e.message);
        return null;
      });
      reports.processamento = processamentResult;
      reports.qualidade = qualidadeResult;
      reports.usuarios = usuariosResult;

      // Registrar no banco de dados
      await this.saveReportMetadata(type, startDate, endDate, reports);

      logger.info(`✅ Relatório completo (${type}) gerado com sucesso`);
      return reports;

    } catch (error) {
      logger.error('❌ Erro ao gerar relatório completo:', error);
      throw error;
    }
  }

  /**
   * Gerar um tipo específico de relatório
   */
  async generateReport(reportType, startDate, endDate) {
    try {
      logger.info(`📊 Gerando relatório: ${reportType} (${startDate} a ${endDate})`);

      let result;

      switch (reportType) {
        case 'autuacoes':
          result = await AutoacaoReportWorker.generateAutuacaoReport(startDate, endDate);
          break;

        case 'evidencias':
          result = await AutoacaoReportWorker.generateEvidencesReport(startDate, endDate);
          break;

        case 'processamento':
          result = await EvidenceReportWorker.generateProcessingReport(startDate, endDate);
          break;

        case 'qualidade':
          result = await EvidenceReportWorker.generateQualityReport(startDate, endDate);
          break;

        case 'usuarios':
          result = await EvidenceReportWorker.generateUsersReport();
          break;

        case 'completo':
          result = await this.generateCompleteReport(startDate, endDate, 'custom');
          break;

        default:
          throw new Error(`Tipo de relatório desconhecido: ${reportType}`);
      }

      return result;

    } catch (error) {
      logger.error(`❌ Erro ao gerar relatório ${reportType}:`, error);
      throw error;
    }
  }

  /**
   * Salvar metadados do relatório no banco de dados
   */
  async saveReportMetadata(type, startDate, endDate, reports) {
    const client = await pool.connect();
    try {
      const query = `
        INSERT INTO reports_metadata (
          report_type,
          start_date,
          end_date,
          data,
          generated_at
        ) VALUES ($1, $2, $3, $4, NOW())
        RETURNING id
      `;

      const data = JSON.stringify({
        type,
        reports,
        generatedAt: new Date().toISOString()
      });

      const result = await client.query(query, [type, startDate, endDate, data]);
      logger.info(`✅ Metadados do relatório salvos: ID ${result.rows[0].id}`);

    } catch (error) {
      logger.warn('⚠️ Erro ao salvar metadados do relatório:', error.message);
    } finally {
      client.release();
    }
  }

  /**
   * Listar relatórios disponíveis
   */
  async listReports() {
    try {
      const files = await fs.readdir(this.reportsDir);

      const reports = await Promise.all(
        files.map(async (file) => {
          const filepath = path.join(this.reportsDir, file);
          const stats = await fs.stat(filepath);

          return {
            filename: file,
            size: stats.size,
            createdAt: stats.birthtime,
            modifiedAt: stats.mtime,
            url: `/reports/${file}`
          };
        })
      );

      // Ordenar por data de modificação (mais recentes primeiro)
      reports.sort((a, b) => b.modifiedAt - a.modifiedAt);

      logger.info(`📋 ${reports.length} relatórios listados`);
      return reports;

    } catch (error) {
      logger.error('❌ Erro ao listar relatórios:', error);
      throw error;
    }
  }

  /**
   * Obter relatório por nome
   */
  async getReport(filename) {
    try {
      const filepath = path.join(this.reportsDir, filename);

      // Validar segurança (evitar path traversal)
      if (!filepath.startsWith(this.reportsDir)) {
        throw new Error('Acesso negado: caminho inválido');
      }

      const stats = await fs.stat(filepath);

      if (!stats.isFile()) {
        throw new Error('Arquivo não encontrado');
      }

      logger.info(`📥 Relatório acessado: ${filename}`);

      return {
        filename,
        filepath,
        size: stats.size,
        createdAt: stats.birthtime
      };

    } catch (error) {
      logger.error('❌ Erro ao obter relatório:', error);
      throw error;
    }
  }

  /**
   * Deletar relatório
   */
  async deleteReport(filename) {
    try {
      const filepath = path.join(this.reportsDir, filename);

      // Validar segurança
      if (!filepath.startsWith(this.reportsDir)) {
        throw new Error('Acesso negado: caminho inválido');
      }

      await fs.unlink(filepath);
      logger.info(`🗑️ Relatório deletado: ${filename}`);

      return { success: true, message: 'Relatório deletado com sucesso' };

    } catch (error) {
      logger.error('❌ Erro ao deletar relatório:', error);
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
      let totalSize = 0;

      for (const file of files) {
        const filepath = path.join(this.reportsDir, file);
        const stats = await fs.stat(filepath);
        const age = now - stats.mtimeMs;

        if (age > maxAge) {
          await fs.unlink(filepath);
          deletedCount++;
          totalSize += stats.size;
          logger.info(`🗑️ Deletado: ${file} (${(stats.size / 1024 / 1024).toFixed(2)} MB)`);
        }
      }

      logger.info(`✅ ${deletedCount} relatórios antigos deletados (${(totalSize / 1024 / 1024).toFixed(2)} MB liberados)`);
      return { deletedCount, totalSize };

    } catch (error) {
      logger.error('❌ Erro ao limpar relatórios antigos:', error);
      throw error;
    }
  }

  /**
   * Obter estatísticas de relatórios
   */
  async getReportStats() {
    try {
      const files = await fs.readdir(this.reportsDir);
      let totalSize = 0;
      let oldestFile = null;
      let newestFile = null;

      for (const file of files) {
        const filepath = path.join(this.reportsDir, file);
        const stats = await fs.stat(filepath);
        totalSize += stats.size;

        if (!oldestFile || stats.birthtime < oldestFile.birthtime) {
          oldestFile = { filename: file, birthtime: stats.birthtime };
        }

        if (!newestFile || stats.birthtime > newestFile.birthtime) {
          newestFile = { filename: file, birthtime: stats.birthtime };
        }
      }

      return {
        totalReports: files.length,
        totalSize: (totalSize / 1024 / 1024).toFixed(2) + ' MB',
        oldestReport: oldestFile?.filename || 'N/A',
        newestReport: newestFile?.filename || 'N/A'
      };

    } catch (error) {
      logger.error('❌ Erro ao obter estatísticas de relatórios:', error);
      throw error;
    }
  }
}

// Exportar instância
module.exports = new ReportWorker();

// Se executado diretamente
if (require.main === module) {
  const worker = new ReportWorker();

  console.log('✅ ReportWorker iniciado');
  console.log('📅 Agendamentos configurados:');
  console.log('  - Limpeza de relatórios: 2 AM diariamente');
  console.log('  - Relatório diário: 8 AM diariamente');
  console.log('  - Relatório semanal: 9 AM segundas-feiras');
  console.log('\n⏳ Aguardando agendamentos...');

  // Manter o processo rodando
  process.on('SIGINT', () => {
    console.log('\n👋 ReportWorker finalizado');
    process.exit(0);
  });
}