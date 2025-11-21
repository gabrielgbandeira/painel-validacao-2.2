// backend/cleanup-worker.js
const db = require('./database.js'); // [MUDANÇA]
const pool = db; // [MUDANÇA]
const path = require('path');
const cron = require('node-cron');
const fs = require('fs/promises');

require('dotenv').config({ path: path.join(__dirname, '.env') }); 

const IMAGES_BASE_DIR = path.join(__dirname, 'images');

const runCleanup = async () => {
    console.log(`[${new Date().toLocaleString('pt-BR')}] Executando Robô de Limpeza Automática...`);
    
    let client;
    try {
        client = await pool.query('BEGIN'); 

        // 1. Encontra imagens Descartadas/Rejeitadas com mais de 10 dias
        const discardedSql = `
            SELECT id, image_filename FROM evidences 
            WHERE 
                (status = 'Descartada' OR status = 'Rejeitada' OR status = 'placa_mal_conservada' OR status = 'sem_placa' OR status = 'placa_ilegal' OR status = 'invalida') 
            AND 
                created_at < NOW() - INTERVAL '10 days'
        `;
        
        // 2. Encontra imagens Processadas (Autuadas ou Validadas) com mais de 60 dias
        const processedSql = `
            SELECT id, image_filename FROM evidences 
            WHERE 
                (status = 'Autuada' OR status = 'Validada') 
            AND 
                created_at < NOW() - INTERVAL '60 days'
        `;

        const [discardedResult, processedResult] = await Promise.all([
            pool.query(discardedSql),
            pool.query(processedSql)
        ]);

        const filesToDelete = [
            ...discardedResult.rows,
            ...processedResult.rows
        ];

        if (filesToDelete.length === 0) {
            console.log("Limpeza concluída. Nenhum arquivo antigo encontrado.");
            await pool.query('COMMIT'); 
            return;
        }

        console.log(`Encontrados ${filesToDelete.length} arquivos para apagar.`);

        const deletedIds = [];
        let deletedFilesCount = 0;

        for (const file of filesToDelete) {
            const fullPath = path.join(IMAGES_BASE_DIR, file.image_filename);
            
            try {
                await fs.unlink(fullPath); 
                deletedIds.push(file.id);
                deletedFilesCount++;
            } catch (err) {
                if (err.code === 'ENOENT') {
                    console.warn(`Arquivo não encontrado no disco (ENOENT): ${fullPath}. Marcando para remoção do DB.`);
                    deletedIds.push(file.id); 
                } else {
                    console.error(`Erro ao apagar o arquivo ${fullPath}:`, err.message);
                }
            }
        }

        // 3. Apaga os registros do banco de dados
        if (deletedIds.length > 0) {
            const deleteSql = `DELETE FROM evidences WHERE id = ANY($1::int[])`;
            const deleteResult = await pool.query(deleteSql, [deletedIds]);
            console.log(`Sucesso: ${deletedFilesCount} arquivos apagados do disco e ${deleteResult.rowCount} registros removidos do banco.`);
        } else {
            console.log("Nenhum registro do banco foi removido.");
        }

        await pool.query('COMMIT'); 

    } catch (err) {
        if (client) await pool.query('ROLLBACK'); 
        console.error("ERRO FATAL durante a limpeza:", err.message);
    }
};

// [CORREÇÃO DE RACE CONDITION]
db.ready.then(() => {
    console.log('Database está pronto, iniciando o cleanup worker.');
    // Agenda para rodar todo dia às 3:00 da manhã
    cron.schedule('0 3 * * *', () => {
        runCleanup();
    }, { scheduled: true, timezone: "America/Sao_Paulo" });

    console.log('Agendador do Robô de Limpeza configurado para 3:00 da manhã.');
    runCleanup(); // Executa uma vez ao iniciar
}).catch(err => {
    console.error("Cleanup-worker não pôde iniciar:", err);
});