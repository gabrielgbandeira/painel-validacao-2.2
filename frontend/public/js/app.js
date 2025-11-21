/**
 * app.js - Aplicação Principal
 * Gerencia inicialização global, configurações e utilitários
 */

class App {
  constructor() {
    this.config = {
      apiBaseURL: 'http://localhost:3002/api',
      tokenRefreshInterval: 5 * 60 * 1000, // 5 minutos
      requestTimeout: 30000, // 30 segundos
      maxRetries: 3,
      retryDelay: 1000
    };

    this.init();
  }

  init() {
    this.setupGlobalErrorHandling();
    this.setupTokenRefresh();
    this.setupNetworkStatusListener();
    this.setupConsoleLogging();
  }

  /**
   * Configurar tratamento global de erros
   */
  setupGlobalErrorHandling() {
    window.addEventListener('error', (event) => {
      console.error('❌ Erro global:', event.error);
      this.showGlobalAlert(`Erro: ${event.error.message}`, 'danger');
    });

    window.addEventListener('unhandledrejection', (event) => {
      console.error('❌ Promise rejeitada não tratada:', event.reason);
      this.showGlobalAlert(`Erro: ${event.reason.message || event.reason}`, 'danger');
    });
  }

  /**
   * Configurar renovação automática de token
   */
  setupTokenRefresh() {
    setInterval(() => {
      if (auth.isAuthenticated() && auth.isTokenExpired()) {
        console.warn('⚠️ Token expirado, fazendo logout...');
        auth.logout();
      }
    }, this.config.tokenRefreshInterval);
  }

  /**
   * Configurar listener de status de rede
   */
  setupNetworkStatusListener() {
    window.addEventListener('online', () => {
      console.log('✅ Conexão restaurada');
      this.showGlobalAlert('✅ Conexão restaurada', 'success');
    });

    window.addEventListener('offline', () => {
      console.warn('⚠️ Sem conexão com a internet');
      this.showGlobalAlert('⚠️ Sem conexão com a internet', 'warning');
    });
  }

  /**
   * Configurar logging no console
   */
  setupConsoleLogging() {
    const originalLog = console.log;
    const originalError = console.error;
    const originalWarn = console.warn;

    console.log = (...args) => {
      originalLog('[LOG]', ...args);
    };

    console.error = (...args) => {
      originalError('[ERROR]', ...args);
    };

    console.warn = (...args) => {
      originalWarn('[WARN]', ...args);
    };
  }

  /**
   * Mostrar alerta global
   */
  showGlobalAlert(message, type = 'info') {
    // Criar elemento de alerta se não existir
    let alertContainer = document.getElementById('globalAlertContainer');
    if (!alertContainer) {
      alertContainer = document.createElement('div');
      alertContainer.id = 'globalAlertContainer';
      alertContainer.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        z-index: 9999;
        max-width: 400px;
      `;
      document.body.appendChild(alertContainer);
    }

    const alertDiv = document.createElement('div');
    alertDiv.className = `alert alert-${type}`;
    alertDiv.textContent = message;
    alertDiv.style.cssText = `
      margin-bottom: 10px;
      animation: slideInDown 300ms ease-in-out;
    `;

    alertContainer.appendChild(alertDiv);

    setTimeout(() => {
      alertDiv.remove();
    }, 5000);
  }

  /**
   * Obter configuração
   */
  getConfig(key) {
    return this.config[key];
  }

  /**
   * Definir configuração
   */
  setConfig(key, value) {
    this.config[key] = value;
  }
}

// Instância global
const app = new App();