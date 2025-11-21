/**
 * admin.js - Painel Administrativo
 * Gerencia usuários, câmeras, tipificações e logs de auditoria
 */

class AdminPanel {
  constructor() {
    this.users = [];
    this.cameras = [];
    this.tipificacoes = [];
    this.auditLogs = [];
    this.init();
  }

  async init() {
    requireRole('admin', 'superadmin');
    this.setupEventListeners();
    await this.loadAllData();
  }

  setupEventListeners() {
    // Abas
    document.querySelectorAll('.tab-button').forEach(btn => {
      btn.addEventListener('click', (e) => this.switchTab(e.target.dataset.tab));
    });

    // Usuários
    document.getElementById('btnCreateUser').addEventListener('click', () => this.showUserModal());
    document.getElementById('btnSaveUser').addEventListener('click', () => this.saveUser());
    document.getElementById('userModal').addEventListener('click', (e) => {
      if (e.target.id === 'userModal') this.closeUserModal();
    });

    // Câmeras
    document.getElementById('btnEditCamera').addEventListener('click', () => this.editCamera());

    // Tipificações
    document.getElementById('btnCreateTipificacao').addEventListener('click', () => this.showTipificacaoModal());
    document.getElementById('btnSaveTipificacao').addEventListener('click', () => this.saveTipificacao());

    // Logout
    document.getElementById('btnLogout').addEventListener('click', () => auth.logout());
  }

  /**
   * Trocar aba
   */
  switchTab(tabName) {
    // Esconder todas as abas
    document.querySelectorAll('.tab-content').forEach(tab => {
      tab.style.display = 'none';
    });

    // Desativar todos os botões
    document.querySelectorAll('.tab-button').forEach(btn => {
      btn.classList.remove('active');
    });

    // Mostrar aba selecionada
    document.getElementById(`tab-${tabName}`).style.display = 'block';
    event.target.classList.add('active');
  }

  /**
   * Carregar todos os dados
   */
  async loadAllData() {
    try {
      await Promise.all([
        this.loadUsers(),
        this.loadCameras(),
        this.loadTipificacoes(),
        this.loadAuditLogs()
      ]);
    } catch (error) {
      this.showMessage(`❌ Erro ao carregar dados: ${error.message}`, 'error');
    }
  }

  /**
   * Carregar usuários
   */
  async loadUsers() {
    try {
      this.users = await api.getUsers();
      this.displayUsers();
    } catch (error) {
      console.error('Erro ao carregar usuários:', error.message);
    }
  }

  /**
   * Exibir usuários em tabela
   */
  displayUsers() {
    const tbody = document.querySelector('#usersTable tbody');
    tbody.innerHTML = '';

    this.users.forEach(user => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${user.id}</td>
        <td>${user.username}</td>
        <td><span class="badge badge-${user.role}">${user.role}</span></td>
        <td>
          <button class="btn btn-sm btn-primary" onclick="adminPanel.editUser(${user.id})">Editar</button>
          <button class="btn btn-sm btn-danger" onclick="adminPanel.deleteUser(${user.id})">Deletar</button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  /**
   * Mostrar modal de criar usuário
   */
  showUserModal(userId = null) {
    const modal = document.getElementById('userModal');
    const form = document.getElementById('userForm');

    if (userId) {
      const user = this.users.find(u => u.id === userId);
      document.getElementById('userId').value = user.id;
      document.getElementById('username').value = user.username;
      document.getElementById('role').value = user.role;
      document.getElementById('password').value = '';
      document.getElementById('userModalTitle').textContent = 'Editar Usuário';
    } else {
      form.reset();
      document.getElementById('userId').value = '';
      document.getElementById('userModalTitle').textContent = 'Criar Usuário';
    }

    modal.style.display = 'block';
  }

  /**
   * Fechar modal de usuário
   */
  closeUserModal() {
    document.getElementById('userModal').style.display = 'none';
  }

  /**
   * Salvar usuário
   */
  async saveUser() {
    const userId = document.getElementById('userId').value;
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;
    const role = document.getElementById('role').value;

    if (!username || !role) {
      this.showMessage('❌ Preencha todos os campos obrigatórios!', 'error');
      return;
    }

    try {
      const data = { username, role };
      if (password) data.password = password;

      if (userId) {
        await api.updateUser(userId, data);
        this.showMessage('✅ Usuário atualizado com sucesso!', 'success');
      } else {
        if (!password) {
          this.showMessage('❌ Senha é obrigatória para novo usuário!', 'error');
          return;
        }
        await api.createUser(data);
        this.showMessage('✅ Usuário criado com sucesso!', 'success');
      }

      this.closeUserModal();
      await this.loadUsers();
    } catch (error) {
      this.showMessage(`❌ Erro: ${error.message}`, 'error');
    }
  }

  /**
   * Editar usuário
   */
  editUser(userId) {
    this.showUserModal(userId);
  }

  /**
   * Deletar usuário
   */
  async deleteUser(userId) {
    if (!confirm('Tem certeza que deseja deletar este usuário?')) {
      return;
    }

    try {
      await api.deleteUser(userId);
      this.showMessage('✅ Usuário deletado com sucesso!', 'success');
      await this.loadUsers();
    } catch (error) {
      this.showMessage(`❌ Erro: ${error.message}`, 'error');
    }
  }

  /**
   * Carregar câmeras
   */
  async loadCameras() {
    try {
      this.cameras = await api.getCameras();
      this.displayCameras();
    } catch (error) {
      console.error('Erro ao carregar câmeras:', error.message);
    }
  }

  /**
   * Exibir câmeras
   */
  displayCameras() {
    const tbody = document.querySelector('#camerasTable tbody');
    tbody.innerHTML = '';

    this.cameras.forEach(camera => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${camera.camera_id}</td>
        <td>${camera.address || 'N/A'}</td>
        <td><span class="badge badge-${camera.status === 'Ativa' ? 'success' : 'danger'}">${camera.status}</span></td>
        <td>
          <button class="btn btn-sm btn-primary" onclick="adminPanel.editCamera(${camera.id})">Editar</button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  /**
   * Editar câmera
   */
  editCamera(cameraId) {
    const camera = this.cameras.find(c => c.id === cameraId);
    if (!camera) return;

    const address = prompt('Novo endereço da câmera:', camera.address || '');
    if (address === null) return;

    const status = confirm('Câmera ativa?') ? 'Ativa' : 'Inativa';

    this.updateCamera(cameraId, { address, status });
  }

  /**
   * Atualizar câmera
   */
  async updateCamera(cameraId, data) {
    try {
      await api.updateCamera(cameraId, data);
      this.showMessage('✅ Câmera atualizada com sucesso!', 'success');
      await this.loadCameras();
    } catch (error) {
      this.showMessage(`❌ Erro: ${error.message}`, 'error');
    }
  }

  /**
   * Carregar tipificações
   */
  async loadTipificacoes() {
    try {
      this.tipificacoes = await api.getTipificacoes();
      this.displayTipificacoes();
    } catch (error) {
      console.error('Erro ao carregar tipificações:', error.message);
    }
  }

  /**
   * Exibir tipificações
   */
  displayTipificacoes() {
    const tbody = document.querySelector('#tipificacoesTable tbody');
    tbody.innerHTML = '';

    this.tipificacoes.forEach(tip => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${tip.code}</td>
        <td>${tip.description}</td>
        <td>${tip.severity || 'N/A'}</td>
        <td>${tip.points || 0}</td>
        <td>
          <button class="btn btn-sm btn-primary" onclick="adminPanel.editTipificacao(${tip.id})">Editar</button>
          <button class="btn btn-sm btn-danger" onclick="adminPanel.deleteTipificacao(${tip.id})">Deletar</button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  /**
   * Mostrar modal de tipificação
   */
  showTipificacaoModal(tipId = null) {
    const modal = document.getElementById('tipificacaoModal');
    const form = document.getElementById('tipificacaoForm');

    if (tipId) {
      const tip = this.tipificacoes.find(t => t.id === tipId);
      document.getElementById('tipId').value = tip.id;
      document.getElementById('tipCode').value = tip.code;
      document.getElementById('tipDescription').value = tip.description;
      document.getElementById('tipSeverity').value = tip.severity || '';
      document.getElementById('tipPoints').value = tip.points || 0;
      document.getElementById('tipModalTitle').textContent = 'Editar Tipificação';
    } else {
      form.reset();
      document.getElementById('tipId').value = '';
      document.getElementById('tipModalTitle').textContent = 'Criar Tipificação';
    }

    modal.style.display = 'block';
  }

  /**
   * Salvar tipificação
   */
  async saveTipificacao() {
    const tipId = document.getElementById('tipId').value;
    const code = document.getElementById('tipCode').value;
    const description = document.getElementById('tipDescription').value;
    const severity = document.getElementById('tipSeverity').value;
    const points = document.getElementById('tipPoints').value;

    if (!code || !description) {
      this.showMessage('❌ Preencha todos os campos obrigatórios!', 'error');
      return;
    }

    try {
      const data = { code, description, severity, points };

      if (tipId) {
        await api.updateTipificacao(tipId, data);
        this.showMessage('✅ Tipificação atualizada!', 'success');
      } else {
        await api.createTipificacao(data);
        this.showMessage('✅ Tipificação criada!', 'success');
      }

      document.getElementById('tipificacaoModal').style.display = 'none';
      await this.loadTipificacoes();
    } catch (error) {
      this.showMessage(`❌ Erro: ${error.message}`, 'error');
    }
  }

  /**
   * Editar tipificação
   */
  editTipificacao(tipId) {
    this.showTipificacaoModal(tipId);
  }

  /**
   * Deletar tipificação
   */
  async deleteTipificacao(tipId) {
    if (!confirm('Tem certeza que deseja deletar esta tipificação?')) {
      return;
    }

    try {
      await api.deleteTipificacao(tipId);
      this.showMessage('✅ Tipificação deletada!', 'success');
      await this.loadTipificacoes();
    } catch (error) {
      this.showMessage(`❌ Erro: ${error.message}`, 'error');
    }
  }

  /**
   * Carregar logs de auditoria
   */
  async loadAuditLogs() {
    try {
      this.auditLogs = await api.getAuditLogs({ limit: 100 });
      this.displayAuditLogs();
    } catch (error) {
      console.error('Erro ao carregar logs:', error.message);
    }
  }

  /**
   * Exibir logs de auditoria
   */
  displayAuditLogs() {
    const tbody = document.querySelector('#auditLogsTable tbody');
    tbody.innerHTML = '';

    this.auditLogs.slice(0, 50).forEach(log => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${new Date(log.created_at).toLocaleString('pt-BR')}</td>
        <td>${log.user_id || 'N/A'}</td>
        <td>${log.action}</td>
        <td><span class="badge badge-${log.status === 'SUCCESS' ? 'success' : 'danger'}">${log.status}</span></td>
        <td>${log.error_message || '-'}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  /**
   * Exibir mensagem
   */
  showMessage(message, type = 'info') {
    const alertDiv = document.getElementById('alert');
    alertDiv.textContent = message;
    alertDiv.className = `alert alert-${type}`;
    alertDiv.style.display = 'block';

    setTimeout(() => {
      alertDiv.style.display = 'none';
    }, 5000);
  }
}

// Instância global
let adminPanel;

document.addEventListener('DOMContentLoaded', () => {
  adminPanel = new AdminPanel();
});