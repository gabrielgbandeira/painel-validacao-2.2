// backend/audit-worker.js (Worker de Auditoria)
const fs = require("fs/promises");
const path = require("path");
const db = require("./database.js"); 
const pool = db; 
const cron = require('node-cron');

const STAGING_DIR = path.join(__dirname, 'audit-staging');
const PROCESSED_DIR = path.join(__dirname, 'audit-processed');

const processAuditFile = async (fileName) => {
    // ... Lógica para ler o arquivo de log ...
    const filePath = path.join(STAGING_DIR, fileName);
    let rawContent;
    try {
        rawContent = await fs.readFile(filePath, 'utf-8');
        // Suponha que cada linha seja um log de autuação em formato JSON
        const logEntries = rawContent.split('\n').filter(line => line.trim() !== '');
        
        let successfulCount = 0;
        let failedLogs = [];
        
        for (const [index, entry] of logEntries.entries()) {
            let data;
            try {
                data = JSON.parse(entry);
                // --- SIMULAÇÃO DE VALIDAÇÃO (Ex: Checagem de Estrutura) ---
                if (!data.autuacao_id || !data.plate) {
                    throw new Error("Estrutura de dados incompleta.");
                }
                
                // Se o processamento real da API falhou, o log deve registrar isso.
                // Como não estamos chamando a API externa, vamos apenas registrar SUCESSO.
                await pool.query(
                    `INSERT INTO audit_autuations (filename, status, details, processed_by_user) VALUES ($1, $2, $3, $4)`, 
                    [fileName, 'SUCCESS', JSON.stringify({ entryIndex: index, data: data }), 'Audit Worker']
                );
                successfulCount++;
                
            } catch (validationError) {
                // Registro da Falha (Não Capturada)
                failedLogs.push({
                    entryIndex: index,
                    reason: validationError.message,
                    raw_data: entry,
                    filename: fileName
                });
                
                // Registrar a falha no DB
                await pool.query(
                    `INSERT INTO audit_autuations (filename, status, details, raw_data, processed_by_user) VALUES ($1, $2, $3, $4, $5)`,
                    [fileName, 'FAILURE', JSON.stringify({ entryIndex: index, reason: validationError.message }), entry, 'Audit Worker']
                );
            }
        }

        console.log(`[AUDIT] Arquivo ${fileName}: Sucesso: ${successfulCount}, Falhas: ${failedLogs.length}`);

        // Mover o arquivo para PROCESSED_DIR
        await fs.rename(filePath, path.join(PROCESSED_DIR, fileName));
        
    } catch (err) {
        console.error(`ERRO FATAL ao processar arquivo ${fileName}:`, err.message);
        // O arquivo permanece no STAGING para reprocessamento manual/futuro
    }
};

const runAudit = async () => {
    console.log(`[${new Date().toLocaleString()}] Iniciando worker de Auditoria de Autuações...`);
    
    await fs.mkdir(STAGING_DIR, { recursive: true });
    await fs.mkdir(PROCESSED_DIR, { recursive: true });
    
    const files = await fs.readdir(STAGING_DIR);
    
    for (const file of files) {
        if (file.endsWith('.log') || file.endsWith('.json')) {
            await processAuditFile(file);
        }
    }
};

// [Agendamento] Roda a cada 10 minutos
db.ready.then(() => {
    cron.schedule('*/10 * * * *', runAudit, { scheduled: true, timezone: "America/Sao_Paulo" });
    runAudit();
    console.log('Worker de Auditoria de Autuações configurado para rodar a cada 10 minutos.');
});