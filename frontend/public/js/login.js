/**
 * login.js - Gerenciamento de Autenticação e Login
 * Controla o fluxo de login, validação e redirecionamento
 */

class LoginManager {
  constructor() {
    this.loginForm = document.getElementById('loginForm');
    this.usernameInput = document.getElementById('username');
    this.passwordInput = document.getElementById('password');
    this.rememberMeCheckbox = document.getElementById('rememberMe');
    this.btnLogin = document.getElementById('btnLogin');
    this.alertDiv = document.getElementById('alert');
    
    this.init();
  }

  init() {
    this.setupEventListeners();
    this.loadSavedCredentials();
    this.checkAlreadyAuthenticated();
  }

  setupEventListeners() {
    this.loginForm.addEventListener('submit', (e) => this.handleLogin(e));
    this.passwordInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        this.loginForm.dispatchEvent(new Event('submit'));
      }
    });
  }

  /**
   * Carregar credenciais salvas
   */
  loadSavedCredentials() {
    const savedUsername = localStorage.getItem('savedUsername');
    const savedRememberMe = localStorage.getItem('rememberMe');

    if (savedRememberMe === 'true' && savedUsername) {
      this.usernameInput.value = savedUsername;
      this.rememberMeCheckbox.checked = true;
    }
  }

  /**
   * Verificar se já está autenticado
   */
  checkAlreadyAuthenticated() {
    if (localStorage.getItem('token') && !this.isTokenExpired()) {
      window.location.href = 'hub.html';
    }
  }

  /**
   * Verificar se token está expirado
   */
  isTokenExpired() {
    const token = localStorage.getItem('token');
    if (!token) return true;

    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      const expirationTime = payload.exp * 1000;
      return Date.now() >= expirationTime;
    } catch (error) {
      return true;
    }
  }

  /**
   * Fazer login
   */
  async handleLogin(e) {
    e.preventDefault();

    const username = this.usernameInput.value.trim();
    const password = this.passwordInput.value;

    if (!username || !password) {
      this.showAlert('❌ Preencha todos os campos!', 'danger');
      return;
    }

    try {
      this.btnLogin.disabled = true;
      this.btnLogin.classList.add('loading');

      const response = await api.login(username, password);

      // Validar resposta
      if (!response.token || !response.user) {
        throw new Error('Resposta inválida do servidor');
      }

      // Salvar credenciais se "Lembrar-me" estiver marcado
      if (this.rememberMeCheckbox.checked) {
        localStorage.setItem('savedUsername', username);
        localStorage.setItem('rememberMe', 'true');
      } else {
        localStorage.removeItem('savedUsername');
        localStorage.removeItem('rememberMe');
      }

      console.log(`✅ Login bem-sucedido para: ${username} (${response.user.role})`);
      this.showAlert('✅ Login bem-sucedido! Redirecionando...', 'success');

      // Redirecionar para hub após 1 segundo
      setTimeout(() => {
        window.location.href = 'hub.html';
      }, 1000);

    } catch (error) {
      console.error('Erro no login:', error.message);
      this.showAlert(`❌ ${error.message}`, 'danger');
      this.btnLogin.disabled = false;
      this.btnLogin.classList.remove('loading');
      this.passwordInput.value = '';
      this.passwordInput.focus();
    }
  }

  /**
   * Mostrar alerta
   */
  showAlert(message, type = 'info') {
    this.alertDiv.textContent = message;
    this.alertDiv.className = `alert alert-${type}`;
    this.alertDiv.style.display = 'block';

    setTimeout(() => {
      this.alertDiv.style.display = 'none';
    }, 5000);
  }
}

// Inicializar quando DOM estiver pronto
document.addEventListener('DOMContentLoaded', () => {
  new LoginManager();
});