/**
 * backend/routes/health.js
 * Rota para verificar a saúde do sistema.
 * Inclui checks para banco de dados, disco, memória e acesso a diretórios.
 */

const express = require('express');
const router = express.Router();
const { pool } = require('../database');
const os = require('os');
const fs = require('fs').promises;
const diskspace = require('diskspace'); // Necessário instalar: npm install diskspace
const { logger } = require('../middleware/auditLogger');

// Caminho base para os diretórios de imagens
const IMAGE_BASE_PATH = process.env.IMAGE_BASE_PATH || '/var/www/painel-validacao/images';

router.get('/', async (req, res) => {
  const health = {
    status: 'healthy',
    timestamp: new Date().toISOString(),
    checks: {}
  };

  try {
    // 1. Verificação de Conectividade com o Banco de Dados
    const dbStart = Date.now();
    await pool.query('SELECT 1');
    health.checks.database = {
      status: 'ok',
      latency_ms: Date.now() - dbStart
    };
  } catch (error) {
    health.status = 'unhealthy';
    health.checks.database = {
      status: 'error',
      message: error.message
    };
    logger.error(`Health Check: Erro no DB: ${error.message}`);
  }

  try {
    // 2. Verificação de Espaço em Disco (para o diretório raiz do sistema)
    const diskUsage = await new Promise((resolve, reject) => {
      diskspace.check('/', (err, result) => {
        if (err) return reject(err);
        const percentUsed = ((result.used / result.total) * 100).toFixed(2);
        const availableGB = (result.available / (1024 * 1024 * 1024)).toFixed(2);
        resolve({ percentUsed: parseFloat(percentUsed), availableGB: parseFloat(availableGB) });
      });
    });

    health.checks.disk = {
      status: diskUsage.percentUsed > 85 ? 'warning' : 'ok', // Alerta se > 85% usado
      percentUsed: diskUsage.percentUsed,
      availableGB: diskUsage.availableGB
    };
    if (health.checks.disk.status === 'warning') {
      logger.warn(`Health Check: Espaço em disco baixo: ${diskUsage.percentUsed}% usado`);
    }

  } catch (error) {
    health.status = 'unhealthy';
    health.checks.disk = {
      status: 'error',
      message: error.message
    };
    logger.error(`Health Check: Erro no disco: ${error.message}`);
  }

  try {
    // 3. Verificação de Uso de Memória (do processo Node.js)
    const memUsage = process.memoryUsage();
    const totalMemory = os.totalmem();
    const freeMemory = os.freemem();
    const usedMemoryPercent = ((totalMemory - freeMemory) / totalMemory * 100).toFixed(2);

    health.checks.memory = {
      status: memUsage.heapUsed / memUsage.heapTotal > 0.9 ? 'warning' : 'ok', // Alerta se heap > 90%
      heapUsedMB: Math.round(memUsage.heapUsed / (1024 * 1024)),
      heapTotalMB: Math.round(memUsage.heapTotal / (1024 * 1024)),
      systemUsedMemoryPercent: parseFloat(usedMemoryPercent)
    };
    if (health.checks.memory.status === 'warning') {
      logger.warn(`Health Check: Memória do processo Node.js alta: ${health.checks.memory.heapUsedMB}MB usado`);
    }
  } catch (error) {
    health.status = 'unhealthy';
    health.checks.memory = {
      status: 'error',
      message: error.message
    };
    logger.error(`Health Check: Erro na memória: ${error.message}`);
  }

  try {
    // 4. Verificação de Acesso ao Sistema de Arquivos (diretórios de imagens)
    const imageDirs = ['inbox', '1_novas_imagens', '2_validadas', 'nao_validadas'];
    const dirChecks = {};
    for (const dir of imageDirs) {
      const fullPath = `${IMAGE_BASE_PATH}/${dir}`;
      try {
        await fs.access(fullPath, fs.constants.R_OK | fs.constants.W_OK); // Leitura e Escrita
        dirChecks[dir] = 'ok';
      } catch (err) {
        dirChecks[dir] = 'error';
        health.status = 'unhealthy';
        logger.error(`Health Check: Erro de acesso ao diretório ${fullPath}: ${err.message}`);
      }
    }
    health.checks.fileSystem = {
      status: Object.values(dirChecks).includes('error') ? 'error' : 'ok',
      imageDirectories: dirChecks
    };
  } catch (error) {
    health.status = 'unhealthy';
    health.checks.fileSystem = {
      status: 'error',
      message: error.message
    };
    logger.error(`Health Check: Erro geral no sistema de arquivos: ${error.message}`);
  }


  // Determinar status geral
  const hasErrors = Object.values(health.checks).some(c => c.status === 'error');
  const hasWarnings = Object.values(health.checks).some(c => c.status === 'warning');

  if (hasErrors) {
    health.status = 'unhealthy';
    res.status(503).json(health);
  } else if (hasWarnings) {
    health.status = 'degraded';
    res.status(200).json(health); // 200 OK, mas com status degradado
  } else {
    res.status(200).json(health);
  }
});

module.exports = router;