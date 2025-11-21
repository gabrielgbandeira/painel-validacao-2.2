// backend/ftp-worker.js (V2.0 - Modo INBOX Local)
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const db = require("./database.js"); 
const pool = db;
const cron = require('node-cron');
require("dotenv").config({ path: path.join(__dirname, '.env') });

// [MUDANÇA V2.0] Definir o diretório de INBOX local para monitoramento
const INBOX_PATH = path.join(__dirname, "images", "inbox"); 
const localImagesPath = path.join(__dirname, "images", "1_novas_imagens");

async function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

// [NOVA FUNÇÃO V2.0] Gerencia o registro de câmeras e notifica novo ID
async function checkAndInsertCamera(cameraId) {
    const checkSql = `SELECT id FROM cameras WHERE camera_id = $1`;
    const checkResult = await pool.query(checkSql, [cameraId]);
    
    if (checkResult.rows.length === 0) {
        // Nova câmera detectada, insere com status 'Endereço Pendente'
        const insertSql = `INSERT INTO cameras (camera_id, status) VALUES ($1, $2)`;
        await pool.query(insertSql, [cameraId, 'Endereço Pendente']);
        console.log(`[ALERTA ADMIN] Nova câmera '${cameraId}' detectada. Endereço pendente de cadastro.`);
    } else {
        // Atualiza o last_seen para rastrear atividade
        const updateSql = `UPDATE cameras SET last_seen = NOW() WHERE camera_id = $1`;
        await pool.query(updateSql, [cameraId]);
    }
}

async function syncImages(retryCount = 3) {
    console.log(`[${new Date().toLocaleString('pt-BR')}] Iniciando sincronização de INBOX local...`);

    try {
        // Garante que as pastas de INBOX e de destino existam
        await fs.mkdir(INBOX_PATH, { recursive: true });
        await fs.mkdir(localImagesPath, { recursive: true });
        
        // 1. Listar arquivos na INBOX
        let inboxFiles = await fs.readdir(INBOX_PATH, { withFileTypes: true });
        inboxFiles = inboxFiles.filter(dirent => dirent.isFile && (dirent.name.toLowerCase().endsWith(".jpg") || dirent.name.toLowerCase().endsWith(".png")));

        if (inboxFiles.length === 0) {
            console.log("Nenhuma imagem nova na INBOX local para processar.");
            return;
        }

        console.log(`Encontradas ${inboxFiles.length} imagens na INBOX.`);
        let successCount = 0;

        for (const dirent of inboxFiles) {
            const fileName = dirent.name;
            const fullInboxPath = path.join(INBOX_PATH, fileName);
            
            // Tentativa de extrair camera_id do nome do arquivo 
            // Assume que o CAMERA ID é a primeira parte separada por '_'.
            const parts = fileName.split('_');
            const cameraId = parts.length > 0 ? parts[0] : 'UNKNOWN'; 

            // 2. [V2.0] Rastreabilidade da Câmera: Verifica/Insere na tabela 'cameras'
            await checkAndInsertCamera(cameraId);

            // 3. Mover e Inserir no DB (Simulação de Download)
            const fileExtension = path.extname(fileName);
            const timestamp = new Date(); 
            const formattedTimestamp = timestamp.toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const newFilename = `${cameraId}_${formattedTimestamp}_${crypto.randomUUID()}${fileExtension}`;
            
            const localFile = path.join(localImagesPath, newFilename);
            const relativePath = path.posix.join('1_novas_imagens', newFilename);
            
            try {
                // Simula o download: move o arquivo da INBOX para a pasta de Novas Imagens
                await fs.rename(fullInboxPath, localFile);

                const sql = "INSERT INTO evidences (image_filename, original_filepath, capture_timestamp, status, camera_id) VALUES ($1, $2, $3, $4, $5)";
                await pool.query(sql, [relativePath, fullInboxPath, timestamp, "Pendente", cameraId]);
                
                console.log(`[SUCESSO] Imagem de '${cameraId}' (${fileName}) sincronizada como ${newFilename}.`);
                successCount++;
            } catch (dbErr) {
                 console.error(`ERRO ao inserir ${newFilename} na base de dados:`, dbErr);
                 // Tenta reverter o movimento, se possível, voltando para a INBOX.
                 await fs.rename(localFile, fullInboxPath).catch(() => {
                     console.warn(`[ERRO CRÍTICO] Falha ao reverter o arquivo ${newFilename} para a INBOX. Arquivo pode estar perdido.`);
                 });
            }
        }
        console.log(`Sincronização finalizada. ${successCount} novas imagens processadas.`);

    } catch (err) {
        console.error("ERRO GERAL no processo de sincronização local:", err);
        if (retryCount > 0) {
            console.log(`A tentar novamente em 30 segundos... (${retryCount - 1} restantes)`);
            // await sleep(30000);
            // return syncImages(retryCount - 1); 
        }
    } 
}

// Inicialização do Worker
db.ready.then(() => {
    console.log('Database está pronto, iniciando o FTP worker (Modo INBOX Local V2.0).');
    // Rodar a cada hora (Mantenha o agendamento da V1.7)
    cron.schedule('0 * * * *', () => syncImages(), { scheduled: true, timezone: "America/Sao_Paulo" });

    console.log('Agendador do FTP Worker (INBOX Local) configurado para rodar a cada hora.');
    syncImages(); // Executa imediatamente ao iniciar
}).catch(err => {
    console.error("FTP-worker não pôde iniciar:", err);
});