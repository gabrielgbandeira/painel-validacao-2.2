/**
 * @file backend/config/roles.js
 * @description Define a hierarquia de papéis (roles) e suas permissões granulares
 *              para o sistema Painel Validação 2.2. Este arquivo é crucial para
 *              a segurança e o controle de acesso baseado em papéis (RBAC).
 *
 *              A estrutura de permissões permite definir quais ações (ex: 'create', 'read', 'update', 'delete', 'list')
 *              cada papel pode executar em cada recurso (ex: 'users', 'evidences', 'infractions').
 *
 *              Hierarquia de Papéis:
 *              - SUPERADMIN: Acesso total ao sistema, incluindo gestão de usuários e configurações.
 *              - ADMIN: Gestão operacional, pode gerenciar usuários (exceto superadmin), câmeras, tipificações e relatórios.
 *              - AUTUADOR: Focado na autuação de infrações, pode visualizar evidências e criar infrações.
 *              - PROCESSAMENTO: Focado na validação de imagens, pode visualizar e atualizar o status das evidências.
 */

/**
 * @constant {object} ROLES
 * @description Define os papéis disponíveis no sistema.
 */
const ROLES = {
  SUPERADMIN: 'superadmin',
  ADMIN: 'admin',
  AUTUADOR: 'autuador',
  PROCESSAMENTO: 'processamento'
};

/**
 * @constant {object} PERMISSIONS
 * @description Matriz de permissões que mapeia cada papel para um conjunto de recursos
 *              e as ações permitidas em cada recurso.
 *
 *              Exemplo de estrutura:
 *              {
 *                [ROLE_NAME]: {
 *                  resource_name: ['action1', 'action2', ...],
 *                  another_resource: ['action3', 'action4', ...]
 *                }
 *              }
 */
const PERMISSIONS = {
  /**
   * @property {object} SUPERADMIN
   * @description Permissões para o papel de Super Administrador.
   *              Possui acesso total a todos os recursos e ações do sistema.
   */
  [ROLES.SUPERADMIN]: {
    users: ['create', 'read', 'update', 'delete', 'list'],
    evidences: ['create', 'read', 'update', 'delete', 'list'],
    infractions: ['create', 'read', 'update', 'delete', 'list'],
    cameras: ['create', 'read', 'update', 'delete', 'list'],
    tipificacoes: ['create', 'read', 'update', 'delete', 'list'],
    reports: ['read', 'export', 'generate'],
    audit_logs: ['read', 'export'],
    suggestions: ['create', 'read', 'update', 'list'], // Pode criar, ler, atualizar status e listar sugestões
    system: ['restart_workers', 'view_health', 'manage_config', 'manage_ftp', 'manage_cleanup'] // Ações de controle de sistema
  },

  /**
   * @property {object} ADMIN
   * @description Permissões para o papel de Administrador.
   *              Focado na gestão operacional, com acesso a usuários (exceto superadmin),
   *              câmeras, tipificações e relatórios.
   */
  [ROLES.ADMIN]: {
    users: ['read', 'update', 'list'], // Pode ler, atualizar e listar usuários, mas não criar/deletar
    evidences: ['read', 'list'], // Pode visualizar evidências
    infractions: ['read', 'list'], // Pode visualizar infrações
    cameras: ['create', 'read', 'update', 'delete', 'list'], // Gerencia câmeras
    tipificacoes: ['create', 'read', 'update', 'delete', 'list'], // Gerencia tipificações
    reports: ['read', 'export', 'generate'], // Pode ler, exportar e gerar relatórios
    audit_logs: ['read'], // Pode ler logs de auditoria
    suggestions: ['read', 'update', 'list'], // Pode ler, atualizar status e listar sugestões
    system: ['view_health'] // Pode visualizar o status de saúde do sistema
  },

  /**
   * @property {object} AUTUADOR
   * @description Permissões para o papel de Autuador.
   *              Focado na autuação de infrações.
   */
  [ROLES.AUTUADOR]: {
    evidences: ['read', 'list'], // Pode visualizar evidências para autuar
    infractions: ['create', 'read', 'list'], // Pode criar e visualizar infrações
    tipificacoes: ['read', 'list'], // Pode consultar tipificações
    reports: ['read'], // Pode visualizar relatórios (geralmente os próprios)
    suggestions: ['create', 'read', 'list'] // Pode criar, ler e listar suas próprias sugestões
  },

  /**
   * @property {object} PROCESSAMENTO
   * @description Permissões para o papel de Processamento.
   *              Focado na validação e descarte de imagens.
   */
  [ROLES.PROCESSAMENTO]: {
    evidences: ['read', 'update', 'list'], // Pode ler, atualizar (validar/descartar) e listar evidências
    cameras: ['read', 'list'], // Pode consultar câmeras
    tipificacoes: ['read', 'list'], // Pode consultar tipificações
    reports: ['read'], // Pode visualizar relatórios (geralmente os próprios)
    suggestions: ['create', 'read', 'list'] // Pode criar, ler e listar suas próprias sugestões
  }
};

/**
 * @function checkPermission
 * @description Verifica se um determinado papel tem permissão para executar uma ação em um recurso.
 * @param {string} role - O papel do usuário (ex: 'admin', 'autuador').
 * @param {string} resource - O recurso que está sendo acessado (ex: 'users', 'evidences').
 * @param {string} action - A ação que o usuário tenta executar (ex: 'create', 'read', 'update').
 * @returns {boolean} - Retorna true se o papel tiver a permissão, false caso contrário.
 *
 * @example
 * // Exemplo de uso em um middleware:
 * const { checkPermission } = require('../config/roles');
 *
 * function authorize(resource, action) {
 *   return (req, res, next) => {
 *     if (!req.user || !req.user.role) {
 *       return res.status(401).json({ error: 'Não autorizado: Papel do usuário não encontrado.' });
 *     }
 *     if (checkPermission(req.user.role, resource, action)) {
 *       next();
 *     } else {
 *       return res.status(403).json({ error: `Acesso negado: Você não tem permissão para ${action} ${resource}.` });
 *     }
 *   };
 * }
 */
function checkPermission(role, resource, action) {
  // Verifica se o papel existe na matriz de permissões
  if (!PERMISSIONS[role]) {
    return false;
  }
  // Obtém as permissões específicas para o papel
  const rolePermissions = PERMISSIONS[role];
  // Verifica se o recurso está definido para este papel
  if (!rolePermissions[resource]) {
    return false;
  }
  // Verifica se a ação está incluída nas permissões do recurso
  return rolePermissions[resource].includes(action);
}

/**
 * @function getPermissions
 * @description Retorna todas as permissões associadas a um determinado papel.
 * @param {string} role - O papel do usuário.
 * @returns {object} - Um objeto contendo as permissões do papel, ou um objeto vazio se o papel não for encontrado.
 *
 * @example
 * // Exemplo de uso para exibir permissões na interface do usuário:
 * const { getPermissions } = require('../config/roles');
 * const userPermissions = getPermissions(req.user.role);
 * console.log(userPermissions); // { users: ['read', 'update', 'list'], ... }
 */
function getPermissions(role) {
  return PERMISSIONS[role] || {};
}

/**
 * @function isValidRole
 * @description Verifica se uma string de papel é um papel válido definido no sistema.
 * @param {string} role - A string do papel a ser validada.
 * @returns {boolean} - Retorna true se o papel for válido, false caso contrário.
 *
 * @example
 * // Exemplo de uso ao criar ou atualizar um usuário:
 * const { isValidRole } = require('../config/roles');
 * if (!isValidRole(newRole)) {
 *   throw new Error('Papel inválido fornecido.');
 * }
 */
function isValidRole(role) {
  return Object.values(ROLES).includes(role);
}

/**
 * @exports {object}
 * @description Exporta as constantes e funções para serem utilizadas em outras partes do backend.
 */
module.exports = {
  ROLES,
  PERMISSIONS,
  checkPermission,
  getPermissions,
  isValidRole
};