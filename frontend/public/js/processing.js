/**
 * processing.js - Painel de Processamento de Evidências
 * Gerencia validação e rejeição de imagens
 */

class ProcessingPanel {
  constructor() {
    this.currentEvidence = null;
    this.evidences = [];
    this.currentIndex = 0;
    this.init();
  }

  async init() {
    requireRole('processamento', 'admin', 'superadmin');
    this.setupEventListeners();
    await this.loadEvidences();
  }

  setupEventListeners() {
    // Botões de ação
    document.getElementById('btnValidate').addEventListener('click', () => this.validateEvidence());
    document.getElementById('btnReject').addEventListener('click', () => this.rejectEvidence());
    document.getElementById('btnNext').addEventListener('click', () => this.nextEvidence());
    document.getElementById('btnPrevious').addEventListener('click', () => this.previousEvidence());

    // Campo de placa
    document.getElementById('licensePlate').addEventListener('keypress', (e) => {
      if (e.key === 'Enter') this.validateEvidence();
    });

    // Logout
    document.getElementById('btnLogout').addEventListener('click', () => auth.logout());
  }

  /**
   * Carregar evidências pendentes
   */
  async loadEvidences() {
    try {
      const response = await api.getEvidences('Pendente');
      this.evidences = response;

      if (this.evidences.length === 0) {
        this.showMessage('✅ Nenhuma evidência pendente!', 'success');
        document.getElementById('processingContainer').innerHTML = '<p>Nenhuma evidência para processar.</p>';
        return;
      }

      this.currentIndex = 0;
      this.displayEvidence();
    } catch (error) {
      this.showMessage(`❌ Erro ao carregar evidências: ${error.message}`, 'error');
    }
  }

  /**
   * Exibir evidência atual
   */
  displayEvidence() {
    if (this.evidences.length === 0) return;

    this.currentEvidence = this.evidences[this.currentIndex];

    // Atualizar imagem
    const imageElement = document.getElementById('evidenceImage');
    imageElement.src = this.currentEvidence.image_path;
    imageElement.alt = `Evidência ${this.currentEvidence.id}`;

    // Atualizar informações
    document.getElementById('evidenceId').textContent = this.currentEvidence.id;
    document.getElementById('cameraId').textContent = this.currentEvidence.camera_id || 'N/A';
    document.getElementById('captureTime').textContent = new Date(this.currentEvidence.capture_timestamp).toLocaleString('pt-BR');
    document.getElementById('licensePlate').value = this.currentEvidence.license_plate || '';

    // Atualizar contador
    document.getElementById('counter').textContent = `${this.currentIndex + 1} de ${this.evidences.length}`;

    // Desabilitar botões de navegação se necessário
    document.getElementById('btnPrevious').disabled = this.currentIndex === 0;
    document.getElementById('btnNext').disabled = this.currentIndex === this.evidences.length - 1;
  }

  /**
   * Validar evidência
   */
  async validateEvidence() {
    if (!this.currentEvidence) {
      this.showMessage('❌ Nenhuma evidência selecionada!', 'error');
      return;
    }

    const licensePlate = document.getElementById('licensePlate').value.trim();

    if (!licensePlate) {
      this.showMessage('❌ Digite a placa do veículo!', 'error');
      return;
    }

    // Validar formato de placa (ABC-1234 ou ABC1D34)
    const plateRegex = /^[A-Z]{2,3}-?\d{4}$/;
    if (!plateRegex.test(licensePlate)) {
      this.showMessage('❌ Formato de placa inválido! Use: ABC-1234', 'error');
      return;
    }

    try {
      await api.validateEvidence(this.currentEvidence.id, licensePlate);
      this.showMessage(`✅ Evidência validada: ${licensePlate}`, 'success');

      // Remover da lista e exibir próxima
      this.evidences.splice(this.currentIndex, 1);
      if (this.currentIndex >= this.evidences.length) {
        this.currentIndex = Math.max(0, this.evidences.length - 1);
      }

      if (this.evidences.length === 0) {
        this.showMessage('✅ Todas as evidências foram processadas!', 'success');
        document.getElementById('processingContainer').innerHTML = '<p>Nenhuma evidência para processar.</p>';
      } else {
        this.displayEvidence();
      }
    } catch (error) {
      this.showMessage(`❌ Erro ao validar: ${error.message}`, 'error');
    }
  }

  /**
   * Rejeitar evidência
   */
  async rejectEvidence() {
    if (!this.currentEvidence) {
      this.showMessage('❌ Nenhuma evidência selecionada!', 'error');
      return;
    }

    const reason = prompt('Motivo da rejeição:');
    if (!reason) return;

    try {
      await api.rejectEvidence(this.currentEvidence.id, reason);
      this.showMessage(`✅ Evidência rejeitada!`, 'success');

      // Remover da lista e exibir próxima
      this.evidences.splice(this.currentIndex, 1);
      if (this.currentIndex >= this.evidences.length) {
        this.currentIndex = Math.max(0, this.evidences.length - 1);
      }

      if (this.evidences.length === 0) {
        this.showMessage('✅ Todas as evidências foram processadas!', 'success');
      } else {
        this.displayEvidence();
      }
    } catch (error) {
      this.showMessage(`❌ Erro ao rejeitar: ${error.message}`, 'error');
    }
  }

  /**
   * Próxima evidência
   */
  nextEvidence() {
    if (this.currentIndex < this.evidences.length - 1) {
      this.currentIndex++;
      this.displayEvidence();
    }
  }

  /**
   * Evidência anterior
   */
  previousEvidence() {
    if (this.currentIndex > 0) {
      this.currentIndex--;
      this.displayEvidence();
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

// Inicializar quando DOM estiver pronto
document.addEventListener('DOMContentLoaded', () => {
  new ProcessingPanel();
});