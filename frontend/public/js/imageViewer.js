/**
 * imageViewer.js - Visualizador de Imagens Avançado
 * Fornece funcionalidades de zoom, rotação e navegação de imagens
 */

class ImageViewer {
  constructor(containerId) {
    this.container = document.getElementById(containerId);
    if (!this.container) {
      throw new Error(`Elemento com ID "${containerId}" não encontrado`);
    }

    this.currentImage = null;
    this.zoomLevel = 1;
    this.rotation = 0;
    this.isDragging = false;
    this.dragStart = { x: 0, y: 0 };
    this.offset = { x: 0, y: 0 };

    this.init();
  }

  init() {
    this.setupContainer();
    this.setupControls();
    this.setupEventListeners();
  }

  /**
   * Configurar container
   */
  setupContainer() {
    this.container.style.cssText = `
      position: relative;
      width: 100%;
      height: 100%;
      background-color: #f0f0f0;
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    `;

    // Criar elemento de imagem
    this.imageElement = document.createElement('img');
    this.imageElement.style.cssText = `
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
      cursor: move;
      user-select: none;
      transition: transform 300ms ease-in-out;
    `;
    this.container.appendChild(this.imageElement);
  }

  /**
   * Configurar controles
   */
  setupControls() {
    const controlsDiv = document.createElement('div');
    controlsDiv.style.cssText = `
      position: absolute;
      bottom: 20px;
      left: 50%;
      transform: translateX(-50%);
      display: flex;
      gap: 10px;
      background-color: rgba(0, 0, 0, 0.7);
      padding: 10px;
      border-radius: 8px;
      z-index: 100;
    `;

    const buttons = [
      { icon: '🔍+', title: 'Zoom In', action: () => this.zoomIn() },
      { icon: '🔍-', title: 'Zoom Out', action: () => this.zoomOut() },
      { icon: '↻', title: 'Rotate', action: () => this.rotate() },
      { icon: '↺', title: 'Reset', action: () => this.reset() },
      { icon: '⬇️', title: 'Download', action: () => this.download() }
    ];

    buttons.forEach(btn => {
      const button = document.createElement('button');
      button.textContent = btn.icon;
      button.title = btn.title;
      button.style.cssText = `
        padding: 8px 12px;
        background-color: #0066cc;
        color: white;
        border: none;
        border-radius: 4px;
        cursor: pointer;
        font-size: 14px;
        transition: background-color 300ms;
      `;
      button.addEventListener('click', btn.action);
      button.addEventListener('mouseover', () => {
        button.style.backgroundColor = '#004499';
      });
      button.addEventListener('mouseout', () => {
        button.style.backgroundColor = '#0066cc';
      });
      controlsDiv.appendChild(button);
    });

    this.container.appendChild(controlsDiv);
  }

  /**
   * Configurar event listeners
   */
  setupEventListeners() {
    this.imageElement.addEventListener('mousedown', (e) => this.handleMouseDown(e));
    this.imageElement.addEventListener('mousemove', (e) => this.handleMouseMove(e));
    this.imageElement.addEventListener('mouseup', () => this.handleMouseUp());
    this.imageElement.addEventListener('mouseleave', () => this.handleMouseUp());
    this.imageElement.addEventListener('wheel', (e) => this.handleWheel(e));
  }

  /**
   * Carregar imagem
   */
  loadImage(src) {
    return new Promise((resolve, reject) => {
      this.imageElement.onload = () => {
        this.currentImage = src;
        this.reset();
        resolve();
      };
      this.imageElement.onerror = () => {
        reject(new Error('Erro ao carregar imagem'));
      };
      this.imageElement.src = src;
    });
  }

  /**
   * Zoom in
   */
  zoomIn() {
    this.zoomLevel = Math.min(this.zoomLevel + 0.2, 3);
    this.updateTransform();
  }

  /**
   * Zoom out
   */
  zoomOut() {
    this.zoomLevel = Math.max(this.zoomLevel - 0.2, 0.5);
    this.updateTransform();
  }

  /**
   * Rotacionar
   */
  rotate() {
    this.rotation = (this.rotation + 90) % 360;
    this.updateTransform();
  }

  /**
   * Reset
   */
  reset() {
    this.zoomLevel = 1;
    this.rotation = 0;
    this.offset = { x: 0, y: 0 };
    this.updateTransform();
  }

  /**
   * Download
   */
  download() {
    if (!this.currentImage) return;

    const link = document.createElement('a');
    link.href = this.currentImage;
    link.download = `imagem-${Date.now()}.jpg`;
    link.click();
  }

  /**
   * Atualizar transformação
   */
  updateTransform() {
    this.imageElement.style.transform = `
      translate(${this.offset.x}px, ${this.offset.y}px)
      scale(${this.zoomLevel})
      rotate(${this.rotation}deg)
    `;
  }

  /**
   * Handle mouse down
   */
  handleMouseDown(e) {
    this.isDragging = true;
    this.dragStart = { x: e.clientX, y: e.clientY };
  }

  /**
   * Handle mouse move
   */
  handleMouseMove(e) {
    if (!this.isDragging) return;

    const deltaX = e.clientX - this.dragStart.x;
    const deltaY = e.clientY - this.dragStart.y;

    this.offset.x += deltaX;
    this.offset.y += deltaY;

    this.dragStart = { x: e.clientX, y: e.clientY };
    this.updateTransform();
  }

  /**
   * Handle mouse up
   */
  handleMouseUp() {
    this.isDragging = false;
  }

  /**
   * Handle wheel (zoom com scroll)
   */
  handleWheel(e) {
    e.preventDefault();

    if (e.deltaY < 0) {
      this.zoomIn();
    } else {
      this.zoomOut();
    }
  }
}