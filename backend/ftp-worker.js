/**
 * ftp-worker.js
 *
 * Este worker é responsável por:
 * 1. Conectar-se a um servidor FTP (ou SFTP) configurado.
 * 2. Baixar novas imagens de câmeras do diretório remoto.
 * 3. Validar o formato das imagens.
 * 4. Mover as imagens baixadas para um diretório local temporário (INBOX).
 * 5. Processar cada imagem:
 *    - Extrair o ID da câmera do nome do arquivo.
 *    - Verificar se a câmera existe no banco de dados; se não, registrá-la.
 *    - Mover a imagem do INBOX para o diretório de novas imagens (1_novas_imagens).
 *    - Registrar a evidência no banco de dados com status 'Pendente'.
 * 6. Utilizar transações de banco de dados para garantir a atomicidade das operações.
 * 7. Agendar a execução periódica via node-cron.
 * 8. Implementar retry logic para conexão FTP e downloads.
 * 9. Fornecer logging estruturado para monitoramento e depuração.
 * 10. Gerenciar o graceful shutdown para evitar perda de dados.
 */

const path = require('path');
const fs = require('fs').promises;
const cron = require('node-cron');
const ftp = require('basic-ftp'); // Usando basic-ftp para FTP. Para SFTP, usaria 'ssh2-sftp-client'.
const { Pool } = require('pg'); // Importa Pool diretamente para evitar dependência circular com database.js
const winston = require('winston');

// Carregar variáveis de ambiente
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

// --- Configuração do Logger ---
const logger = winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    format: winston.format.combine(
        winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        winston.format.json()
    ),
    transports: [
        new winston.transports.Console({
            format: winston.format.combine(
                winston.format.colorize(),
                winston.format.simple()
            )
        }),
        new winston.transports.File({ filename: path.resolve(__dirname, '../logs/ftp-worker-error.log'), level: 'error' }),
        new winston.transports.File({ filename: path.resolve(__dirname, '../logs/ftp-worker-combined.log') })
    ]
});

// --- Constantes de Configuração ---
const FTP_HOST = process.env.FTP_HOST;
const FTP_USER = process.env.FTP_USER;
const FTP_PASSWORD = process.env.FTP_PASSWORD;
const FTP_PORT = parseInt(process.env.FTP_PORT || '21', 10);
const FTP_REMOTE_PATH = process.env.FTP_REMOTE_PATH || '/images/inbox/';
const FTP_ENABLED = process.env.FTP_ENABLED === 'true';

const IMAGE_BASE_PATH = path.resolve(__dirname, '../images');
const INBOX_DIR = path.join(IMAGE_BASE_PATH, 'inbox'); // Diretório temporário para download
const NEW_IMAGES_DIR = path.join(IMAGE_BASE_PATH, '1_novas_imagens'); // Diretório para imagens processadas

const RETRY_ATTEMPTS = parseInt(process.env.FTP_RETRY_ATTEMPTS || '5', 10);
const RETRY_DELAY_MS = parseInt(process.env.FTP_RETRY_DELAY_MS || '5000', 10); // 5 segundos
const SCAN_INTERVAL_CRON = process.env.FTP_SCAN_INTERVAL_CRON || '*/5 * * * *'; // A cada 5 minutos

const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif'];

// --- Configuração do Pool de Conexões PostgreSQL ---
const pool = new Pool({
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_DATABASE,
    password: process.env.DB_PASSWORD,
    port: parseInt(process.env.DB_PORT || '5432', 10),
    max: parseInt(process.env.DB_POOL_MAX || '10', 10),
    idleTimeoutMillis: parseInt(process.env.DB_POOL_IDLE_TIMEOUT || '30000', 10),
    connectionTimeoutMillis: parseInt(process.env.DB_POOL_CONNECTION_TIMEOUT || '2000', 10),
});

pool.on('error', (err, client) => {
    logger.error('Erro inesperado no pool do PostgreSQL:', { error: err.message, stack: err.stack });
});

// --- Função de Conexão FTP com Retry Logic ---
async function connectFTP() {
    const client = new ftp.Client();
    client.ftp.verbose = false; // Desabilita logs verbosos do basic-ftp
    for (let i = 0; i < RETRY_ATTEMPTS; i++) {
        try {
            logger.info(`Tentando conectar ao FTP em ${FTP_HOST}:${FTP_PORT} (Tentativa ${i + 1}/${RETRY_ATTEMPTS})...`);
            await client.access({
                host: FTP_HOST,
                user: FTP_USER,
                password: FTP_PASSWORD,
                port: FTP_PORT,
                secure: false // Use 'true' para FTPS explícito, 'implicit' para FTPS implícito
            });
            logger.info('Conexão FTP estabelecida com sucesso.');
            return client;
        } catch (err) {
            logger.error(`Falha na conexão FTP (Tentativa ${i + 1}/${RETRY_ATTEMPTS}):`, { error: err.message });
            if (i < RETRY_ATTEMPTS - 1) {
                await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS));
            }
        }
    }
    throw new Error('Não foi possível conectar ao servidor FTP após várias tentativas.');
}

// --- Função de Download de Imagens ---
async function downloadImages(ftpClient) {
    const downloadedFiles = [];
    try {
        await fs.mkdir(INBOX_DIR, { recursive: true }); // Garante que o diretório INBOX existe

        logger.info(`Listando arquivos em ${FTP_REMOTE_PATH}...`);
        const list = await ftpClient.list(FTP_REMOTE_PATH);
        const imageFiles = list.filter(item =>
            item.type === 1 && ALLOWED_EXTENSIONS.includes(path.extname(item.name).toLowerCase())
        );

        if (imageFiles.length === 0) {
            logger.info('Nenhuma nova imagem encontrada no diretório FTP remoto.');
            return downloadedFiles;
        }

        logger.info(`Encontradas ${imageFiles.length} imagens para download.`);

        for (const file of imageFiles) {
            const localPath = path.join(INBOX_DIR, file.name);
            try {
                logger.info(`Baixando ${file.name} para ${localPath}...`);
                await ftpClient.downloadTo(localPath, `${FTP_REMOTE_PATH}${file.name}`);
                logger.info(`Download de ${file.name} concluído.`);

                // Verificar se o arquivo foi baixado corretamente (tamanho)
                const stats = await fs.stat(localPath);
                if (stats.size === 0) {
                    throw new Error(`Arquivo ${file.name} baixado com 0 bytes. Ignorando.`);
                }

                downloadedFiles.push(localPath);

                // Opcional: Remover arquivo do FTP após download bem-sucedido
                // await ftpClient.remove(`${FTP_REMOTE_PATH}${file.name}`);
                // logger.info(`Arquivo ${file.name} removido do FTP.`);

            } catch (downloadErr) {
                logger.error(`Falha ao baixar ou processar ${file.name}:`, { error: downloadErr.message, filename: file.name });
                // Tenta remover o arquivo local incompleto
                try { await fs.unlink(localPath); } catch (e) { /* ignore */ }
            }
        }
    } catch (err) {
        logger.error('Erro ao listar ou baixar arquivos do FTP:', { error: err.message, stack: err.stack });
    }
    return downloadedFiles;
}

// --- Função de Ingestion (Processamento de Imagem) ---
async function ingestImage(localFilePath) {
    const client = await pool.connect();
    let camera_id = 'UNKNOWN'; // Default para câmeras não identificadas
    const filename = path.basename(localFilePath);
    let newImageDbPath = ''; // Caminho da imagem no DB

    try {
        await client.query('BEGIN');

        // 1. Extrair camera_id do nome do arquivo (ex: CAM001_timestamp.jpg)
        const match = filename.match(/^([A-Z0-9]+)_/);
        if (match && match[1]) {
            camera_id = match[1];
        } else {
            logger.warn(`Não foi possível extrair camera_id do arquivo ${filename}. Usando 'UNKNOWN'.`);
        }

        // 2. Verificar/Criar Câmera no DB
        let cameraResult = await client.query('SELECT id FROM cameras WHERE camera_id = $1', [camera_id]);
        if (cameraResult.rows.length === 0) {
            logger.info(`Câmera ${camera_id} não encontrada. Registrando nova câmera.`);
            await client.query(
                'INSERT INTO cameras (camera_id, address, status, last_seen) VALUES ($1, $2, $3, NOW())',
                [camera_id, `Endereço Padrão para ${camera_id}`, 'Ativo']
            );
        } else {
            // Atualiza last_seen para câmeras existentes
            await client.query('UPDATE cameras SET last_seen = NOW() WHERE camera_id = $1', [camera_id]);
        }

        // 3. Mover arquivo para o diretório de novas imagens
        await fs.mkdir(NEW_IMAGES_DIR, { recursive: true });
        const newLocalPath = path.join(NEW_IMAGES_DIR, filename);
        await fs.rename(localFilePath, newLocalPath);
        newImageDbPath = path.posix.join(path.basename(NEW_IMAGES_DIR), filename); // Caminho relativo para o DB

        // 4. Inserir registro em evidences
        await client.query(
            `INSERT INTO evidences (image_filename, capture_timestamp, status, camera_id)
             VALUES ($1, NOW(), $2, $3)`,
            [newImageDbPath, 'Pendente', camera_id]
        );

        await client.query('COMMIT');
        logger.info(`Imagem ${filename} ingerida e registrada com sucesso.`, { camera_id, newImageDbPath });
        return true; // Sucesso
    } catch (err) {
        await client.query('ROLLBACK');
        logger.error(`Falha na ingestão da imagem ${filename}. Rollback realizado.`, {
            filename,
            camera_id,
            error: err.message,
            stack: err.stack
        });
        // Tenta mover o arquivo de volta para INBOX ou para um diretório de erros para inspeção manual
        try {
            const errorDir = path.join(IMAGE_BASE_PATH, 'ingestion_errors');
            await fs.mkdir(errorDir, { recursive: true });
            await fs.rename(localFilePath, path.join(errorDir, filename));
            logger.warn(`Arquivo ${filename} movido para ${errorDir} após falha na ingestão.`);
        } catch (moveErr) {
            logger.error(`Falha ao mover ${filename} para diretório de erros: ${moveErr.message}`);
        }
        return false; // Falha
    } finally {
        client.release();
    }
}

// --- Função Principal do Worker ---
let isRunning = false; // Flag para evitar execuções concorrentes
async function runWorker() {
    if (!FTP_ENABLED) {
        logger.info('FTP Worker desabilitado via variável de ambiente FTP_ENABLED.');
        return;
    }

    if (isRunning) {
        logger.warn('FTP Worker já está em execução. Pulando esta rodada.');
        return;
    }

    isRunning = true;
    logger.info('Iniciando ciclo do FTP Worker...');
    let ftpClient = null;
    let downloadedFiles = [];

    try {
        ftpClient = await connectFTP();
        downloadedFiles = await downloadImages(ftpClient);

        if (downloadedFiles.length > 0) {
            logger.info(`Iniciando ingestão de ${downloadedFiles.length} arquivos...`);
            for (const filePath of downloadedFiles) {
                await ingestImage(filePath); // Ingestão individual com transação
            }
            logger.info('Ciclo de ingestão concluído.');
        } else {
            logger.info('Nenhum arquivo para ingerir neste ciclo.');
        }

    } catch (err) {
        logger.error('Erro crítico no ciclo do FTP Worker:', { error: err.message, stack: err.stack });
    } finally {
        if (ftpClient) {
            try {
                ftpClient.close();
                logger.info('Conexão FTP encerrada.');
            } catch (closeErr) {
                logger.error('Erro ao fechar conexão FTP:', { error: closeErr.message });
            }
        }
        isRunning = false;
        logger.info('Ciclo do FTP Worker finalizado.');
    }
}

// --- Agendamento com node-cron ---
let scheduledTask = null;
function startFtpWorker() {
    if (!FTP_ENABLED) {
        logger.info('FTP Worker desabilitado. Não será agendado.');
        return;
    }

    logger.info(`Agendando FTP Worker para rodar a cada ${SCAN_INTERVAL_CRON}`);
    scheduledTask = cron.schedule(SCAN_INTERVAL_CRON, async () => {
        try {
            await runWorker();
        } catch (err) {
            logger.error('Erro não capturado na tarefa agendada do FTP Worker:', { error: err.message, stack: err.stack });
        }
    }, {
        scheduled: true,
        timezone: process.env.TZ || 'America/Sao_Paulo' // Define o fuso horário para o cron
    });

    // Executa uma vez na inicialização
    runWorker();
}

// --- Graceful Shutdown ---
function stopFtpWorker() {
    logger.info('Recebido sinal de término. Iniciando graceful shutdown do FTP Worker...');
    if (scheduledTask) {
        scheduledTask.stop();
        logger.info('Tarefa agendada do FTP Worker parada.');
    }
    pool.end(() => {
        logger.info('Pool de conexões PostgreSQL encerrado.');
        logger.info('FTP Worker encerrado com sucesso.');
        process.exit(0);
    });
}

process.on('SIGTERM', stopFtpWorker);
process.on('SIGINT', stopFtpWorker);

// Inicia o worker
startFtpWorker();

// Exporta para testes ou para ser iniciado por outro módulo (ex: server.js)
module.exports = { startFtpWorker, stopFtpWorker, runWorker };