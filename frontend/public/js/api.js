/**
 * api.js - Cliente HTTP para comunicação com Backend
 * Gerencia todas as requisições à API REST
 * Inclui tratamento de erros, retry logic e token JWT
 */

class APIClient {
  constructor(baseURL = 'http://localhost:3002/api') {
    this.baseURL = baseURL;
    this.token = localStorage.getItem('token');
    this.maxRetries = 3;
    this.retryDelay = 1000; // ms
  }

  /**
   * Configurar token JWT
   */
  setToken(token) {
    this.token = token;
    localStorage.setItem('token', token);
  }

  /**
   * Obter token JWT
   */
  getToken() {
    return this.token || localStorage.getItem('token');
  }

  /**
   * Limpar token (logout)
   */
  clearToken() {
    this.token = null;
    localStorage.removeItem('token');
  }

  /**
   * Fazer requisição HTTP com retry logic
   */
  async request(method, endpoint, data = null, retries = 0) {
    try {
      const url = `${this.baseURL}${endpoint}`;
      const options = {
        method,
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${this.getToken()}`
        }
      };

      if (data && (method === 'POST' || method === 'PUT')) {
        options.body = JSON.stringify(data);
      }

      const response = await fetch(url, options);

      // Token expirado
      if (response.status === 401) {
        this.clearToken();
        window.location.href = '/login.html';
        throw new Error('Token expirado. Faça login novamente.');
      }

      // Erro de permissão
      if (response.status === 403) {
        throw new Error('Acesso negado. Você não tem permissão para esta ação.');
      }

      // Erro do servidor
      if (!response.ok) {
        const errorData = await response.json();
        throw new Error(errorData.error || `Erro ${response.status}: ${response.statusText}`);
      }

      return await response.json();
    } catch (error) {
      // Retry logic para erros de rede
      if (retries < this.maxRetries && error.message.includes('Failed to fetch')) {
        console.warn(`Tentativa ${retries + 1}/${this.maxRetries} - Aguardando ${this.retryDelay}ms...`);
        await new Promise(resolve => setTimeout(resolve, this.retryDelay));
        return this.request(method, endpoint, data, retries + 1);
      }

      console.error(`[API Error] ${method} ${endpoint}:`, error.message);
      throw error;
    }
  }

  /**
   * GET - Obter dados
   */
  async get(endpoint) {
    return this.request('GET', endpoint);
  }

  /**
   * POST - Criar dados
   */
  async post(endpoint, data) {
    return this.request('POST', endpoint, data);
  }

  /**
   * PUT - Atualizar dados
   */
  async put(endpoint, data) {
    return this.request('PUT', endpoint, data);
  }

  /**
   * DELETE - Deletar dados
   */
  async delete(endpoint) {
    return this.request('DELETE', endpoint);
  }

  // ========== ENDPOINTS DE AUTENTICAÇÃO ==========

  async login(username, password) {
    const response = await this.request('POST', '/auth/login', { username, password });
    if (response.token) {
      this.setToken(response.token);
    }
    return response;
  }

  async logout() {
    this.clearToken();
    return this.request('POST', '/auth/logout');
  }

  // ========== ENDPOINTS DE SAÚDE ==========

  async getHealth() {
    return this.get('/health');
  }

  // ========== ENDPOINTS DE EVIDÊNCIAS ==========

  async getEvidences(status = 'Pendente') {
    return this.get(`/evidences?status=${status}`);
  }

  async getEvidenceById(id) {
    return this.get(`/evidences/${id}`);
  }

  async updateEvidence(id, data) {
    return this.put(`/evidences/${id}`, data);
  }

  async validateEvidence(id, licensePlate) {
    return this.put(`/evidences/${id}`, {
      action: 'validar',
      license_plate: licensePlate
    });
  }

  async rejectEvidence(id, reason) {
    return this.put(`/evidences/${id}`, {
      action: 'descartar',
      reason
    });
  }

  // ========== ENDPOINTS DE AUTUAÇÃO ==========

  async getAutuacaoQueue() {
    return this.get('/autuacoes/queue');
  }

  async createAutuacao(data) {
    return this.post('/autuacoes', data);
  }

  async getAutuacaoById(id) {
    return this.get(`/autuacoes/${id}`);
  }

  async discardAutuacao(id) {
    return this.put(`/autuacoes/${id}`, { action: 'discard' });
  }

  // ========== ENDPOINTS DE USUÁRIOS ==========

  async getUsers() {
    return this.get('/users');
  }

  async getUserById(id) {
    return this.get(`/users/${id}`);
  }

  async createUser(data) {
    return this.post('/users', data);
  }

  async updateUser(id, data) {
    return this.put(`/users/${id}`, data);
  }

  async deleteUser(id) {
    return this.delete(`/users/${id}`);
  }

  // ========== ENDPOINTS DE CÂMERAS ==========

  async getCameras() {
    return this.get('/cameras');
  }

  async updateCamera(id, data) {
    return this.put(`/cameras/${id}`, data);
  }

  // ========== ENDPOINTS DE TIPIFICAÇÕES ==========

  async getTipificacoes() {
    return this.get('/tipificacoes');
  }

  async createTipificacao(data) {
    return this.post('/tipificacoes', data);
  }

  async updateTipificacao(id, data) {
    return this.put(`/tipificacoes/${id}`, data);
  }

  async deleteTipificacao(id) {
    return this.delete(`/tipificacoes/${id}`);
  }

  // ========== ENDPOINTS DE RELATÓRIOS ==========

  async getReports() {
    return this.get('/reports');
  }

  async generateReport(data) {
    return this.post('/reports/generate', data);
  }

  // ========== ENDPOINTS DE AUDITORIA ==========

  async getAuditLogs(filters = {}) {
    const params = new URLSearchParams(filters);
    return this.get(`/audit-logs?${params.toString()}`);
  }

  // ========== ENDPOINTS DE INTEGRAÇÃO ==========

  async getIntegrationAutuations() {
    return this.get('/integration/autuations');
  }
}

// Instância global
const api = new APIClient();