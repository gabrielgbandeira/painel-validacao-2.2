const express = require('express');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const cors = require('cors');
const fs = require('fs').promises; // Usar fs.promises para async/await
const path = require('path');
const os = require('os');
const dotenv = require('dotenv');
const winston = require('winston');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const Joi = require('joi');
const ExcelJS = require('exceljs'); // Para geração de relatórios Excel

// --- 1. CONFIGURAÇÕES INICIAIS ---
dotenv.config({ path: path.join(__dirname, '.env') });

const PORT = process.env.PORT || 3002;
const HOST = process.env.HOST || '0.0.0.0';
const JWT_SECRET = process.env.JWT_SECRET;
const URL_BASE_IMAGEM = process.env.URL_BASE_IMAGEM || `http://${HOST}:${PORT}/images/`;
const NODE_ENV = process.env.NODE_ENV || 'development';
const LOG_LEVEL = process.env.LOG_LEVEL || (NODE_ENV === 'production' ? 'info' : 'debug');
const CLEANUP_RETENTION_DAYS = parseInt(process.env.CLEANUP_RETENTION_DAYS || '10', 10);
const IMAGE_BASE_PATH = process.env.IMAGE_BASE_PATH || path.join(__dirname, 'images');

if (!JWT_SECRET) {
    console.error("ERRO FATAL: JWT_SECRET não está definido no ficheiro .env.");
    process.exit(1);
}
if (!URL_BASE_IMAGEM) {
    console.warn("AVISO: URL_BASE_IMAGEM não está definida. Usando URL padrão.");
}

const app = express();
const pool = require('./database'); // Importa o pool de conexão do PostgreSQL

// --- 2. LOGGER ESTRUTURADO (Winston) ---
const logger = winston.createLogger({
    level: LOG_LEVEL,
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
        new winston.transports.File({ filename: path.join(__dirname, 'logs', 'error.log'), level: 'error' }),
        new winston.transports.File({ filename: path.join(__dirname, 'logs', 'combined.log') })
    ]
});

// --- 3. MIDDLEWARES GLOBAIS ---

// Helmet para segurança de cabeçalhos HTTP
app.use(helmet());

// CORS restrito (whitelist)
const allowedOrigins = NODE_ENV === 'production'
    ? ['https://painel.seudominio.com', 'https://www.seudominio.com'] // Substitua pelo seu domínio de produção
    : ['http://localhost:3000', 'http://localhost:3001', 'http://localhost:8080']; // Domínios de desenvolvimento

app.use(cors({
    origin: function (origin, callback) {
        // Permitir requisições sem 'origin' (ex: mobile apps, curl)
        if (!origin) return callback(null, true);
        if (allowedOrigins.indexOf(origin) === -1) {
            const msg = 'A política CORS para este site não permite acesso da origem especificada.';
            return callback(new Error(msg), false);
        }
        return callback(null, true);
    },
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    credentials: true,
    optionsSuccessStatus: 204
}));

// Body Parsers
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Middleware para tratamento de JSON malformado
app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        logger.error('JSON malformado:', { error: err.message, ip: req.ip, body: req.body });
        return res.status(400).json({ error: 'JSON malformado. Verifique a sintaxe da sua requisição.' });
    }
    next();
});

// Servir arquivos estáticos (imagens e relatórios)
app.use('/images', express.static(IMAGE_BASE_PATH));
app.use('/reports', express.static(path.join(__dirname, 'public', 'reports')));

// --- 4. SCHEMAS DE VALIDAÇÃO (Joi) ---
const schemas = {
    login: Joi.object({
        username: Joi.string().alphanum().min(3).max(30).required(),
        password: Joi.string().min(8).required()
    }),
    userCreate: Joi.object({
        username: Joi.string().alphanum().min(3).max(30).required(),
        password: Joi.string().min(8).required(),
        role: Joi.string().valid('superadmin', 'admin', 'autuador', 'processamento').required()
    }),
    userUpdate: Joi.object({
        username: Joi.string().alphanum().min(3).max(30).optional(),
        password: Joi.string().min(8).optional(),
        role: Joi.string().valid('superadmin', 'admin', 'autuador', 'processamento').optional()
    }),
    evidenceUpdate: Joi.object({
        action: Joi.string().valid('validar', 'descartar', 'placa_ilegal', 'sem_placa', 'placa_mal_conservada').required(),
        license_plate: Joi.string().pattern(/^[A-Z]{3}\d{4}$|^[A-Z]{2}\d{5}$|^[A-Z]{3}\d[A-Z]\d{2}$/).allow(null, '').optional(), // Padrão Mercosul e Antigo
        status: Joi.string().optional() // Não deve ser enviado pelo cliente, mas para evitar erro de validação
    }),
    autuacao: Joi.object({
        evidence_id: Joi.number().integer().required(),
        license_plate: Joi.string().pattern(/^[A-Z]{3}\d{4}$|^[A-Z]{2}\d{5}$|^[A-Z]{3}\d[A-Z]\d{2}$/).required(),
        infraction_type: Joi.string().pattern(/^\d{3}-\d{2}$/).required() // Ex: 574-63
    }),
    tipificacaoCreate: Joi.object({
        code: Joi.string().pattern(/^\d{3}-\d{2}$/).required(),
        description: Joi.string().min(5).max(255).required(),
        gravidade: Joi.string().valid('Leve', 'Média', 'Grave', 'Gravíssima').optional(),
        points: Joi.number().integer().min(0).max(7).optional()
    }),
    tipificacaoUpdate: Joi.object({
        code: Joi.string().pattern(/^\d{3}-\d{2}$/).optional(),
        description: Joi.string().min(5).max(255).optional(),
        gravidade: Joi.string().valid('Leve', 'Média', 'Grave', 'Gravíssima').optional(),
        points: Joi.number().integer().min(0).max(7).optional()
    }),
    cameraUpdate: Joi.object({
        address: Joi.string().min(5).max(255).required(),
        status: Joi.string().valid('Ativa', 'Inativa', 'Manutenção').required()
    }),
    suggestionCreate: Joi.object({
        suggestion_text: Joi.string().min(10).max(1000).required()
    }),
    suggestionUpdate: Joi.object({
        status: Joi.string().valid('Aguardando', 'Produção', 'Concluídas', 'Descartada').required()
    })
};

// --- 5. MATRIZ DE RBAC ---
const ROLES = {
    SUPERADMIN: 'superadmin',
    ADMIN: 'admin',
    AUTUADOR: 'autuador',
    PROCESSAMENTO: 'processamento'
};

const PERMISSIONS = {
    [ROLES.SUPERADMIN]: {
        users: ['create', 'read', 'update', 'delete', 'list'],
        evidences: ['create', 'read', 'update', 'delete', 'list'],
        infractions: ['create', 'read', 'update', 'delete', 'list'],
        cameras: ['create', 'read', 'update', 'delete', 'list'],
        tipificacoes: ['create', 'read', 'update', 'delete', 'list'],
        reports: ['read', 'export', 'generate'],
        audit_logs: ['read', 'export'],
        suggestions: ['create', 'read', 'update', 'list'],
        system: ['restart_workers', 'view_health', 'manage_config']
    },
    [ROLES.ADMIN]: {
        users: ['read', 'update', 'list'],
        evidences: ['read', 'list'],
        infractions: ['read', 'list'],
        cameras: ['read', 'update', 'list'],
        tipificacoes: ['read', 'list'],
        reports: ['read', 'export', 'generate'],
        audit_logs: ['read'],
        suggestions: ['read', 'update', 'list'],
        system: ['view_health']
    },
    [ROLES.AUTUADOR]: {
        evidences: ['read', 'list'],
        infractions: ['create', 'read', 'list'],
        tipificacoes: ['read', 'list'],
        reports: ['read'],
        suggestions: ['create']
    },
    [ROLES.PROCESSAMENTO]: {
        evidences: ['read', 'update', 'list'],
        cameras: ['read', 'list'],
        tipificacoes: ['read', 'list'],
        reports: ['read'],
        suggestions: ['create']
    }
};

// --- 6. MIDDLEWARES DE AUTENTICAÇÃO, AUTORIZAÇÃO E AUDITORIA ---

// Middleware de validação de input
const validateInput = (schemaName) => (req, res, next) => {
    const schema = schemas[schemaName];
    if (!schema) {
        logger.error(`Schema de validação '${schemaName}' não encontrado.`);
        return res.status(500).json({ error: 'Erro interno do servidor: Schema de validação não configurado.' });
    }

    const { error, value } = schema.validate(req.body, { abortEarly: false, allowUnknown: true });
    if (error) {
        logger.warn('Falha na validação de input:', { schema: schemaName, errors: error.details, body: req.body });
        return res.status(400).json({
            error: 'Dados de entrada inválidos.',
            details: error.details.map(d => ({
                field: d.path.join('.'),
                message: d.message
            }))
        });
    }
    req.validatedBody = value; // Anexa os dados validados ao request
    next();
};

// Middleware de autenticação JWT
const authMiddleware = (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) {
        logger.warn('Tentativa de acesso sem token de autenticação.', { ip: req.ip, path: req.path });
        return res.status(401).json({ error: 'Token de autenticação não fornecido.' });
    }
    const [scheme, token] = authHeader.split(' ');
    if (scheme !== 'Bearer' || !token) {
        logger.warn('Formato de token inválido.', { ip: req.ip, path: req.path, authHeader });
        return res.status(401).json({ error: 'Formato de token inválido. Use "Bearer [token]".' });
    }
    try {
        const decoded = jwt.verify(token, JWT_SECRET);
        req.user = decoded; // Anexa informações do usuário ao request
        next();
    } catch (err) {
        logger.error('Token JWT inválido ou expirado.', { error: err.message, ip: req.ip, path: req.path });
        return res.status(401).json({ error: 'Token inválido ou expirado. Faça login novamente.' });
    }
};

// Middleware de autorização RBAC
const authorize = (resource, action) => (req, res, next) => {
    const userRole = req.user?.role;
    if (!userRole) {
        logger.error('Usuário autenticado sem papel definido.', { userId: req.user?.id, path: req.path });
        return res.status(403).json({ error: 'Acesso negado: Papel do usuário não definido.' });
    }

    const rolePermissions = PERMISSIONS[userRole];
    if (!rolePermissions) {
        logger.error('Papel do usuário desconhecido.', { userRole, userId: req.user?.id, path: req.path });
        return res.status(403).json({ error: 'Acesso negado: Papel do usuário desconhecido.' });
    }

    const resourcePermissions = rolePermissions[resource];
    if (!resourcePermissions || !resourcePermissions.includes(action)) {
        logger.warn('Acesso não autorizado.', { userRole, userId: req.user?.id, resource, action, path: req.path });
        return res.status(403).json({
            error: `Acesso negado: Seu perfil (${userRole}) não tem permissão para ${action} em ${resource}.`
        });
    }
    next();
};

// Middleware de Auditoria (registra ações no DB e logs)
const auditLog = async (req, res, next) => {
    const originalJson = res.json;
    const originalSend = res.send; // Captura também res.send

    res.json = function(data) {
        // Capturar resposta
        const statusCode = res.statusCode;
        const isSuccess = statusCode >= 200 && statusCode < 300;

        const auditData = {
            user_id: req.user?.id || null,
            action: `${req.method} ${req.path}`,
            resource_type: req.path.split('/')[2] || 'unknown', // Ex: 'users', 'evidences'
            resource_id: req.params.id ? parseInt(req.params.id, 10) : null,
            old_value: req.body?.old_value || null, // Se houver um campo old_value no body
            new_value: req.body || null,
            status: isSuccess ? 'SUCCESS' : 'FAILED',
            error_message: !isSuccess ? (data?.error || data?.message || 'Unknown error') : null,
            ip_address: req.ip,
            user_agent: req.get('user-agent')
        };

        // Inserir no DB (async, não bloqueia resposta)
        pool.query(
            `INSERT INTO audit_logs
             (user_id, action, resource_type, resource_id, old_value, new_value, status, error_message, ip_address, user_agent)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
                auditData.user_id,
                auditData.action,
                auditData.resource_type,
                auditData.resource_id,
                auditData.old_value ? JSON.stringify(auditData.old_value) : null,
                auditData.new_value ? JSON.stringify(auditData.new_value) : null,
                auditData.status,
                auditData.error_message,
                auditData.ip_address,
                auditData.user_agent
            ]
        ).catch(err => logger.error('Falha ao inserir log de auditoria no DB:', { error: err.message, auditData }));

        logger.log(auditData.status === 'SUCCESS' ? 'info' : 'error', 'Auditoria:', auditData);

        return originalJson.call(this, data);
    };

    res.send = function(data) {
        // Se a resposta for via res.send, ainda tentar auditar
        if (typeof data === 'string') {
            try {
                const json = JSON.parse(data);
                res.json(json); // Redireciona para o res.json modificado
            } catch (e) {
                // Não é JSON, apenas envia
                originalSend.call(this, data);
            }
        } else {
            originalSend.call(this, data);
        }
    };

    next();
};

// --- Rate Limiting ---
const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutos
    max: 5, // 5 tentativas por IP
    message: 'Muitas tentativas de login a partir deste IP, por favor, tente novamente após 15 minutos.',
    handler: (req, res, next, options) => {
        logger.warn('Rate limit de login excedido.', { ip: req.ip, username: req.body.username });
        res.status(options.statusCode).send(options.message);
    }
});

const autuacaoLimiter = rateLimit({
    windowMs: 60 * 1000, // 1 minuto
    max: 100, // 100 autuações por IP por minuto
    message: 'Muitas autuações a partir deste IP, por favor, tente novamente mais tarde.',
    handler: (req, res, next, options) => {
        logger.warn('Rate limit de autuação excedido.', { ip: req.ip, userId: req.user?.id });
        res.status(options.statusCode).send(options.message);
    }
});

// --- 7. ROTAS DE SAÚDE E MONITORAMENTO ---
app.get('/api/health', async (req, res) => {
    const health = {
        status: 'healthy',
        timestamp: new Date().toISOString(),
        service: 'Painel-Validacao V2.2',
        checks: {}
    };

    try {
        // 1. Database Connectivity
        const dbStart = Date.now();
        await pool.query('SELECT 1');
        health.checks.database = {
            status: 'ok',
            latency_ms: Date.now() - dbStart
        };

        // 2. System Metrics (CPU, Memory)
        health.checks.system = {
            cpuLoad: os.loadavg(), // [1min, 5min, 15min]
            totalMemoryMB: Math.round(os.totalmem() / (1024 * 1024)),
            freeMemoryMB: Math.round(os.freemem() / (1024 * 1024)),
            uptimeSeconds: os.uptime()
        };

        // 3. Critical Directory Access
        try {
            await fs.access(IMAGE_BASE_PATH);
            health.checks.imageDirectory = { status: 'ok', path: IMAGE_BASE_PATH };
        } catch (err) {
            health.checks.imageDirectory = { status: 'error', path: IMAGE_BASE_PATH, error: err.message };
            health.status = 'degraded';
        }

        // 4. Application Specific Checks (Last Activity)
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
        const autuationRecent = lastAutuation && (now.getTime() - lastAutuation.getTime() < 86400000); // Última autuação há menos de 24h

        health.checks.applicationActivity = {
            lastIngestion: lastIngestion ? lastIngestion.toLocaleString() : 'N/A',
            isIngestionActive: ingestionActive,
            lastAutuation: lastAutuation ? lastAutuation.toLocaleString() : 'N/A',
            isAutuationRecent: autuationRecent,
            lastCameraActivity: lastCameraActivity ? lastCameraActivity.toLocaleString() : 'N/A'
        };

        // Determinar status geral
        const hasErrors = Object.values(health.checks).some(c => c.status === 'error');
        const hasWarnings = Object.values(health.checks).some(c => c.status === 'warning');

        if (hasErrors) {
            health.status = 'unhealthy';
            res.status(503).json(health);
        } else if (hasWarnings) {
            health.status = 'degraded';
            res.status(200).json(health);
        } else {
            res.status(200).json(health);
        }

    } catch (err) {
        logger.error("Erro no Health Check:", { error: err.message });
        res.status(503).json({
            status: 'unhealthy',
            service: 'Painel-Validacao V2.2',
            error: 'Falha na conexão ou consulta ao banco de dados.'
        });
    }
});

// --- 8. ROTAS DE AUTENTICAÇÃO ---
app.post('/api/auth/login', loginLimiter, validateInput('login'), auditLog, async (req, res) => {
    const { username, password } = req.validatedBody;
    try {
        const result = await pool.query(`SELECT * FROM users WHERE username = $1`, [username]);
        const user = result.rows[0];
        if (!user) {
            logger.warn('Tentativa de login falha: Usuário não encontrado.', { username, ip: req.ip });
            return res.status(401).json({ error: "Credenciais inválidas." });
        }
        const match = await bcrypt.compare(password, user.password_hash);
        if (!match) {
            logger.warn('Tentativa de login falha: Senha incorreta.', { username, ip: req.ip });
            return res.status(401).json({ error: "Credenciais inválidas." });
        }
        const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '8h' });
        const userResponse = { id: user.id, username: user.username, role: user.role };
        logger.info('Login bem-sucedido.', { userId: user.id, username: user.username, role: user.role, ip: req.ip });
        res.status(200).json({ token, user: userResponse });
    } catch (err) {
        logger.error('Erro no processo de login:', { error: err.message, username, ip: req.ip });
        return res.status(500).json({ error: "Erro interno do servidor durante o login." });
    }
});

app.post('/api/auth/logout', authMiddleware, auditLog, (req, res) => {
    // No JWT, o logout é geralmente feito descartando o token no cliente.
    // Aqui podemos registrar o evento de logout.
    logger.info('Logout bem-sucedido.', { userId: req.user.id, username: req.user.username, ip: req.ip });
    res.status(200).json({ message: 'Logout realizado com sucesso.' });
});

// --- 9. ROTAS DE USUÁRIOS ---
app.post('/api/users', authMiddleware, authorize('users', 'create'), validateInput('userCreate'), auditLog, async (req, res) => {
    const { username, password, role } = req.validatedBody;
    try {
        const hash = await bcrypt.hash(password, 10);
        const result = await pool.query(`INSERT INTO users (username, password_hash, role) VALUES ($1, $2, $3) RETURNING id, username, role`, [username, hash, role]);
        logger.info('Usuário criado com sucesso.', { createdBy: req.user.id, newUserId: result.rows[0].id, newUsername: username, newRole: role });
        res.status(201).json(result.rows[0]);
    } catch (err) {
        if (err.code === '23505') {
            logger.warn('Tentativa de criar usuário com nome de usuário existente.', { username, createdBy: req.user.id });
            return res.status(409).json({ error: 'Nome de usuário já existe.' });
        }
        logger.error('Erro ao criar usuário:', { error: err.message, username, createdBy: req.user.id });
        res.status(500).json({ error: 'Erro ao criar usuário.' });
    }
});

app.get('/api/users', authMiddleware, authorize('users', 'list'), auditLog, async (req, res) => {
    try {
        const result = await pool.query(`SELECT id, username, role, created_at, updated_at FROM users ORDER BY username`);
        res.json(result.rows);
    } catch (err) {
        logger.error('Erro ao buscar usuários:', { error: err.message, requestedBy: req.user.id });
        return res.status(500).json({ error: 'Erro ao buscar usuários.' });
    }
});

app.get('/api/users/:id', authMiddleware, authorize('users', 'read'), auditLog, async (req, res) => {
    const userId = req.params.id;
    try {
        const result = await pool.query(`SELECT id, username, role, created_at, updated_at FROM users WHERE id = $1`, [userId]);
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Usuário não encontrado.' });
        }
        res.json(result.rows[0]);
    } catch (err) {
        logger.error('Erro ao buscar usuário por ID:', { error: err.message, userId, requestedBy: req.user.id });
        return res.status(500).json({ error: 'Erro ao buscar usuário.' });
    }
});

app.put('/api/users/:id', authMiddleware, authorize('users', 'update'), validateInput('userUpdate'), auditLog, async (req, res) => {
    const userId = req.params.id;
    const { username, password, role } = req.validatedBody;
    if (!username && !password && !role) {
        return res.status(400).json({ error: 'Pelo menos um campo (username, password ou role) deve ser fornecido para atualização.' });
    }
    try {
        let updateFields = [];
        let params = [];
        let paramIndex = 1;

        if (username) {
            updateFields.push(`username = $${paramIndex++}`);
            params.push(username);
        }
        if (password) {
            const hash = await bcrypt.hash(password, 10);
            updateFields.push(`password_hash = $${paramIndex++}`);
            params.push(hash);
        }
        if (role) {
            updateFields.push(`role = $${paramIndex++}`);
            params.push(role);
        }

        params.push(userId); // O último parâmetro é o ID do usuário

        const sql = `UPDATE users SET ${updateFields.join(', ')}, updated_at = NOW() WHERE id = $${paramIndex} RETURNING id, username, role`;
        const result = await pool.query(sql, params);

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Usuário não encontrado.' });
        }
        logger.info('Usuário atualizado com sucesso.', { updatedBy: req.user.id, targetUserId: userId, updatedFields: req.validatedBody });
        res.json(result.rows[0]);
    } catch (err) {
        if (err.code === '23505') {
            logger.warn('Tentativa de atualizar usuário para um nome de usuário existente.', { targetUserId: userId, username, updatedBy: req.user.id });
            return res.status(409).json({ error: 'Nome de usuário já existe.' });
        }
        logger.error('Erro ao atualizar usuário:', { error: err.message, targetUserId: userId, updatedBy: req.user.id });
        return res.status(500).json({ error: 'Erro ao atualizar usuário.' });
    }
});

app.delete('/api/users/:id', authMiddleware, authorize('users', 'delete'), auditLog, async (req, res) => {
    const userId = req.params.id;
    try {
        const result = await pool.query(`DELETE FROM users WHERE id = $1`, [userId]);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Usuário não encontrado.' });
        }
        logger.info('Usuário deletado com sucesso.', { deletedBy: req.user.id, targetUserId: userId });
        res.json({ message: 'Usuário deletado com sucesso.' });
    } catch (err) {
        logger.error('Erro ao deletar usuário:', { error: err.message, targetUserId: userId, deletedBy: req.user.id });
        return res.status(500).json({ error: 'Erro ao deletar usuário.' });
    }
});

// --- 10. ROTAS DE EVIDÊNCIAS ---
app.get('/api/evidences', authMiddleware, authorize('evidences', 'list'), auditLog, async (req, res) => {
    const { status = 'Pendente', limit = 50, offset = 0 } = req.query;
    try {
        const result = await pool.query(
            `SELECT id, image_filename, capture_timestamp, license_plate, status, camera_id, processed_by, validated_at
             FROM evidences
             WHERE status = $1
             ORDER BY capture_timestamp ASC
             LIMIT $2 OFFSET $3`,
            [status, limit, offset]
        );
        const processedRows = result.rows.map(row => ({
            ...row,
            image_path: `${URL_BASE_IMAGEM}${row.image_filename}`
        }));
        res.json(processedRows);
    } catch (err) {
        logger.error('Erro ao buscar evidências:', { error: err.message, status, requestedBy: req.user.id });
        return res.status(500).json({ error: 'Erro ao buscar evidências.' });
    }
});

app.get('/api/evidences/:id', authMiddleware, authorize('evidences', 'read'), auditLog, async (req, res) => {
    const evidenceId = req.params.id;
    try {
        const result = await pool.query(
            `SELECT id, image_filename, capture_timestamp, license_plate, status, camera_id, processed_by, validated_at
             FROM evidences
             WHERE id = $1`,
            [evidenceId]
        );
        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Evidência não encontrada.' });
        }
        const row = result.rows[0];
        res.json({
            ...row,
            image_path: `${URL_BASE_IMAGEM}${row.image_filename}`
        });
    } catch (err) {
        logger.error('Erro ao buscar evidência por ID:', { error: err.message, evidenceId, requestedBy: req.user.id });
        return res.status(500).json({ error: 'Erro ao buscar evidência.' });
    }
});

app.put('/api/evidences/:id', authMiddleware, authorize('evidences', 'update'), validateInput('evidenceUpdate'), auditLog, async (req, res) => {
    const evidenceId = req.params.id;
    const { action, license_plate } = req.validatedBody;
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        const getEvidenceSql = `SELECT image_filename, status FROM evidences WHERE id = $1 FOR UPDATE`;
        const evidenceResult = await client.query(getEvidenceSql, [evidenceId]);

        if (evidenceResult.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Evidência não encontrada.' });
        }
        const currentEvidence = evidenceResult.rows[0];
        const filenameOnly = path.basename(currentEvidence.image_filename);

        let newDirName = '';
        let newStatus = '';

        switch (action) {
            case 'validar':
                newDirName = '2_validadas';
                newStatus = 'Validada';
                if (!license_plate) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({ error: 'Placa é obrigatória para validar a evidência.' });
                }
                break;
            case 'descartar':
                newDirName = 'nao_validadas';
                newStatus = 'Descartada';
                break;
            case 'placa_ilegal':
                newDirName = 'nao_validadas'; // Ou uma pasta específica para ilegal
                newStatus = 'Descartada'; // Ou um status específico
                break;
            case 'sem_placa':
                newDirName = 'nao_validadas'; // Ou uma pasta específica para sem placa
                newStatus = 'Descartada'; // Ou um status específico
                break;
            case 'placa_mal_conservada':
                newDirName = 'nao_validadas'; // Ou uma pasta específica
                newStatus = 'Descartada'; // Ou um status específico
                break;
            default:
                await client.query('ROLLBACK');
                return res.status(400).json({ error: 'Ação inválida.' });
        }

        const oldFilePath = path.join(IMAGE_BASE_PATH, currentEvidence.image_filename);
        const newDirPath = path.join(IMAGE_BASE_PATH, newDirName);
        const newFilePath = path.join(newDirPath, filenameOnly);
        const newImageFilenameDB = path.posix.join(newDirName, filenameOnly); // Para armazenar no DB

        // Criar diretório de destino se não existir
        await fs.mkdir(newDirPath, { recursive: true });
        // Mover o arquivo
        await fs.rename(oldFilePath, newFilePath);

        // Atualizar DB
        const updateSql = `
            UPDATE evidences
            SET status = $1, license_plate = $2, image_filename = $3, processed_by = $4, validated_at = NOW()
            WHERE id = $5
            RETURNING id, status, license_plate, image_filename
        `;
        const updateResult = await client.query(updateSql, [
            newStatus,
            license_plate || null, // Garante que seja NULL se não houver placa
            newImageFilenameDB,
            req.user.id,
            evidenceId
        ]);

        await client.query('COMMIT');
        logger.info('Evidência processada com sucesso.', {
            processedBy: req.user.id,
            evidenceId,
            action,
            newStatus,
            license_plate
        });
        res.json(updateResult.rows[0]);

    } catch (err) {
        await client.query('ROLLBACK');
        logger.error('Erro crítico ao processar evidência:', {
            error: err.message,
            evidenceId,
            action,
            processedBy: req.user.id,
            stack: err.stack
        });
        return res.status(500).json({ error: `Erro ao processar evidência: ${err.message}` });
    } finally {
        client.release();
    }
});

// --- 11. ROTAS DE AUTUAÇÃO ---
app.get('/api/autuacao/queue', authMiddleware, authorize('infractions', 'list'), auditLog, async (req, res) => {
    const { limit = 50, offset = 0 } = req.query;
    try {
        const result = await pool.query(
            `SELECT id, image_filename, capture_timestamp, license_plate, status, camera_id
             FROM evidences
             WHERE status = 'Validada'
             ORDER BY capture_timestamp ASC
             LIMIT $1 OFFSET $2`,
            [limit, offset]
        );
        const processedRows = result.rows.map(row => ({
            ...row,
            image_path: `${URL_BASE_IMAGEM}${row.image_filename}`
        }));
        res.json(processedRows);
    } catch (err) {
        logger.error('Erro ao buscar fila de autuação:', { error: err.message, requestedBy: req.user.id });
        return res.status(500).json({ error: 'Erro ao buscar fila de autuação.' });
    }
});

app.post('/api/autuar', autuacaoLimiter, authMiddleware, authorize('infractions', 'create'), validateInput('autuacao'), auditLog, async (req, res) => {
    const { evidence_id, license_plate, infraction_type } = req.validatedBody;
    const autuado_por_user_id = req.user.id;
    const autuador_username = req.user.username;
    const autuador_role = req.user.role;
    const client = await pool.connect();

    try {
        await client.query('BEGIN');

        // 1. Verificar se a evidência existe e está 'Validada'
        const evidenceCheck = await client.query(
            `SELECT license_plate, status FROM evidences WHERE id = $1 FOR UPDATE`,
            [evidence_id]
        );
        if (evidenceCheck.rows.length === 0) {
            throw new Error('Evidência não encontrada.');
        }
        if (evidenceCheck.rows[0].status !== 'Validada') {
            throw new Error('Evidência não está no status "Validada" para autuação.');
        }
        const originalPlate = evidenceCheck.rows[0].license_plate;
        const isEdited = (originalPlate !== license_plate);

        // 2. Verificar se a tipificação existe
        const tipificacaoCheck = await client.query(`SELECT id FROM tipificacoes WHERE code = $1`, [infraction_type]);
        if (tipificacaoCheck.rows.length === 0) {
            throw new Error('Tipo de infração inválido ou não encontrado.');
        }

        // 3. Inserir a autuação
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
            autuador_username,
            autuador_role
        ]);

        // 4. Atualizar o status da evidência para 'Autuada'
        const sqlUpdate = `UPDATE evidences SET status = 'Autuada' WHERE id = $1`;
        await client.query(sqlUpdate, [evidence_id]);

        await client.query('COMMIT');
        logger.info('Infração autuada com sucesso.', {
            autuacaoId: insertResult.rows[0].id,
            evidenceId: evidence_id,
            licensePlate: license_plate,
            infractionType: infraction_type,
            autuadorId: autuado_por_user_id
        });
        res.status(201).json({ id: insertResult.rows[0].id, message: 'Infração autuada com sucesso.' });

    } catch (err) {
        await client.query('ROLLBACK');
        logger.error('Erro ao registrar autuação:', {
            error: err.message,
            evidenceId: evidence_id,
            licensePlate: license_plate,
            infractionType: infraction_type,
            autuadorId: autuado_por_user_id,
            stack: err.stack
        });
        if (err.message.includes('Evidência não encontrada') || err.message.includes('Evidência não está no status')) {
            return res.status(400).json({ error: err.message });
        }
        if (err.message.includes('Tipo de infração inválido')) {
            return res.status(400).json({ error: err.message });
        }
        return res.status(500).json({ error: `Falha ao inserir Autuação. Erro: ${err.message}` });
    } finally {
        client.release();
    }
});

// --- 12. ROTAS DE TIPIFICAÇÕES ---
app.post('/api/tipificacoes', authMiddleware, authorize('tipificacoes', 'create'), validateInput('tipificacaoCreate'), auditLog, async (req, res) => {
    const { code, description, gravidade, points } = req.validatedBody;
    try {
        const sql = `INSERT INTO tipificacoes (code, description, gravidade, points) VALUES ($1, $2, $3, $4) RETURNING *`;
        const result = await pool.query(sql, [code, description, gravidade, points]);
        logger.info('Tipificação criada com sucesso.', { createdBy: req.user.id, tipificacao: result.rows[0] });
        res.status(201).json(result.rows[0]);
    } catch (err) {
        if (err.code === '23505') {
            logger.warn('Tentativa de criar tipificação com código existente.', { code, createdBy: req.user.id });
            return res.status(409).json({ error: 'Código de tipificação já existe.' });
        }
        logger.error('Erro ao criar tipificação:', { error: err.message, code, createdBy: req.user.id });
        res.status(500).json({ error: 'Erro ao criar tipificação.' });
    }
});

app.get('/api/tipificacoes', authMiddleware, authorize('tipificacoes', 'list'), auditLog, async (req, res) => {
    try {
        const sql = `SELECT * FROM tipificacoes ORDER BY code`;
        const result = await pool.query(sql);
        res.json(result.rows);
    } catch (err) {
        logger.error('Erro ao buscar tipificações:', { error: err.message, requestedBy: req.user.id });
        res.status(500).json({ error: 'Erro ao buscar tipificações.' });
    }
});

app.put('/api/tipificacoes/:id', authMiddleware, authorize('tipificacoes', 'update'), validateInput('tipificacaoUpdate'), auditLog, async (req, res) => {
    const id = req.params.id;
    const { code, description, gravidade, points } = req.validatedBody;
    if (!code && !description && !gravidade && !points) {
        return res.status(400).json({ error: 'Pelo menos um campo deve ser fornecido para atualização.' });
    }
    try {
        const updateFields = [];
        const params = [];
        let paramIndex = 1;

        if (code) { updateFields.push(`code = $${paramIndex++}`); params.push(code); }
        if (description) { updateFields.push(`description = $${paramIndex++}`); params.push(description); }
        if (gravidade) { updateFields.push(`gravidade = $${paramIndex++}`); params.push(gravidade); }
        if (points !== undefined) { updateFields.push(`points = $${paramIndex++}`); params.push(points); }

        params.push(id); // ID da tipificação

        const sql = `UPDATE tipificacoes SET ${updateFields.join(', ')} WHERE id = $${paramIndex} RETURNING *`;
        const result = await pool.query(sql, params);

        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Tipificação não encontrada.' });
        }
        logger.info('Tipificação atualizada com sucesso.', { updatedBy: req.user.id, tipificacaoId: id, updatedFields: req.validatedBody });
        res.json(result.rows[0]);
    } catch (err) {
        if (err.code === '23505') {
            logger.warn('Tentativa de atualizar tipificação para um código existente.', { tipificacaoId: id, code, updatedBy: req.user.id });
            return res.status(409).json({ error: 'Código de tipificação já existe.' });
        }
        logger.error('Erro ao atualizar tipificação:', { error: err.message, tipificacaoId: id, updatedBy: req.user.id });
        res.status(500).json({ error: 'Erro ao atualizar tipificação.' });
    }
});

app.delete('/api/tipificacoes/:id', authMiddleware, authorize('tipificacoes', 'delete'), auditLog, async (req, res) => {
    const id = req.params.id;
    try {
        const sql = `DELETE FROM tipificacoes WHERE id = $1`;
        const result = await pool.query(sql, [id]);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Tipificação não encontrada.' });
        }
        logger.info('Tipificação deletada com sucesso.', { deletedBy: req.user.id, tipificacaoId: id });
        res.json({ message: 'Tipificação deletada com sucesso.' });
    } catch (err) {
        logger.error('Erro ao deletar tipificação:', { error: err.message, tipificacaoId: id, deletedBy: req.user.id });
        res.status(500).json({ error: 'Erro ao deletar tipificação.' });
    }
});

// --- 13. ROTAS DE CÂMERAS ---
app.get('/api/cameras', authMiddleware, authorize('cameras', 'list'), auditLog, async (req, res) => {
    try {
        const sql = `SELECT * FROM cameras ORDER BY camera_id`;
        const result = await pool.query(sql);
        res.json(result.rows);
    } catch (err) {
        logger.error('Erro ao buscar câmeras:', { error: err.message, requestedBy: req.user.id });
        res.status(500).json({ error: 'Erro ao buscar câmeras.' });
    }
});

app.put('/api/cameras/:id', authMiddleware, authorize('cameras', 'update'), validateInput('cameraUpdate'), auditLog, async (req, res) => {
    const id = req.params.id;
    const { address, status } = req.validatedBody;
    try {
        const sql = `UPDATE cameras SET address = $1, status = $2, last_seen = NOW() WHERE id = $3 RETURNING *`;
        const result = await pool.query(sql, [address, status, id]);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Câmera não encontrada.' });
        }
        logger.info('Câmera atualizada com sucesso.', { updatedBy: req.user.id, cameraId: id, updatedFields: req.validatedBody });
        res.json(result.rows[0]);
    } catch (err) {
        logger.error('Erro ao atualizar câmera:', { error: err.message, cameraId: id, updatedBy: req.user.id });
        res.status(500).json({ error: 'Erro ao atualizar câmera.' });
    }
});

// --- 14. ROTAS DE RELATÓRIOS ---
app.get('/api/reports', authMiddleware, authorize('reports', 'list'), auditLog, async (req, res) => {
    const reportsDir = path.join(__dirname, 'public', 'reports');
    try {
        await fs.mkdir(reportsDir, { recursive: true });
        const files = await fs.readdir(reportsDir);

        const reportFiles = [];
        for (const file of files) {
            if (file.endsWith('.xlsx')) {
                const filePath = path.join(reportsDir, file);
                const stats = await fs.stat(filePath);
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
        logger.error('Erro ao listar relatórios:', { error: err.message, requestedBy: req.user.id });
        return res.status(500).json({ error: 'Erro ao buscar relatórios.' });
    }
});

app.post('/api/reports/generate', authMiddleware, authorize('reports', 'generate'), auditLog, async (req, res) => {
    const { startDate, endDate } = req.body; // Ex: '2023-01-01', '2023-01-31'
    if (!startDate || !endDate) {
        return res.status(400).json({ error: 'Datas de início e fim são obrigatórias.' });
    }

    const reportsDir = path.join(__dirname, 'public', 'reports');
    await fs.mkdir(reportsDir, { recursive: true });

    try {
        const query = `
            SELECT
                ai.id AS autuacao_id,
                ai.license_plate,
                ai.infraction_type,
                ai.autuador_username,
                ai.autuador_role,
                ai.autuado_em,
                e.capture_timestamp,
                e.camera_id,
                e.image_filename
            FROM autuadas_infractions ai
            JOIN evidences e ON ai.evidence_id = e.id
            WHERE ai.autuado_em BETWEEN $1 AND $2
            ORDER BY ai.autuado_em DESC;
        `;
        const result = await pool.query(query, [startDate, endDate]);

        const workbook = new ExcelJS.Workbook();
        const worksheet = workbook.addWorksheet('Relatório de Autuações');

        worksheet.columns = [
            { header: 'ID Autuação', key: 'autuacao_id', width: 15 },
            { header: 'Placa', key: 'license_plate', width: 15 },
            { header: 'Tipo Infração', key: 'infraction_type', width: 20 },
            { header: 'Autuador', key: 'autuador_username', width: 20 },
            { header: 'Perfil Autuador', key: 'autuador_role', width: 20 },
            { header: 'Data Autuação', key: 'autuado_em', width: 25 },
            { header: 'Data Captura', key: 'capture_timestamp', width: 25 },
            { header: 'ID Câmera', key: 'camera_id', width: 15 },
            { header: 'Link Imagem', key: 'image_link', width: 50 }
        ];

        result.rows.forEach(row => {
            worksheet.addRow({
                ...row,
                autuado_em: new Date(row.autuado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
                capture_timestamp: new Date(row.capture_timestamp).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
                image_link: `${URL_BASE_IMAGEM}${row.image_filename}`
            });
        });

        const filename = `Relatorio_Autuacoes_${startDate}_a_${endDate}_${Date.now()}.xlsx`;
        const filePath = path.join(reportsDir, filename);
        await workbook.xlsx.writeFile(filePath);

        logger.info('Relatório de autuações gerado com sucesso.', {
            generatedBy: req.user.id,
            startDate,
            endDate,
            filename
        });
        res.status(201).json({
            message: 'Relatório gerado com sucesso.',
            filename: filename,
            url: `/reports/${filename}`
        });

    } catch (err) {
        logger.error('Erro ao gerar relatório de autuações:', {
            error: err.message,
            startDate,
            endDate,
            generatedBy: req.user.id,
            stack: err.stack
        });
        res.status(500).json({ error: 'Erro ao gerar relatório.' });
    }
});

// --- 15. ROTAS DE AUDITORIA ---
app.get('/api/audit-logs', authMiddleware, authorize('audit_logs', 'read'), auditLog, async (req, res) => {
    const { limit = 100, offset = 0, userId, action, resourceType, status } = req.query;
    let query = `
        SELECT al.*, u.username
        FROM audit_logs al
        LEFT JOIN users u ON al.user_id = u.id
        WHERE 1=1
    `;
    const params = [];
    let paramIndex = 1;

    if (userId) {
        query += ` AND al.user_id = $${paramIndex++}`;
        params.push(userId);
    }
    if (action) {
        query += ` AND al.action ILIKE $${paramIndex++}`;
        params.push(`%${action}%`);
    }
    if (resourceType) {
        query += ` AND al.resource_type ILIKE $${paramIndex++}`;
        params.push(`%${resourceType}%`);
    }
    if (status) {
        query += ` AND al.status = $${paramIndex++}`;
        params.push(status);
    }

    query += ` ORDER BY al.created_at DESC LIMIT $${paramIndex++} OFFSET $${paramIndex++}`;
    params.push(limit, offset);

    try {
        const result = await pool.query(query, params);
        res.json(result.rows);
    } catch (err) {
        logger.error('Erro ao buscar logs de auditoria:', { error: err.message, requestedBy: req.user.id, queryParams: req.query });
        res.status(500).json({ error: 'Erro ao buscar logs de auditoria.' });
    }
});

// --- 16. ROTAS DE SUGESTÕES ---
app.post('/api/suggestions', authMiddleware, authorize('suggestions', 'create'), validateInput('suggestionCreate'), auditLog, async (req, res) => {
    const { suggestion_text } = req.validatedBody;
    const suggested_by_user_id = req.user.id;
    try {
        const sql = `INSERT INTO suggestions (suggested_by_user_id, suggestion_text) VALUES ($1, $2) RETURNING *`;
        const result = await pool.query(sql, [suggested_by_user_id, suggestion_text]);
        logger.info('Sugestão submetida com sucesso.', { suggestedBy: req.user.id, suggestionId: result.rows[0].id });
        res.status(201).json(result.rows[0]);
    } catch (err) {
        logger.error('Erro ao submeter sugestão:', { error: err.message, suggestedBy: req.user.id });
        res.status(500).json({ error: 'Erro ao submeter sugestão.' });
    }
});

app.get('/api/suggestions', authMiddleware, authorize('suggestions', 'list'), auditLog, async (req, res) => {
    const { status } = req.query;
    let sql = `
        SELECT s.*, u.username
        FROM suggestions s
        JOIN users u ON s.suggested_by_user_id = u.id
    `;
    const params = [];
    let paramIndex = 1;

    if (status) {
        sql += ` WHERE s.status = $${paramIndex++}`;
        params.push(status);
    }
    sql += ` ORDER BY s.created_at DESC`;

    try {
        const result = await pool.query(sql, params);
        res.json(result.rows);
    } catch (err) {
        logger.error('Erro ao buscar sugestões:', { error: err.message, requestedBy: req.user.id, queryParams: req.query });
        res.status(500).json({ error: 'Erro ao buscar sugestões.' });
    }
});

app.put('/api/suggestions/:id', authMiddleware, authorize('suggestions', 'update'), validateInput('suggestionUpdate'), auditLog, async (req, res) => {
    const id = req.params.id;
    const { status } = req.validatedBody;
    try {
        let sql;
        let params;

        if (status === 'Produção') {
            sql = `UPDATE suggestions SET status = $1, accepted_at = NOW() WHERE id = $2 AND status = 'Aguardando' RETURNING *`;
            params = [status, id];
        } else {
            sql = `UPDATE suggestions SET status = $1 WHERE id = $2 RETURNING *`;
            params = [status, id];
        }

        const result = await pool.query(sql, params);
        if (result.rowCount === 0) {
            return res.status(404).json({ error: 'Sugestão não encontrada ou transição de status inválida.' });
        }
        logger.info('Status da sugestão atualizado com sucesso.', { updatedBy: req.user.id, suggestionId: id, newStatus: status });
        res.json(result.rows[0]);
    } catch (err) {
        logger.error('Erro ao atualizar status da sugestão:', { error: err.message, suggestionId: id, updatedBy: req.user.id });
        res.status(500).json({ error: 'Erro ao atualizar sugestão.' });
    }
});

// --- 17. ROTAS DE INTEGRAÇÃO EXTERNA ---
app.get('/api/integration/autuations', authMiddleware, authorize('infractions', 'read'), auditLog, async (req, res) => {
    // Esta rota pode ser acessada por ADMIN e SUPERADMIN para integração externa
    try {
        const sql = `
            SELECT
                ai.id AS autuacao_id,
                'videomonitoramento' AS type_of_approach,
                ai.license_plate,
                ai.infraction_type AS tipificacao,
                ai.autuador_username,
                ai.autuado_em,
                e.capture_timestamp,
                e.image_filename,
                c.address AS camera_address
            FROM autuadas_infractions ai
            JOIN evidences e ON ai.evidence_id = e.id
            LEFT JOIN cameras c ON e.camera_id = c.camera_id
            ORDER BY ai.autuado_em DESC
            LIMIT 1000 -- Limite para evitar sobrecarga
        `;
        const result = await pool.query(sql);

        const processedRows = result.rows.map(row => {
            return {
                autuacao_id: row.autuacao_id,
                TipoDeAbordagem: row.type_of_approach,
                Placa: row.license_plate,
                Tipificacao: row.tipificacao,
                Observacao: `Autuado por ${row.autuador_username} via painel. Câmera: ${row.camera_address || 'N/A'}.`,
                HorarioDeCaptura: new Date(row.capture_timestamp).toISOString(),
                HorarioDeAutuacao: new Date(row.autuado_em).toISOString(),
                LinkParaImagem: `${URL_BASE_IMAGEM}${row.image_filename}`
            };
        });
        res.json(processedRows);
    } catch (err) {
        logger.error('Erro na API de Integração de Autuações:', { error: err.message, requestedBy: req.user.id });
        res.status(500).json({ error: 'Erro ao buscar dados de integração.' });
    }
});

// --- 18. TRATAMENTO DE ERROS GLOBAL ---
app.use((err, req, res, next) => {
    logger.error('Erro não capturado:', {
        error: err.message,
        stack: err.stack,
        path: req.path,
        method: req.method,
        userId: req.user?.id,
        ip: req.ip
    });
    if (res.headersSent) {
        return next(err);
    }
    res.status(500).json({ error: 'Erro interno do servidor. Por favor, tente novamente mais tarde.' });
});

// --- 19. INICIALIZAÇÃO DO SERVIDOR ---
pool.on('error', (err) => {
    logger.error('Erro inesperado no pool do PostgreSQL:', { error: err.message, stack: err.stack });
    process.exit(1); // Encerrar o processo para que o PM2 possa reiniciá-lo
});

// Aguarda a conexão com o banco de dados antes de iniciar o servidor HTTP
pool.query('SELECT NOW()')
    .then(() => {
        logger.info('Conexão com o banco de dados PostgreSQL estabelecida com sucesso.');
        app.listen(PORT, HOST, () => {
            logger.info(`Servidor rodando em http://${HOST}:${PORT} (Ambiente: ${NODE_ENV})`);
            const ifaces = os.networkInterfaces();
            Object.keys(ifaces).forEach(function (ifname) {
                ifaces[ifname].forEach(function (iface) {
                    if ('IPv4' !== iface.family || iface.internal !== false) {
                        return;
                    }
                    logger.info(`Endereço de Rede (IPv4): http://${iface.address}:${PORT}`);
                });
            });
        });
    })
    .catch(err => {
        logger.error("API Server não pôde iniciar devido a falha na conexão com o DB:", { error: err.message, stack: err.stack });
        process.exit(1); // Encerrar o processo se não conseguir conectar ao DB
    });
