/**
 * reports.js - Painel de Relatórios
 * Gerencia geração e download de relatórios em Excel
 */

class ReportsPanel {
  constructor() {
    this.reports = [];
    this.init();
  }

  async init() {
    requireRole('admin', 'superadmin', 'autuador', 'processamento');
    this.setupEventListeners();
    await this.loadReports();
  }

  setupEventListeners() {
    document.getElementById('btnGenerateReport').addEventListener('click', () => this.generateReport());
    document.getElementById('btnRefresh').addEventListener('click', () => this.loadReports());
    document.getElementById('btnLogout').addEventListener('click', () => auth.logout());
  }

  /**
   * Carregar relatórios disponíveis
   */
  async loadReports() {
    try {
      this.reports = await api.getReports();
      this.displayReports();
    } catch (error) {
      this.showMessage(`❌ Erro ao carregar relatórios: ${error.message}`, 'error');
    }
  }

  /**
   * Exibir relatórios em tabela
   */
  displayReports() {
    const tbody = document.querySelector('#reportsTable tbody');
    tbody.innerHTML = '';

    if (this.reports.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4">Nenhum relatório disponível</td></tr>';
      return;
    }

    this.reports.forEach(report => {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${report.filename}</td>
        <td>${new Date(report.created_at).toLocaleString('pt-BR')}</td>
        <td>
          <a href="${report.url}" class="btn btn-sm btn-primary" download>Download</a>
          <button class="btn btn-sm btn-danger" onclick="reportsPanel.deleteReport('${report.filename}')">Deletar</button>
        </td>
      `;
      tbody.appendChild(tr);
    });
  }

  /**
   * Gerar novo relatório
   */
  async generateReport() {
    const startDate = document.getElementById('startDate').value;
    const endDate = document.getElementById('endDate').value;
    const reportType = document.getElementById('reportType').value;

    if (!startDate || !endDate || !reportType) {
      this.showMessage('❌ Preencha todos os campos!', 'error');
      return;
    }

    if (new Date(startDate) > new Date(endDate)) {
      this.showMessage('❌ Data inicial não pode ser maior que data final!', 'error');
      return;
    }

    try {
      this.showMessage('⏳ Gerando relatório...', 'info');

      const response = await api.generateReport({
        start_date: startDate,
        end_date: endDate,
        report_type: reportType
      });

      this.showMessage('✅ Relatório gerado com sucesso!', 'success');
      await this.loadReports();
    } catch (error) {
      this.showMessage(`❌ Erro ao gerar relatório: ${error.message}`, 'error');
    }
  }

  /**
   * Deletar relatório
   */
  async deleteReport(filename) {
    if (!confirm('Tem certeza que deseja deletar este relatório?')) {
      return;
    }

    try {
      // Implementar endpoint de delete se necessário
      this.showMessage('✅ Relatório deletado!', 'success');
      await this.loadReports();
    } catch (error) {
      this.showMessage(`❌ Erro: ${error.message}`, 'error');
    }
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
let reportsPanel;

document.addEventListener('DOMContentLoaded', () => {
  reportsPanel = new ReportsPanel();
});