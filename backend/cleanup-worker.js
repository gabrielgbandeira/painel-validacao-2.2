// backend/cleanup-worker.js

/**
 * @file cleanup-worker.js
 * @description Worker responsável pela limpeza de registros e arquivos antigos no sistema.
 *              Executa em um cronograma definido, removendo evidências descartadas/rejeitadas
 *              e seus arquivos físicos, além de monitorar o espaço em disco e limpar diretórios vazios.
 *              Utiliza transações para garantir a integridade dos dados.
 */

// 1. Imports e Configurações
require('dotenv').config({ path: require('path').join(__dirname, '.env') });

const path = require('path');
const fs = require('fs').promises;
const cron = require('node-cron');
const { Pool } = require('pg');
const winston = require('winston');
const diskspace = require('diskspace'); // Necessário instalar: npm install diskspace

// 2. Constantes de Configuração
const RETENTION_DAYS = parseInt(process.env.CLEANUP_RETENTION_DAYS || '10', 10);
const IMAGE_BASE_PATH = process.env.IMAGE_BASE_PATH || path.join(__dirname, '..', 'images');
const CLEANUP_SCHEDULE_CRON = process.env.CLEANUP_SCHEDULE || '0 3 * * *'; // Padrão: 03:00 AM diariamente
const BATCH_SIZE = parseInt(process.env.CLEANUP_BATCH_SIZE || '1000', 10); // Processar em lotes
const DISK_SPACE_WARNING_THRESHOLD = parseInt(process.env.DISK_SPACE_WARNING_THRESHOLD || '85', 10); // % de uso do disco para alerta

// Configuração do Logger Winston
const logger = winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.json()
    ),
    transports: [
        new winston.transports.File({ filename: path.join(__dirname, 'logs', 'cleanup-error.log'), level: 'error' }),
        new winston.transports.File({ filename: path.join(__dirname, 'logs', 'cleanup-combined.log') }),
        new winston.transports.Console({
            format: winston.format.combine(
                winston.format.colorize(),
                winston.format.simple()
            )
        })
    ],
    exceptionHandlers: [
        new winston.transports.File({ filename: path.join(__dirname, 'logs', 'cleanup-exceptions.log') })
    ],
    rejectionHandlers: [
        new winston.transports.File({ filename: path.join(__dirname, 'logs', 'cleanup-rejections.log') })
    ]
});

// 3. Configuração do Pool PostgreSQL
const pool = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_DATABASE,
    password: process.env.DB_PASSWORD,
    port: process.env.DB_PORT,
    max: 10, // Max number of clients in the pool
    idleTimeoutMillis: 30000, // How long a client is allowed to remain idle before being closed
    connectionTimeoutMillis: 2000, // How long to wait for a client to become available
});

pool.on('error', (err, client) => {
    logger.error('Erro inesperado no cliente PostgreSQL:', err);
});

// Testar conexão com o banco de dados
async function testDbConnection() {
    try {
        const client = await pool.connect();
        await client.query('SELECT 1');
        client.release();
        logger.info('Conexão com o banco de dados estabelecida com sucesso.');
        return true;
    } catch (error) {
        logger.error('Falha ao conectar ao banco de dados:', error.message);
        return false;
    }
}

// 5. Função de Deleção de Arquivos Físicos
/**
 * Deleta uma lista de arquivos físicos do sistema de arquivos.
 * @param {Array<string>} filePaths - Array de caminhos completos dos arquivos a serem deletados.
 * @returns {Promise<{deleted: number, failed: number}>} - Contagem de arquivos deletados e falhos.
 */
async function deletePhysicalFiles(filePaths) {
    let deletedCount = 0;
    let failedCount = 0;
    for (const filePath of filePaths) {
        try {
            await fs.unlink(filePath);
            logger.debug(`Arquivo deletado: ${filePath}`);
            deletedCount++;
        } catch (err) {
            if (err.code === 'ENOENT') {
                logger.warn(`Arquivo não encontrado (já deletado ou caminho incorreto): ${filePath}`);
            } else {
                logger.error(`Falha ao deletar arquivo ${filePath}: ${err.message}`);
                failedCount++;
            }
        }
    }
    return { deleted: deletedCount, failed: failedCount };
}

// 4. Função de Limpeza com Transações
/**
 * Limpa registros antigos de evidências e suas infrações associadas,
 * movendo os arquivos físicos para a lixeira ou deletando-os.
 * Utiliza transações para garantir a atomicidade das operações no DB.
 * @returns {Promise<number>} - Número de registros de evidências deletados.
 */
async function cleanupOldRecords() {
    let client;
    let deletedRecordsCount = 0;
    let deletedFilesCount = 0;
    let failedFilesCount = 0;

    try {
        client = await pool.connect();
        await client.query('BEGIN'); // Iniciar Transação

        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - RETENTION_DAYS);
        logger.info(`Iniciando limpeza de registros mais antigos que: ${cutoffDate.toISOString()}`);

        let offset = 0;
        let hasMoreRecords = true;

        while (hasMoreRecords) {
            // 1. Encontrar registros antigos (status Descartada ou Rejeitada) em lotes
            const oldRecordsResult = await client.query(
                `SELECT id, image_filename, status
                 FROM evidences
                 WHERE status IN ('Descartada', 'Rejeitada')
                 AND validated_at < $1
                 ORDER BY validated_at ASC
                 LIMIT $2 OFFSET $3`,
                [cutoffDate, BATCH_SIZE, offset]
            );

            const oldRecords = oldRecordsResult.rows;
            if (oldRecords.length === 0) {
                hasMoreRecords = false;
                break;
            }

            logger.info(`Encontrados ${oldRecords.length} registros antigos no lote (offset: ${offset}).`);

            const evidenceIds = oldRecords.map(r => r.id);
            const filePathsToDelete = oldRecords.map(r => {
                const subDir = r.status === 'Descartada' ? 'nao_validadas' : 'nao_validadas'; // Ambos vão para nao_validadas
                return path.join(IMAGE_BASE_PATH, subDir, path.basename(r.image_filename));
            });

            // 2. Deletar registros de autuadas_infractions (FK constraint)
            if (evidenceIds.length > 0) {
                await client.query(
                    `DELETE FROM autuadas_infractions
                     WHERE evidence_id = ANY($1::int[])`,
                    [evidenceIds]
                );
                logger.debug(`Deletadas infrações associadas a ${evidenceIds.length} evidências.`);
            }

            // 3. Deletar registros de evidences
            if (evidenceIds.length > 0) {
                const deleteEvidencesResult = await client.query(
                    `DELETE FROM evidences
                     WHERE id = ANY($1::int[])
                     RETURNING id`,
                    [evidenceIds]
                );
                deletedRecordsCount += deleteEvidencesResult.rowCount;
                logger.debug(`Deletadas ${deleteEvidencesResult.rowCount} evidências do DB.`);
            }

            // 4. Commit Transação (IMPORTANTE: só depois deletar files)
            await client.query('COMMIT');
            logger.info(`Transação de DB para ${oldRecords.length} registros concluída. Iniciando deleção de arquivos.`);

            // 5. Deletar arquivos físicos (APENAS após commit bem-sucedido)
            const fileDeletionResult = await deletePhysicalFiles(filePathsToDelete);
            deletedFilesCount += fileDeletionResult.deleted;
            failedFilesCount += fileDeletionResult.failed;

            // Reiniciar transação para o próximo lote
            await client.query('BEGIN');
            offset += BATCH_SIZE; // Avançar para o próximo lote
        }

        await client.query('COMMIT'); // Commit final para garantir que não há transação pendente
        logger.info(`Limpeza de registros concluída. Total de evidências deletadas: ${deletedRecordsCount}.`);
        logger.info(`Total de arquivos físicos deletados: ${deletedFilesCount}. Falhas: ${failedFilesCount}.`);
        return deletedRecordsCount;

    } catch (error) {
        if (client) {
            await client.query('ROLLBACK'); // Rollback em caso de erro
            logger.error('Transação de limpeza revertida devido a erro:', error.message);
        }
        logger.error('Erro crítico durante a limpeza de registros:', error);
        throw error; // Re-lançar para ser capturado pelo agendador
    } finally {
        if (client) {
            client.release();
        }
    }
}

// 6. Função de Verificação de Espaço em Disco
/**
 * Verifica o espaço livre em disco do diretório base das imagens.
 * Alerta se o uso exceder um limite configurável.
 * @returns {Promise<void>}
 */
async function checkDiskSpace() {
    return new Promise((resolve) => {
        diskspace.check(IMAGE_BASE_PATH, (err, result) => {
            if (err) {
                logger.error(`Falha ao verificar espaço em disco para ${IMAGE_BASE_PATH}: ${err.message}`);
                return resolve();
            }

            const percentUsed = ((result.used / result.total) * 100).toFixed(2);
            const availableGB = (result.available / (1024 * 1024 * 1024)).toFixed(2);
            const totalGB = (result.total / (1024 * 1024 * 1024)).toFixed(2);

            logger.info(`Espaço em disco para ${IMAGE_BASE_PATH}: ${percentUsed}% usado (${availableGB} GB livres de ${totalGB} GB).`);

            if (percentUsed > DISK_SPACE_WARNING_THRESHOLD) {
                logger.warn(`ALERTA: O uso do disco (${percentUsed}%) excedeu o limite de ${DISK_SPACE_WARNING_THRESHOLD}%!`);
            }
            resolve();
        });
    });
}

// 7. Função de Limpeza de Diretórios Vazios
/**
 * Limpa diretórios de imagens que se tornaram vazios após a deleção de arquivos.
 * @returns {Promise<number>} - Número de diretórios vazios removidos.
 */
async function cleanupEmptyDirectories() {
    const imageSubDirs = ['nao_validadas']; // Diretórios que podem ficar vazios
    let removedDirsCount = 0;

    for (const subDir of imageSubDirs) {
        const dirPath = path.join(IMAGE_BASE_PATH, subDir);
        try {
            const files = await fs.readdir(dirPath);
            if (files.length === 0) {
                await fs.rmdir(dirPath); // fs.rmdir é para diretórios vazios, ou fs.rm com recursive: true para Node 14+
                logger.info(`Diretório vazio removido: ${dirPath}`);
                removedDirsCount++;
            }
        } catch (err) {
            if (err.code === 'ENOENT') {
                logger.debug(`Diretório não encontrado, ignorando: ${dirPath}`);
            } else {
                logger.error(`Falha ao limpar diretório vazio ${dirPath}: ${err.message}`);
            }
        }
    }
    return removedDirsCount;
}

// 8. Função Principal do Worker
/**
 * Orquestra todas as tarefas de limpeza: verifica disco, limpa registros e diretórios.
 * @returns {Promise<void>}
 */
async function runCleanup() {
    logger.info('Iniciando ciclo de limpeza do worker...');
    const startTime = process.hrtime.bigint();

    try {
        await checkDiskSpace();
        const deletedRecords = await cleanupOldRecords();
        const removedDirs = await cleanupEmptyDirectories();

        const endTime = process.hrtime.bigint();
        const durationMs = Number(endTime - startTime) / 1_000_000;

        logger.info(`Ciclo de limpeza concluído em ${durationMs.toFixed(2)} ms.`);
        logger.info(`Resumo: ${deletedRecords} registros deletados, ${removedDirs} diretórios vazios removidos.`);
    } catch (error) {
        logger.error('Erro fatal no ciclo de limpeza:', error);
    }
}

// 9. Agendamento com node-cron
/**
 * Inicia o agendador de limpeza.
 */
function startCleanupWorker() {
    logger.info(`Worker de limpeza agendado para executar: "${CLEANUP_SCHEDULE_CRON}"`);

    // Executar uma vez na inicialização para garantir que não há lixo antigo
    runCleanup().then(() => {
        logger.info('Primeira execução do worker de limpeza concluída.');
    }).catch(err => {
        logger.error('Erro na primeira execução do worker de limpeza:', err);
    });

    cron.schedule(CLEANUP_SCHEDULE_CRON, async () => {
        logger.info('Executando tarefa agendada de limpeza...');
        await runCleanup();
    }, {
        scheduled: true,
        timezone: process.env.TZ || 'America/Sao_Paulo' // Define o fuso horário para o cron
    });
}

// 11. Graceful Shutdown
process.on('SIGTERM', async () => {
    logger.info('Sinal SIGTERM recebido. Iniciando graceful shutdown do worker de limpeza...');
    // Aqui você pode adicionar lógica para esperar tarefas em andamento
    await pool.end(); // Fechar conexões do pool
    logger.info('Conexões do banco de dados fechadas. Worker de limpeza encerrado.');
    process.exit(0);
});

process.on('SIGINT', async () => {
    logger.info('Sinal SIGINT recebido. Iniciando graceful shutdown do worker de limpeza...');
    await pool.end(); // Fechar conexões do pool
    logger.info('Conexões do banco de dados fechadas. Worker de limpeza encerrado.');
    process.exit(0);
});

// Exportar a função para iniciar o worker
module.exports = { startCleanupWorker, runCleanup };

// Iniciar o worker se este arquivo for executado diretamente
if (require.main === module) {
    testDbConnection().then(connected => {
        if (connected) {
            startCleanupWorker();
        } else {
            logger.error('Não foi possível iniciar o worker de limpeza devido a falha na conexão com o DB.');
            process.exit(1);
        }
    });
}