/**
 * autuacao.js - Painel de Autuação de Infrações
 * Gerencia criação de autuações para evidências validadas
 */

class EnforcementPanel {
  constructor() {
    this.currentEvidence = null;
    this.evidences = [];
    this.currentIndex = 0;
    this.tipificacoes = [];
    this.init();
  }

  async init() {
    requireRole('autuador', 'admin', 'superadmin');
    this.setupEventListeners();
    await this.loadTipificacoes();
    await this.loadEvidences();
  }

  setupEventListeners() {
    document.getElementById('btnCreateAutuacao').addEventListener('click', () => this.createAutuacao());
    document.getElementById('btnDiscardEvidence').addEventListener('click', () => this.discardEvidence());
    document.getElementById('btnNext').addEventListener('click', () => this.nextEvidence());
    document.getElementById('btnPrevious').addEventListener('click', () => this.previousEvidence());
    document.getElementById('btnLogout').addEventListener('click', () => auth.logout());
  }

  /**
   * Carregar tipificações
   */
  async loadTipificacoes() {
    try {
      this.tipificacoes = await api.getTipificacoes();
      this.populateTipificacoes();
    } catch (error) {
      console.error('Erro ao carregar tipificações:', error.message);
    }
  }

  /**
   * Popular dropdown de tipificações
   */
  populateTipificacoes() {
    const select = document.getElementById('infractionType');
    select.innerHTML = '<option value="">Selecione uma tipificação</option>';

    this.tipificacoes.forEach(tip => {
      const option = document.createElement('option');
      option.value = tip.code;
      option.textContent = `${tip.code} - ${tip.description}`;
      select.appendChild(option);
    });
  }

  /**
   * Carregar evidências validadas
   */
  async loadEvidences() {
    try {
      const response = await api.getAutuacaoQueue();
      this.evidences = response.data || response;

      if (this.evidences.length === 0) {
        this.showMessage('✅ Nenhuma evidência validada para autuar!', 'success');
        document.getElementById('enforcementContainer').innerHTML = '<p>Nenhuma evidência para autuar.</p>';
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

    // Atualizar informações
    document.getElementById('evidenceId').textContent = this.currentEvidence.id;
    document.getElementById('licensePlate').textContent = this.currentEvidence.license_plate;
    document.getElementById('captureTime').textContent = new Date(this.currentEvidence.capture_timestamp).toLocaleString('pt-BR');

    // Limpar formulário
    document.getElementById('infractionType').value = '';
    document.getElementById('observations').value = '';

    // Atualizar contador
    document.getElementById('counter').textContent = `${this.currentIndex + 1} de ${this.evidences.length}`;

    // Desabilitar botões de navegação
    document.getElementById('btnPrevious').disabled = this.currentIndex === 0;
    document.getElementById('btnNext').disabled = this.currentIndex === this.evidences.length - 1;
  }

  /**
   * Criar autuação
   */
  async createAutuacao() {
    if (!this.currentEvidence) {
      this.showMessage('❌ Nenhuma evidência selecionada!', 'error');
      return;
    }

    const infractionType = document.getElementById('infractionType').value;
    if (!infractionType) {
      this.showMessage('❌ Selecione uma tipificação!', 'error');
      return;
    }

    try {
      const data = {
        evidence_id: this.currentEvidence.id,
        license_plate: this.currentEvidence.license_plate,
        infraction_type: infractionType
      };

      await api.createAutuacao(data);
      this.showMessage(`✅ Autuação criada com sucesso!`, 'success');

      // Remover da lista e exibir próxima
      this.evidences.splice(this.currentIndex, 1);
      if (this.currentIndex >= this.evidences.length) {
        this.currentIndex = Math.max(0, this.evidences.length - 1);
      }

      if (this.evidences.length === 0) {
        this.showMessage('✅ Todas as evidências foram autuadas!', 'success');
      } else {
        this.displayEvidence();
      }
    } catch (error) {
      this.showMessage(`❌ Erro ao criar autuação: ${error.message}`, 'error');
    }
  }

  /**
   * Descartar evidência
   */
  async discardEvidence() {
    if (!this.currentEvidence) {
      this.showMessage('❌ Nenhuma evidência selecionada!', 'error');
      return;
    }

    if (!confirm('Tem certeza que deseja descartar esta evidência?')) {
      return;
    }

    try {
      await api.discardAutuacao(this.currentEvidence.id);
      this.showMessage(`✅ Evidência descartada!`, 'success');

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
      this.showMessage(`❌ Erro ao descartar: ${error.message}`, 'error');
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
  new EnforcementPanel();
});