// backend/server.js
const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const cors = require('cors');
const fs = require('fs');
const path = require('path'); 
const os = require('os');

require('dotenv').config({ path: path.join(__dirname, '.env') }); 

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const JWT_SECRET = process.env.JWT_SECRET;
const URL_BASE_IMAGEM = process.env.URL_BASE_IMAGEM;

if (!JWT_SECRET) {
    console.error("ERRO FATAL: JWT_SECRET não está definido no ficheiro .env.");
    process.exit(1);
}

const app = express();
const db = require('./database'); 
const pool = db; 

app.use(cors({
    origin: '*', 
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
}));
app.use(express.json({ limit: '10mb' })); 
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        console.error('ERRO FATAL DE JSON (400 Bad Request):', err); 
        return res.status(400).json({ error: 'JSON malformado.' }); 
    }
    next();
});

app.use('/images', express.static(path.join(__dirname, 'images')));
app.use('/reports', express.static(path.join(__dirname, 'public', 'reports')));

// --- Middlewares de Autorização ---
const authMiddleware = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
        return res.status(401).json({ error: 'Token não fornecido.' });
    }
    const [scheme, token] = authHeader.split(' ');
    if (scheme !== 'Bearer') {
        return res.status(401).json({ error: 'Formato de token inválido.' });
    }
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded;
        next();
    } catch (err) {
        return res.status(401).json({ error: 'Token inválido ou expirado.' });
    }
};

const adminMiddleware = (req, res, next) => {
    if (req.user && req.user.role === 'admin') {
        next();
    } else {
        return res.status(403).json({ error: 'Acesso negado. Requer perfil de administrador.' });
    }
};

// --- ROTAS DE SAÚDE E MONITORAMENTO (V2.0) ---
app.get('/health', async (req, res) => {
    try {
        // [V2.0] SRE Lógica: Consultar updatedAt das tabelas críticas
        const statusCheck = await pool.query(`
            SELECT 
                (SELECT MAX(created_at) FROM evidences) AS last_ingestion,
                (SELECT MAX(autuado_em) FROM autuadas_infractions) AS last_autuation,
                (SELECT last_seen FROM cameras WHERE status = 'Ativa' ORDER BY last_seen DESC LIMIT 1) AS last_camera_activity,
                NOW() AS current_time;
        `);

        const dbStatus = statusCheck.rows[0];
        
        const now = new Date();
        const lastIngestion = dbStatus.last_ingestion ? new Date(dbStatus.last_ingestion) : null;
        const lastAutuation = dbStatus.last_autuation ? new Date(dbStatus.last_autuation) : null;
        const lastCameraActivity = dbStatus.last_camera_activity ? new Date(dbStatus.last_camera_activity) : null;
        
        const ingestionActive = lastIngestion && (now.getTime() - lastIngestion.getTime() < 3600000); // Última ingestão há menos de 1h
        
        res.status(200).json({
            status: 'OK',
            timestamp: now,
            service: 'Painel-Validacao V2.0',
            system: {
                cpuUsage: os.loadavg(),
                uptime: os.uptime(),
            },
            database: {
                connected: true,
                lastIngestion: lastIngestion ? lastIngestion.toLocaleString() : 'N/A',
                lastAutuation: lastAutuation ? lastAutuation.toLocaleString() : 'N/A',
                lastCameraActivity: lastCameraActivity ? lastCameraActivity.toLocaleString() : 'N/A',
                isIngestionActive: ingestionActive 
            }
        });

    } catch (err) {
        console.error("Health Check DB Error:", err);
        res.status(503).json({
            status: 'DOWN',
            service: 'Painel-Validacao V2.0',
            error: 'Falha na conexão ou consulta ao banco de dados.'
        });
    }
});


// --- Rotas de Autenticação ---
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;
    const sql = `SELECT * FROM users WHERE username = $1`;
    try {
        const result = await pool.query(sql, [username]);
        const user = result.rows[0];
        if (!user) {
            return res.status(401).json({ error: "Utilizador ou senha inválida." });
        }
        const match = await bcrypt.compare(password, user.password_hash);
        if (!match) {
            return res.status(401).json({ error: "Utilizador ou senha inválida." });
        }
        const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '8h' });
        const userResponse = { role: user.role, username: user.username, id: user.id };
        res.status(200).json({ token, user: userResponse });
    } catch (err) {
        console.error("Erro no login:", err.message);
        return res.status(500).json({ error: "Erro interno do servidor." });
    }
});

// --- Rotas de Usuários (Admin) ---
app.post('/api/users', authMiddleware, adminMiddleware, async (req, res) => {
    const { username, password, role } = req.body;
    if (!username || !password || !role) {
        return res.status(400).json({ error: 'Nome de usuário, senha e função são obrigatórios.' });
    }
    try {
        const hash = await bcrypt.hash(password, 10);
        const sql = `INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id`;
        const result = await pool.query(sql, [username, hash, role]);
        res.status(201).json({ id: result.rows[0].id, username, role });
    } catch (err) {
        if (err.code === '23505') { 
            return res.status(409).json({ error: 'Nome de usuário já existe.' });
        }
        console.error("Erro ao criar usuário:", err.message);
        res.status(500).json({ error: 'Erro ao criar usuário.' });
    }
});

app.get('/api/users', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const sql = `SELECT id, username, role FROM users`;
        const result = await pool.query(sql);
        res.json(result.rows);
    } catch (err) {
        console.error("Erro ao buscar usuários:", err.message);
        return res.status(500).json({ error: 'Erro ao buscar usuários.' });
    }
});

app.put('/api/users/:id', authMiddleware, adminMiddleware, async (req, res) => {
    const userId = req.params.id;
    const { username, password, role } = req.body;
    if (!username || !role) {
        return res.status(400).json({ error: 'Nome de usuário e função são obrigatórios.' });
    }
    try {
        let sql, params;
        if (password) {
            const hash = await bcrypt.hash(password, 10);
            sql = `UPDATE users SET username = $1, password_hash = $2, role = $3 WHERE id = $4`;
            params = [username, hash, role, userId];
        } else {
            sql = `UPDATE users SET username = $1, role = $2 WHERE id = $3`;
            params = [username, role, userId];
        }
        const result = await pool.query(sql, params);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Usuário não encontrado.' });
        }
        res.json({ message: 'Usuário atualizado com sucesso.' });
    } catch (err) {
        console.error("Erro ao atualizar usuário:", err.message);
        return res.status(500).json({ error: 'Erro ao atualizar usuário.' });
    }
});

app.delete('/api/users/:id', authMiddleware, adminMiddleware, async (req, res) => {
    const userId = req.params.id;
    try {
        const sql = `DELETE FROM users WHERE id = $1`;
        const result = await pool.query(sql, [userId]);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Usuário não encontrado.' });
        }
        res.json({ message: 'Usuário deletado com sucesso.' });
    } catch (err) {
        console.error("Erro ao deletar usuário:", err.message);
        return res.status(500).json({ error: 'Erro ao deletar usuário.' });
    }
});


// --- Rotas de Evidências (Processamento) ---
app.get('/api/evidences', authMiddleware, async (req, res) => {
    const sql = `SELECT * FROM evidences WHERE status = 'Pendente' ORDER BY capture_timestamp ASC`;
    try {
        const result = await pool.query(sql);
        const rows = result.rows;
        if (rows.length === 0) {
            return res.status(200).json([]);
        }
        const processedRows = rows.map(row => {
            const imagePath = `${URL_BASE_IMAGEM}${row.image_filename}`;
            return { ...row, image_path: imagePath };
        });
        res.json(processedRows);
    } catch (err) {
        console.error("Erro ao buscar evidências pendentes:", err.message);
        return res.status(500).json({ error: 'Erro interno.' });
    }
});

app.put('/api/evidences/:id', authMiddleware, async (req, res) => {
    const evidenceId = req.params.id;
    const { action, plate } = req.body;
    if (!action) {
        return res.status(400).json({ error: 'Ação é obrigatória.' });
    }
    try {
        const getFileSql = `SELECT image_filename FROM evidences WHERE id = $1`;
        const fileResult = await pool.query(getFileSql, [evidenceId]);
        if (fileResult.rows.length === 0 || !fileResult.rows[0].image_filename) {
            return res.status(404).json({ error: 'Evidência não encontrada.' });
        }
        const row = fileResult.rows[0];
        const filenameOnly = path.basename(row.image_filename);
        const currentImageDir = path.join(__dirname, 'images', path.dirname(row.image_filename));
        const oldPath = path.join(currentImageDir, filenameOnly); 
        
        let newDir = '';
        let newStatus = 'Rejeitada'; 

        switch (action) {
            case 'valida': 
                newDir = '2_validadas'; 
                newStatus = 'Validada';
                break;
            case 'placa_ilegal': 
                newDir = 'placa_ilegal'; 
                break;
            case 'sem_placa': 
                newDir = 'sem_placa'; 
                break;
            case 'placa_mal_conservada': 
                newDir = 'placa_mal_conservada'; 
                break;
            default: 
                newDir = 'nao_validadas'; 
                break;
        }

        const targetDir = path.join(__dirname, 'images', newDir);
        const newPath = path.join(targetDir, filenameOnly); 
        const newImageFilename = path.posix.join(newDir, filenameOnly); 

        await fs.promises.mkdir(targetDir, { recursive: true });
        await fs.promises.rename(oldPath, newPath);

        const username = req.user.username; // V2.0: Captura o processador
        const updateSql = `UPDATE evidences SET status = $1, license_plate = $2, image_filename = $3, processed_by = $4, validated_at = NOW() WHERE id = $5`;
        await pool.query(updateSql, [newStatus, plate, newImageFilename, username, evidenceId]);
        
        res.json({ message: 'Evidência atualizada e imagem movida com sucesso.' });
    } catch (err) {
        console.error(`ERRO CRÍTICO AO PROCESSAR EVIDÊNCIA ${evidenceId}: ${err.code || err.message}`, err);
        let errorMsg = 'Erro interno do servidor.';
        if (err.code === 'ENOENT') {
            errorMsg = 'Erro ao mover arquivo (ENOENT): Arquivo de origem não encontrado.';
        } else if (err.code) {
            errorMsg = `Erro ao mover arquivo (Código: ${err.code}). Verifique Permissões.`;
        }
        return res.status(500).json({ error: errorMsg });
    }
});


// --- Rotas de Autuação ---
app.get('/api/autuacao/queue', authMiddleware, async (req, res) => {
    const sql = `SELECT * FROM evidences WHERE status = 'Validada' ORDER BY capture_timestamp ASC`;
    try {
        const result = await pool.query(sql);
        const rows = result.rows;
        if (rows.length === 0) {
            return res.status(200).json({ data: [], message: 'Nenhuma evidência validada encontrada.' });
        }
        const processedRows = rows.map(row => {
            const imagePath = `${URL_BASE_IMAGEM}${row.image_filename}`;
            return { ...row, image_path: imagePath };
        });
        res.json({ data: processedRows });
    } catch (err) {
        console.error("Erro ao buscar fila de autuação:", err.message);
        return res.status(500).json({ error: 'Erro interno.' });
    }
});

app.post('/api/autuacao/process', authMiddleware, async (req, res) => {
    const { evidenceId, action } = req.body;
    if (action !== 'discard') {
        return res.status(400).json({ error: 'Ação de processamento inválida.' });
    }
    try {
        const getFileSql = `SELECT image_filename FROM evidences WHERE id = $1 AND status = 'Validada'`;
        const fileResult = await pool.query(getFileSql, [evidenceId]);
        if (fileResult.rows.length === 0) {
            return res.status(404).json({ error: 'Evidência validada não encontrada.' });
        }
        const row = fileResult.rows[0];
        const filenameOnly = path.basename(row.image_filename);
        const oldPath = path.join(__dirname, 'images', path.dirname(row.image_filename), filenameOnly); 
        const newDir = 'nao_validadas'; 
        const targetDir = path.join(__dirname, 'images', newDir);
        const newPath = path.join(targetDir, filenameOnly); 
        const newImageFilename = path.posix.join(newDir, filenameOnly);
        
        await fs.promises.mkdir(targetDir, { recursive: true });
        await fs.promises.rename(oldPath, newPath);

        const username = req.user.username;
        const updateSql = `UPDATE evidences SET status = 'Descartada', license_plate = NULL, image_filename = $1, processed_by = $2 WHERE id = $3`;
        await pool.query(updateSql, [newImageFilename, username, evidenceId]);
        
        res.json({ message: 'Evidência descartada com sucesso.' });
    } catch (err) {
        console.error(`ERRO CRÍTICO AO DESCARTAR ARQUIVO (ID: ${evidenceId}): ${err.code}`, err);
        return res.status(500).json({ error: `Erro ao mover arquivo (Código: ${err.code}).` });
    }
});


// --- Rota de Autuação (Registro) - MODIFICADA V2.0 ---
app.post('/api/autuar', authMiddleware, async (req, res) => {
    const { evidence_id, license_plate, infraction_type } = req.body;
    const autuado_por_user_id = req.user.id;
    const autuador_username = req.user.username; // V2.0: Captura o username
    const autuador_role = req.user.role; // V2.0: Captura o role
    
    if (!evidence_id || !license_plate || !infraction_type) {
        return res.status(400).json({ error: 'ID da evidência, placa e tipo de infração são obrigatórios.' });
    }

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        
        const evidenceSql = `SELECT license_plate FROM evidences WHERE id = $1`;
        const evidenceResult = await client.query(evidenceSql, [evidence_id]);
        if (evidenceResult.rows.length === 0) {
            throw new Error('Evidência não encontrada.');
        }
        const originalPlate = evidenceResult.rows[0].license_plate;
        const isEdited = (originalPlate !== license_plate);

        // [MUDANÇA V2.0] Incluir autuador_username e autuador_role
        const sqlInsert = `
            INSERT INTO autuadas_infractions 
                (evidence_id, autuado_por_user_id, license_plate, infraction_type, is_edited, autuador_username, autuador_role) 
            VALUES ($1, $2, $3, $4, $5, $6, $7) 
            RETURNING id
        `;
        const insertResult = await client.query(sqlInsert, [
            evidence_id, 
            autuado_por_user_id, 
            license_plate, 
            infraction_type, 
            isEdited,
            autuador_username, // V2.0
            autuador_role      // V2.0
        ]);
        
        const sqlUpdate = `UPDATE evidences SET status = 'Autuada' WHERE id = $1`;
        await client.query(sqlUpdate, [evidence_id]);

        await client.query('COMMIT');
        
        res.status(201).json({ id: insertResult.rows[0].id, message: 'Infração autuada com sucesso.' });

    } catch (err) {
        await client.query('ROLLBACK');
        console.error("ERRO SQL AO REGISTRAR AUTUAÇÃO:", err.message);
        if(err.code === '23503') {
             return res.status(404).json({ error: `Falha ao autuar. A Evidência (ID: ${evidence_id}) ou Usuário (ID: ${autuado_por_user_id}) não existe.` });
        }
        return res.status(500).json({ error: `Falha ao inserir Autuação. Erro: ${err.message}` });
    } finally {
        client.release();
    }
});


// --- Rota de Relatórios ---
app.get('/api/reports', authMiddleware, adminMiddleware, async (req, res) => {
    const reportsDir = path.join(__dirname, 'public', 'reports');
    try {
        await fs.promises.mkdir(reportsDir, { recursive: true });
        const files = await fs.promises.readdir(reportsDir);

        const reportFiles = [];
        for (const file of files) {
            if (file.endsWith('.xlsx')) {
                const filePath = path.join(reportsDir, file);
                const stats = await fs.promises.stat(filePath);
                reportFiles.push({
                    filename: file,
                    url: `/reports/${file}`,
                    created_at: stats.mtime,
                    lastModified: stats.mtime.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
                });
            }
        }
        
        reportFiles.sort((a, b) => b.created_at.getTime() - a.created_at.getTime());
        res.json(reportFiles);

    } catch (err) {
        console.error("Erro ao ler diretório de relatórios:", err);
        return res.status(500).json({ error: 'Erro ao buscar relatórios.' });
    }
});

// ===================================================
// ROTAS NOVAS DA V2.0: ADMINISTRAÇÃO E INTEGRAÇÃO
// ===================================================

// --- API de Integração (V2.0) ---
app.get('/api/integration/autuations', authMiddleware, adminMiddleware, async (req, res) => {
    // Restrito a Admin/Superadmin para integração externa
    try {
        const sql = `
            SELECT
                ai.id AS autuacao_id,
                'videomonitoramento' AS type_of_approach,
                ai.license_plate,
                ai.infraction_type AS tipificacao,
                ai.autuador_username,
                e.capture_timestamp,
                e.image_filename
            FROM autuadas_infractions ai
            JOIN evidences e ON ai.evidence_id = e.id
            ORDER BY ai.autuado_em DESC
        `;
        const result = await pool.query(sql);

        const processedRows = result.rows.map(row => {
            return {
                autuacao_id: row.autuacao_id,
                TipoDeAbordagem: row.type_of_approach,
                Placa: row.license_plate,
                Tipificacao: row.tipificacao,
                Observacao: `Autuado por ${row.autuador_username} via painel.`, // Observação Padrão Simples
                HorarioDeCaptura: new Date(row.capture_timestamp).toISOString(),
                LinkParaImagem: `${URL_BASE_IMAGEM}${row.image_filename}`
            };
        });

        res.json(processedRows);
    } catch (err) {
        console.error("Erro na API de Integração:", err.message);
        res.status(500).json({ error: 'Erro ao buscar dados de integração.' });
    }
});


// --- CRUD Tipificações Padrão (V2.0 - Admin) ---
app.post('/api/tipificacoes', authMiddleware, adminMiddleware, async (req, res) => {
    const { code, description, gravidade, points } = req.body;
    if (!code || !description) return res.status(400).json({ error: 'Código e Descrição são obrigatórios.' });
    try {
        const sql = `INSERT INTO tipificacoes_padrao (code, description, gravidade, points) VALUES ($1, $2, $3, $4) RETURNING *`;
        const result = await pool.query(sql, [code, description, gravidade, points]);
        res.status(201).json(result.rows[0]);
    } catch (err) {
        if (err.code === '23505') return res.status(409).json({ error: 'Código de tipificação já existe.' });
        console.error("Erro ao criar tipificação:", err.message);
        res.status(500).json({ error: 'Erro ao criar tipificação.' });
    }
});

app.get('/api/tipificacoes', authMiddleware, async (req, res) => {
    // Acesso liberado para Autuadores/Processamento para popular formulários
    try {
        const sql = `SELECT * FROM tipificacoes_padrao ORDER BY code`;
        const result = await pool.query(sql);
        res.json(result.rows);
    } catch (err) {
        console.error("Erro ao buscar tipificações:", err.message);
        res.status(500).json({ error: 'Erro ao buscar tipificações.' });
    }
});

app.put('/api/tipificacoes/:id', authMiddleware, adminMiddleware, async (req, res) => {
    const { code, description, gravidade, points } = req.body;
    const id = req.params.id;
    try {
        const sql = `UPDATE tipificacoes_padrao SET code = $1, description = $2, gravidade = $3, points = $4 WHERE id = $5 RETURNING *`;
        const result = await pool.query(sql, [code, description, gravidade, points, id]);
        if (result.rowCount === 0) return res.status(404).json({ error: 'Tipificação não encontrada.' });
        res.json(result.rows[0]);
    } catch (err) {
        console.error("Erro ao atualizar tipificação:", err.message);
        res.status(500).json({ error: 'Erro ao atualizar tipificação.' });
    }
});

app.delete('/api/tipificacoes/:id', authMiddleware, adminMiddleware, async (req, res) => {
    const id = req.params.id;
    try {
        const sql = `DELETE FROM tipificacoes_padrao WHERE id = $1`;
        const result = await pool.query(sql, [id]);
        if (result.rowCount === 0) return res.status(404).json({ error: 'Tipificação não encontrada.' });
        res.json({ message: 'Tipificação deletada com sucesso.' });
    } catch (err) {
        console.error("Erro ao deletar tipificação:", err.message);
        res.status(500).json({ error: 'Erro ao deletar tipificação.' });
    }
});

// --- CRUD Endereços de Câmeras (V2.0 - Admin) ---
app.get('/api/cameras', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const sql = `SELECT * FROM cameras ORDER BY camera_id`;
        const result = await pool.query(sql);
        res.json(result.rows);
    } catch (err) {
        console.error("Erro ao buscar câmeras:", err.message);
        res.status(500).json({ error: 'Erro ao buscar câmeras.' });
    }
});

app.put('/api/cameras/:id', authMiddleware, adminMiddleware, async (req, res) => {
    const id = req.params.id;
    const { address, status } = req.body;
    if (!address || !status) return res.status(400).json({ error: 'Endereço e Status são obrigatórios.' });
    try {
        const sql = `UPDATE cameras SET address = $1, status = $2 WHERE id = $3 RETURNING *`;
        const result = await pool.query(sql, [address, status, id]);
        if (result.rowCount === 0) return res.status(404).json({ error: 'Câmera não encontrada.' });
        res.json(result.rows[0]);
    } catch (err) {
        console.error("Erro ao atualizar câmera:", err.message);
        res.status(500).json({ error: 'Erro ao atualizar câmera.' });
    }
});


// --- Rotas de Sugestões de Melhoria (V2.0) ---

// Usuário Submete Sugestão
app.post('/api/suggestions', authMiddleware, async (req, res) => {
    const { suggestion_text } = req.body;
    const suggested_by_user_id = req.user.id; 
    
    if (!suggestion_text) return res.status(400).json({ error: 'O texto da sugestão é obrigatório.' });

    try {
        const sql = `INSERT INTO suggestions (suggested_by_user_id, suggestion_text) VALUES ($1, $2) RETURNING *`;
        const result = await pool.query(sql, [suggested_by_user_id, suggestion_text]);
        res.status(201).json(result.rows[0]);
    } catch (err) {
        console.error("Erro ao submeter sugestão:", err.message);
        res.status(500).json({ error: 'Erro ao submeter sugestão.' });
    }
});

// Admin Visualiza Sugestões
app.get('/api/suggestions', authMiddleware, adminMiddleware, async (req, res) => {
    // Superadmin pode visualizar todas e filtrar
    const { status } = req.query;
    let sql = `
        SELECT s.*, u.username 
        FROM suggestions s
        JOIN users u ON s.suggested_by_user_id = u.id
    `;
    const params = [];

    if (status) {
        sql += ` WHERE s.status = $1`;
        params.push(status);
    }
    
    sql += ` ORDER BY s.created_at DESC`;
    
    try {
        const result = await pool.query(sql, params);
        res.json(result.rows);
    } catch (err) {
        console.error("Erro ao buscar sugestões:", err.message);
        res.status(500).json({ error: 'Erro ao buscar sugestões.' });
    }
});

// Admin Atualiza Status da Sugestão (Aceitar/Descartar/Status)
app.put('/api/suggestions/:id', authMiddleware, adminMiddleware, async (req, res) => {
    const id = req.params.id;
    const { status } = req.body;
    
    if (!status || !['Aguardando', 'Produção', 'Concluídas', 'Descartada'].includes(status)) {
        return res.status(400).json({ error: 'Status inválido.' });
    }
    
    let sql;
    let params;
    
    // A lógica de transição de status deve ser gerenciada aqui.
    if (status === 'Produção') {
        sql = `UPDATE suggestions SET status = $1, accepted_at = NOW() WHERE id = $2 AND status = 'Aguardando' RETURNING *`;
        params = [status, id];
    } else {
        sql = `UPDATE suggestions SET status = $1 WHERE id = $2 RETURNING *`;
        params = [status, id];
    }

    try {
        const result = await pool.query(sql, params);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Sugestão não encontrada ou transição de status inválida.' });
        }
        res.json(result.rows[0]);
    } catch (err) {
        console.error("Erro ao atualizar status da sugestão:", err.message);
        res.status(500).json({ error: 'Erro ao atualizar sugestão.' });
    }
});

// --- ROTA NOVO: Logs de Auditoria de Autuação (V2.0 - Admin) ---
app.get('/api/admin/autuation-logs', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        // Busca logs de falha e sucesso das últimas 7 dias.
        const sql = `
            SELECT id, filename, processed_at, status, details, raw_data, processed_by_user
            FROM audit_autuations 
            WHERE processed_at > NOW() - INTERVAL '7 days' 
            ORDER BY processed_at DESC
        `;
        const result = await pool.query(sql);
        res.json(result.rows);
    } catch (err) {
        console.error("Erro ao buscar logs de autuação:", err.message);
        res.status(500).json({ error: 'Erro ao buscar logs de auditoria.' });
    }
});


// --- Iniciar Servidor ---
// [CORREÇÃO DE RACE CONDITION]
db.ready.then(() => {
    app.listen(PORT, HOST, () => {
        console.log(`Servidor rodando em http://${HOST}:${PORT}`);
        const ifaces = os.networkInterfaces();
        Object.keys(ifaces).forEach(function (ifname) {
            ifaces[ifname].forEach(function (iface) {
                if ('IPv4' !== iface.family || iface.internal !== false) {
                    return;
                }
                console.log(`Endereço de Rede (IPv4): http://${iface.address}:${PORT}`);
            });
        });
    });
}).catch(err => {
    console.error("API Server não pôde iniciar devido a falha no DB:", err);
});