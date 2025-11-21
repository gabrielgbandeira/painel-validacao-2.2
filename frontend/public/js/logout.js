/**
 * logout.js - Gerenciamento de Logout
 * Controla o processo de logout e limpeza de dados
 */

class LogoutManager {
  /**
   * Fazer logout
   */
  static async logout() {
    try {
      console.log('🔐 Iniciando logout...');

      // Tentar fazer logout na API
      try {
        await api.logout();
      } catch (error) {
        console.warn('⚠️ Erro ao fazer logout na API:', error.message);
      }

      // Limpar dados locais
      this.clearLocalData();

      // Redirecionar para login
      console.log('✅ Logout bem-sucedido');
      window.location.href = 'login.html';

    } catch (error) {
      console.error('❌ Erro durante logout:', error.message);
      // Forçar logout mesmo com erro
      this.clearLocalData();
      window.location.href = 'login.html';
    }
  }

  /**
   * Limpar dados locais
   */
  static clearLocalData() {
    // Limpar localStorage
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    localStorage.removeItem('rememberMe');

    // Limpar sessionStorage
    sessionStorage.clear();

    // Limpar cookies (se houver)
    this.clearCookies();

    console.log('✅ Dados locais limpos');
  }

  /**
   * Limpar cookies
   */
  static clearCookies() {
    document.cookie.split(';').forEach((c) => {
      const eqPos = c.indexOf('=');
      const name = eqPos > -1 ? c.substr(0, eqPos).trim() : c.trim();
      document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
    });
  }

  /**
   * Logout automático por inatividade
   */
  static setupInactivityLogout(timeoutMinutes = 30) {
    let inactivityTimer;

    const resetTimer = () => {
      clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        console.warn('⚠️ Sessão expirada por inatividade');
        this.logout();
      }, timeoutMinutes * 60 * 1000);
    };

    // Resetar timer em atividades do usuário
    document.addEventListener('mousemove', resetTimer);
    document.addEventListener('keypress', resetTimer);
    document.addEventListener('click', resetTimer);
    document.addEventListener('scroll', resetTimer);

    // Iniciar timer
    resetTimer();
  }

  /**
   * Logout ao fechar a aba/janela
   */
  static setupLogoutOnWindowClose() {
    window.addEventListener('beforeunload', (e) => {
      // Apenas mostrar confirmação se estiver autenticado
      if (localStorage.getItem('token')) {
        e.preventDefault();
        e.returnValue = 'Tem certeza que deseja sair?';
      }
    });

    window.addEventListener('unload', () => {
      // Opcional: fazer logout ao fechar a aba
      // this.logout();
    });
  }

  /**
   * Logout ao detectar token expirado
   */
  static setupTokenExpirationCheck(checkIntervalSeconds = 60) {
    setInterval(() => {
      if (auth.isAuthenticated() && auth.isTokenExpired()) {
        console.warn('⚠️ Token expirado, fazendo logout...');
        this.logout();
      }
    }, checkIntervalSeconds * 1000);
  }
}

// Adicionar método global para logout
window.logout = () => LogoutManager.logout();

// Inicializar verificações de logout quando autenticado
document.addEventListener('DOMContentLoaded', () => {
  if (localStorage.getItem('token')) {
    // Logout por inatividade (30 minutos)
    LogoutManager.setupInactivityLogout(30);

    // Verificar token expirado a cada minuto
    LogoutManager.setupTokenExpirationCheck(60);

    // Confirmação ao fechar janela
    LogoutManager.setupLogoutOnWindowClose();
  }
});