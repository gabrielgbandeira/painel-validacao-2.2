/**
 * backend/middleware/rbac.js
 *
 * Middleware de Controle de Acesso Baseado em Papel (RBAC).
 * Define e verifica as permissões dos usuários com base em seus papéis
 * (superadmin, admin, autuador, processamento) para acessar recursos e ações específicas.
 *
 * Dependências: ../config/roles.js, winston (para logger)
 */

const { PERMISSIONS } = require('./roles'); // Importa a matriz de permissões
const { logger } = require('./auditLogger'); // Usar o logger centralizado

/**
 * Middleware de Autorização Baseado em Papel.
 * Verifica se o usuário autenticado (req.user.role) tem permissão para
 * realizar uma determinada ação em um recurso.
 *
 * @param {string} resource - O recurso que está sendo acessado (ex: 'users', 'evidences', 'infractions').
 * @param {string} action - A ação que está sendo tentada (ex: 'create', 'read', 'update', 'delete', 'list').
 * @returns {function} - Um middleware Express que executa a verificação de permissão.
 */
function authorize(resource, action) {
  return (req, res, next) => {
    const userRole = req.user?.role; // O papel do usuário é adicionado por `authenticate`

    // 1. Verificar se o papel do usuário está presente na requisição
    if (!userRole) {
      logger.warn('Tentativa de acesso não autorizado: Papel do usuário não encontrado na requisição.', {
        ip: req.ip,
        path: req.path,
        method: req.method
      });
      return res.status(401).json({ error: 'Unauthorized', message: 'Autenticação necessária para acessar este recurso.' });
    }

    // 2. Verificar se o papel do usuário é válido e tem permissões definidas
    const rolePermissions = PERMISSIONS[userRole];
    if (!rolePermissions) {
      logger.error(`Erro de configuração RBAC: Papel '${userRole}' não possui permissões definidas.`, {
        ip: req.ip,
        userId: req.user.id,
        username: req.user.username
      });
      return res.status(500).json({ error: 'Internal Server Error', message: 'Erro na configuração de permissões do usuário.' });
    }

    // 3. Verificar se o recurso existe nas permissões do papel
    const resourcePermissions = rolePermissions[resource];
    if (!resourcePermissions) {
      logger.warn(`Acesso proibido: Papel '${userRole}' não tem permissões definidas para o recurso '${resource}'.`, {
        ip: req.ip,
        userId: req.user.id,
        username: req.user.username,
        resource: resource,
        action: action
      });
      return res.status(403).json({ error: 'Forbidden', message: `Você não tem permissão para acessar o recurso '${resource}'.` });
    }

    // 4. Verificar se a ação específica é permitida para o recurso
    if (!resourcePermissions.includes(action)) {
      logger.warn(`Acesso proibido: Papel '${userRole}' não tem permissão para a ação '${action}' no recurso '${resource}'.`, {
        ip: req.ip,
        userId: req.user.id,
        username: req.user.username,
        resource: resource,
        action: action
      });
      return res.status(403).json({ error: 'Forbidden', message: `Você não tem permissão para realizar a ação '${action}' no recurso '${resource}'.` });
    }

    // Se todas as verificações passarem, o usuário está autorizado
    logger.debug(`Acesso autorizado: Usuário '${req.user.username}' (${userRole}) para ${action} ${resource}.`, {
      userId: req.user.id,
      ip: req.ip,
      resource: resource,
      action: action
    });
    next();
  };
}

module.exports = {
  authorize
};