/**
 * hub.js - Dashboard Principal
 * Exibe estatísticas, ações rápidas e status do sistema
 */

class HubDashboard {
  constructor() {
    this.refreshInterval = 30000; // 30 segundos
    this.init();
  }

  async init() {
    requireAuth();
    this.setupEventListeners();
    this.updateUserInfo();
    await this.loadDashboardData();
    
    // Atualizar dados periodicamente
    setInterval(() => this.loadDashboardData(), this.refreshInterval);
  }

  setupEventListeners() {
    document.getElementById('btnLogout').addEventListener('click', () => auth.logout());

    // Atualizar dados ao focar na janela
    window.addEventListener('focus', () => this.loadDashboardData());
  }

  /**
   * Atualizar informações do usuário
   */
  updateUserInfo() {
    const user = auth.getUser();
    document.getElementById('userName').textContent = user?.username || 'Usuário';
    document.getElementById('userRole').textContent = this.getRoleLabel(user?.role);
  }

  /**
   * Obter label do papel
   */
  getRoleLabel(role) {
    const labels = {
      'superadmin': '🔐 SUPERADMIN',
      'admin': '👨 ADMIN',
      'autuador': '🚨 AUTUADOR',
      'processamento': '📋 PROCESSAMENTO'
    };
    return labels[role] || role?.toUpperCase() || 'N/A';
  }

  /**
   * Carregar dados do dashboard
   */
  async loadDashboardData() {
    try {
      // Carregar health check
      const health = await api.getHealth();
      this.updateHealthStatus(health);

      // Carregar evidências pendentes
      try {
        const evidences = await api.getEvidences('Pendente');
        document.getElementById('statPending').textContent = evidences.length || 0;
      } catch (error) {
        console.warn('Erro ao carregar evidências:', error.message);
      }

      // Carregar evidências validadas
      try {
        if (auth.hasPermission('infractions', 'read')) {
          const autuacoes = await api.getAutuacaoQueue();
          const validatedCount = autuacoes.data?.length || autuacoes.length || 0;
          document.getElementById('statValidated').textContent = validatedCount;
        }
      } catch (error) {
        console.warn('Erro ao carregar autuações:', error.message);
      }

      // Carregar câmeras
      try {
        if (auth.hasPermission('cameras', 'read')) {
          const cameras = await api.getCameras();
          const activeCameras = cameras.filter(c => c.status === 'Ativa').length;
          document.getElementById('statCameras').textContent = activeCameras;
        }
      } catch (error) {
        console.warn('Erro ao carregar câmeras:', error.message);
      }

      // Carregar logs de auditoria para atividade recente
      try {
        if (auth.hasPermission('audit_logs', 'read')) {
          await this.loadRecentActivity();
        }
      } catch (error) {
        console.warn('Erro ao carregar atividades:', error.message);
      }

    } catch (error) {
      console.error('Erro ao carregar dados do dashboard:', error.message);
    }
  }

  /**
   * Atualizar status de saúde do sistema
   */
  updateHealthStatus(health) {
    // Status do Banco de Dados
    const dbStatus = health.database?.connected ? 'Online' : 'Offline';
    const dbColor = health.database?.connected ? '#28a745' : '#dc3545';
    document.getElementById('dbStatus').textContent = dbStatus;
    document.getElementById('dbStatus').style.color = dbColor;

    // Status da API
    document.getElementById('apiStatus').textContent = 'Online';
    document.getElementById('apiStatus').style.color = '#28a745';

    // Status da Ingestion (FTP)
    const ingestionActive = health.database?.isIngestionActive ? 'Online' : 'Offline';
    const ingestionColor = health.database?.isIngestionActive ? '#28a745' : '#ffc107';
    document.getElementById('ftpStatus').textContent = ingestionActive;
    document.getElementById('ftpStatus').style.color = ingestionColor;

    // Status do Cleanup Worker
    document.getElementById('cleanupStatus').textContent = 'Online';
    document.getElementById('cleanupStatus').style.color = '#28a745';
  }

  /**
   * Carregar atividade recente
   */
  async loadRecentActivity() {
    try {
      const logs = await api.getAuditLogs({ limit: 10 });
      this.displayRecentActivity(logs);
    } catch (error) {
      console.error('Erro ao carregar atividades:', error.message);
    }
  }

  /**
   * Exibir atividade recente
   */
  displayRecentActivity(logs) {
    const activityList = document.getElementById('activityList');

    if (!logs || logs.length === 0) {
      activityList.innerHTML = '<div style="text-align: center; color: #6c757d; padding: 20px;">Nenhuma atividade recente</div>';
      return;
    }

    activityList.innerHTML = logs.slice(0, 5).map(log => {
      const timestamp = new Date(log.created_at).toLocaleString('pt-BR');
      const statusBadge = log.status === 'SUCCESS' 
        ? '<span class="activity-badge badge-success">✓ Sucesso</span>'
        : '<span class="activity-badge badge-danger">✗ Erro</span>';

      return `
        <div class="activity-item">
          <div class="activity-text">
            <strong>${log.action}</strong>
            <div class="activity-time">${timestamp}</div>
          </div>
          ${statusBadge}
        </div>
      `;
    }).join('');
  }
}

// Inicializar quando DOM estiver pronto
document.addEventListener('DOMContentLoaded', () => {
  new HubDashboard();
});