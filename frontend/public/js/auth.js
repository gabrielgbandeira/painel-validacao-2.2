/**
 * auth.js - Gerenciamento de Autenticação e Autorização
 * Controla login, logout, verificação de token e permissões
 */

class AuthManager {
  constructor() {
    this.user = null;
    this.token = localStorage.getItem('token');
    this.loadUser();
  }

  /**
   * Carregar usuário do localStorage
   */
  loadUser() {
    const userJSON = localStorage.getItem('user');
    if (userJSON) {
      try {
        this.user = JSON.parse(userJSON);
      } catch (error) {
        console.error('Erro ao carregar usuário:', error);
        this.logout();
      }
    }
  }

  /**
   * Fazer login
   */
  async login(username, password) {
    try {
      const response = await api.login(username, password);

      this.user = response.user;
      this.token = response.token;

      // Salvar no localStorage
      localStorage.setItem('token', response.token);
      localStorage.setItem('user', JSON.stringify(response.user));

      console.log(`✅ Login bem-sucedido: ${username} (${response.user.role})`);
      return response;
    } catch (error) {
      console.error('❌ Erro no login:', error.message);
      throw error;
    }
  }

  /**
   * Fazer logout
   */
  async logout() {
    try {
      await api.logout();
    } catch (error) {
      console.warn('Erro ao fazer logout na API:', error.message);
    } finally {
      this.user = null;
      this.token = null;
      localStorage.removeItem('token');
      localStorage.removeItem('user');
      window.location.href = '/login.html';
    }
  }

  /**
   * Verificar se usuário está autenticado
   */
  isAuthenticated() {
    return !!this.token && !!this.user;
  }

  /**
   * Obter usuário atual
   */
  getUser() {
    return this.user;
  }

  /**
   * Obter role do usuário
   */
  getRole() {
    return this.user?.role || null;
  }

  /**
   * Verificar se usuário tem um papel específico
   */
  hasRole(role) {
    return this.user?.role === role;
  }

  /**
   * Verificar se usuário tem permissão para uma ação
   */
  hasPermission(resource, action) {
    const permissions = {
      superadmin: {
        users: ['create', 'read', 'update', 'delete', 'list'],
        evidences: ['create', 'read', 'update', 'delete', 'list'],
        infractions: ['create', 'read', 'update', 'delete', 'list'],
        cameras: ['create', 'read', 'update', 'delete', 'list'],
        tipificacoes: ['create', 'read', 'update', 'delete', 'list'],
        reports: ['read', 'export'],
        audit_logs: ['read', 'export'],
        system: ['restart_workers', 'view_health', 'manage_config']
      },
      admin: {
        users: ['read', 'update', 'list'],
        evidences: ['read', 'list'],
        infractions: ['read', 'list'],
        cameras: ['read', 'update', 'list'],
        tipificacoes: ['read', 'list'],
        reports: ['read', 'export'],
        audit_logs: ['read'],
        system: ['view_health']
      },
      autuador: {
        evidences: ['read', 'list'],
        infractions: ['create', 'read', 'list'],
        tipificacoes: ['read', 'list'],
        reports: ['read']
      },
      processamento: {
        evidences: ['read', 'update', 'list'],
        cameras: ['read', 'list'],
        tipificacoes: ['read', 'list'],
        reports: ['read']
      }
    };

    const rolePermissions = permissions[this.getRole()];
    if (!rolePermissions) return false;

    const resourcePermissions = rolePermissions[resource];
    return resourcePermissions && resourcePermissions.includes(action);
  }

  /**
   * Verificar se token está expirado
   */
  isTokenExpired() {
    if (!this.token) return true;

    try {
      const payload = JSON.parse(atob(this.token.split('.')[1]));
      const expirationTime = payload.exp * 1000; // Converter para ms
      return Date.now() >= expirationTime;
    } catch (error) {
      return true;
    }
  }

  /**
   * Renovar token (se implementado no backend)
   */
  async refreshToken() {
    try {
      const response = await api.post('/auth/refresh', {});
      this.token = response.token;
      localStorage.setItem('token', response.token);
      return response;
    } catch (error) {
      console.error('Erro ao renovar token:', error.message);
      this.logout();
    }
  }
}

// Instância global
const auth = new AuthManager();

/**
 * Middleware de Autenticação - Proteger páginas
 */
function requireAuth() {
  if (!auth.isAuthenticated()) {
    window.location.href = '/login.html';
  }

  if (auth.isTokenExpired()) {
    auth.logout();
  }
}

/**
 * Middleware de Autorização - Verificar papel
 */
function requireRole(...roles) {
  requireAuth();

  if (!roles.includes(auth.getRole())) {
    alert('❌ Acesso negado. Você não tem permissão para acessar esta página.');
    window.location.href = '/';
  }
}

/**
 * Middleware de Permissão - Verificar ação específica
 */
function requirePermission(resource, action) {
  requireAuth();

  if (!auth.hasPermission(resource, action)) {
    alert(`❌ Acesso negado. Você não tem permissão para ${action} ${resource}.`);
    window.location.href = '/';
  }
}