// backend/report-worker.js
const ExcelJS = require('exceljs');
const db = require('./database.js'); 
const pool = db; 
const path = require('path');
const cron = require('node-cron');
const fs = require('fs/promises');

require('dotenv').config({ path: path.join(__dirname, '.env') }); 

const REPORTS_DIR = path.join(__dirname, 'public', 'reports');
const FILE_PATH = path.join(REPORTS_DIR, 'relatorio-de-infracoes.xlsx');
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 15000; 

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

const deleteFileWithRetry = async () => {
    for (let i = 0; i < MAX_RETRIES; i++) {
        try {
            await fs.unlink(FILE_PATH);
            // [MUDANÇA V2.0] Log de exclusão removido ou simplificado
            return true;
        } catch (err) {
            if (err.code === 'ENOENT') {
                console.log("Planilha antiga não encontrada. Prosseguindo com a criação.");
                return true;
            }
            if (i < MAX_RETRIES - 1) {
                console.warn(`ERRO EBUSY na exclusão (tentativa ${i + 1}/${MAX_RETRIES}). A tentar excluir novamente em ${RETRY_DELAY_MS / 1000}s...`);
                await delay(RETRY_DELAY_MS);
            } else {
                console.error(`ERRO FATAL na exclusão: O arquivo permanece bloqueado após ${MAX_RETRIES} tentativas.`, err);
                return false;
            }
        }
    }
};

const generateReport = async () => {
    console.log(`[${new Date().toLocaleString('pt-BR')}] Executando worker de relatório de infrações...`);
    
    try {
        await fs.mkdir(REPORTS_DIR, { recursive: true });
        const deleteSuccess = await deleteFileWithRetry();
        if (!deleteSuccess) {
            console.error("Não foi possível garantir o acesso ao arquivo. Cancelando o relatório.");
            return;
        }
        
    } catch (dirError) {
        console.error("Erro fatal ao criar o diretório de relatórios:", dirError);
        return;
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Infrações');
    
    // [MUDANÇA V2.0] Nova Estrutura de Colunas com Nome do Processador
    worksheet.columns = [
        { header: 'ID Evidência', key: 'id', width: 15 }, 
        { header: 'Data Captura', key: 'data', width: 15 }, 
        { header: 'Horário Captura', key: 'horario', width: 15 },
        { header: 'Placa', key: 'placa', width: 15 }, 
        { header: 'Status', key: 'status', width: 25 },
        { header: 'Câmera ID', key: 'camera_id', width: 20 }, 
        { header: 'Processador', key: 'processed_by', width: 25 }, // V2.0: Nome do Processador
        { header: 'Link da Imagem', key: 'link', width: 120 }
    ];
    // [MUDANÇA V2.0] Aplica filtro na nova linha 1
    worksheet.autoFilter = { from: 'A1', to: 'H1' }; 

    const sql = `
        SELECT id, image_filename, capture_timestamp, license_plate, status, camera_id, processed_by, validated_at
        FROM evidences 
        WHERE status <> $1 
        ORDER BY capture_timestamp DESC
    `;
    
    try {
        const result = await pool.query(sql, ['Pendente']);
        const allProcessedRows = result.rows;

        if (allProcessedRows.length === 0) {
            console.log("Nenhuma infração processada (Validada, Rejeitada, etc.) no banco para reportar.");
            worksheet.addRow({ data: 'Nenhum dado processado encontrado.' });
            await workbook.xlsx.writeFile(FILE_PATH); 
            return;
        }

        console.log(`A recriar relatório com ${allProcessedRows.length} infrações processadas.`);
        
        allProcessedRows.forEach(row => {
            // [MUDANÇA V2.0] Usa validated_at (horário de confirmação) para Data/Hora. Se Validated_at não existir, usa capture_timestamp.
            const dateSource = row.validated_at || row.capture_timestamp;
            const date = new Date(dateSource);
            const imageUrl = `${process.env.URL_BASE_IMAGEM}${row.image_filename}`; 
            
            const formattedDate = date.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
            const formattedTime = date.toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' });

            worksheet.addRow({
                id: row.id,
                data: formattedDate, 
                horario: formattedTime,
                placa: row.license_plate, 
                status: row.status,
                camera_id: row.camera_id, 
                processed_by: row.processed_by || 'N/A', // V2.0: Nome do Processador
                link: { text: 'Ver Imagem', hyperlink: imageUrl }
            });
        });
        
        for (let i = 0; i < MAX_RETRIES; i++) {
            try {
                await workbook.xlsx.writeFile(FILE_PATH);
                console.log("Planilha de infrações recriada com sucesso.");
                return;
            } catch (err) {
                if (err.code === 'EBUSY' && i < MAX_RETRIES - 1) {
                    console.warn(`ERRO EBUSY na escrita (tentativa ${i + 1}/${MAX_RETRIES}). A tentar escrever novamente em ${RETRY_DELAY_MS / 1000}s...`);
                    await delay(RETRY_DELAY_MS);
                } else {
                    console.error("ERRO FINAL ao salvar a planilha de infrações:", err);
                    return;
                }
            }
        }
    } catch (err) {
        console.error("ERRO ao gerar o relatório de infrações (query):", err);
    }
};

// [CORREÇÃO DE RACE CONDITION]
db.ready.then(() => {
    console.log('Database está pronto, iniciando o report worker.');
    cron.schedule('*/3 * * * *', () => {
        generateReport();
    }, { scheduled: true, timezone: "America/Sao_Paulo" });

    console.log('Agendador do Report Worker (com Descartadas) configurado para rodar a cada 3 minutos.');
    generateReport();
}).catch(err => {
    console.error("Report-worker não pôde iniciar:", err);
});