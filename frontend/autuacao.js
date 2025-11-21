// frontend/autuacao.js (V2.0 - Corrigido Carregamento de Imagem, Múltiplos Veículos e Tipificações)

const token = localStorage.getItem('authToken');
const user = JSON.parse(localStorage.getItem('user'));

if (!token || !user) {
    window.location.href = 'login.html';
} else if (user.role === 'Processamento') {
    window.location.href = 'index.html';
} else if (!['admin', 'autuador'].includes(user.role)) {
    localStorage.removeItem('authToken');
    localStorage.removeItem('user');
    window.location.href = 'login.html';
}

const API_BASE_URL = 'http://72.61.45.130:3002'; 
// [CORREÇÃO CRÍTICA] URL ESTÁTICA: Deve usar o caminho público do NGINX para imagens.
const STATIC_IMAGES_BASE_URL = 'http://72.61.45.130/v2.0/images'; 

let thumbnailList, mainImage, viewerPlaceholder, actionsPanel, actionsPlaceholder,
    autuacaoForm, vehicleFieldsContainer, addVehicleBtn, discardBtn, downloadImageBtn,
    infractionListDatalist,
    cameraFilterSelect,
    imageControls, zoomInBtn, zoomOutBtn, zoomResetBtn, brightnessSlider, contrastSlider,
    shortcutsHint;

let allImages = []; 
let filteredImages = []; 
let activeImageId = null;
let tipificacoes = []; 
let vehicleCount = 0;

// [MUDANÇA] Variável para o viewer centralizado
let imageViewerControls = null; 

// [REMOVIDO] Código de zoom/pan duplicado (zoomLevel, isPanning, etc.)

document.addEventListener('DOMContentLoaded', () => {
    // Referências atualizadas
    thumbnailList = document.getElementById('thumbnail-list');
    mainImage = document.getElementById('main-image');
    viewerPlaceholder = document.getElementById('viewer-placeholder');
    actionsPanel = document.getElementById('actions-panel');
    actionsPlaceholder = document.getElementById('actions-placeholder');
    autuacaoForm = document.getElementById('autuacao-form');
    vehicleFieldsContainer = document.getElementById('vehicle-fields-container');
    addVehicleBtn = document.getElementById('add-vehicle-btn');
    discardBtn = document.getElementById('discard-btn');
    downloadImageBtn = document.getElementById('download-image-btn');
    infractionListDatalist = document.getElementById('infraction-list');
    cameraFilterSelect = document.getElementById('camera-filter');

    imageControls = document.getElementById('image-controls');
    zoomInBtn = document.getElementById('zoom-in-btn');
    zoomOutBtn = document.getElementById('zoom-out-btn');
    zoomResetBtn = document.getElementById('zoom-reset-btn');
    brightnessSlider = document.getElementById('brightness-slider');
    contrastSlider = document.getElementById('contrast-slider');
    shortcutsHint = document.getElementById('dicas-atalhos');
    
    // Listeners
    cameraFilterSelect.addEventListener('change', renderThumbnails);
    addVehicleBtn.addEventListener('click', addVehicleField);
    autuacaoForm.addEventListener('submit', handleAutuacaoSubmit);
    discardBtn.addEventListener('click', handleDiscard);
    downloadImageBtn.addEventListener('click', handleDownloadImage);
    document.addEventListener('keydown', handleKeyboardShortcuts);
    
    // Listener para delegação de eventos dentro do container de veículos
    vehicleFieldsContainer.addEventListener('click', (e) => {
        if (e.target.closest('.remove-vehicle-btn')) {
            removeVehicleField(e.target.closest('.vehicle-field'));
        }
    });

    // --- [REMOVIDO] Listeners de Zoom/Pan ---
    
    // [ADICIONADO] Inicializa o image viewer centralizado
    imageViewerControls = initImageViewer(
        mainImage, zoomInBtn, zoomOutBtn, zoomResetBtn, 
        brightnessSlider, contrastSlider
    );
    // --- Fim Listeners de Zoom/Pan ---


    // Verifica Perfil
    if (user && user.role === 'admin') {
        document.getElementById('validation-link-li').classList.remove('d-none');
        document.getElementById('admin-link-li').classList.remove('d-none');
        document.getElementById('reports-link-li').classList.remove('d-none');
    }

    fetchInitialData(); 
});

// --- Funções de UI/UX (Otimização de Pan) ---
// [REMOVIDO] Funções de zoom/pan duplicadas (panLoop, updateImageStyle, resetImageAdjustments)

function updateActiveThumbnail() {
    document.querySelectorAll('.thumbnail-item').forEach(thumb => {
        thumb.classList.toggle('active', parseInt(thumb.dataset.imageId) === activeImageId);
    });
}

function navigateThumbnails(direction) {
    const currentIndex = filteredImages.findIndex(img => img.id === activeImageId);
    let nextIndex = (currentIndex === -1) ? 0 : currentIndex + direction;
    nextIndex = Math.max(0, Math.min(nextIndex, filteredImages.length - 1));
    const nextImage = filteredImages[nextIndex];
    if (nextImage && (!activeImageId || nextImage.id !== activeImageId)) {
        displayImage(nextImage.id);
        document.querySelector(`.thumbnail-item[data-image-id='${nextImage.id}']`).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function handleKeyboardShortcuts(e) {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') {
        if (e.key === 'Enter' && e.target.closest('form') === autuacaoForm) {
            e.preventDefault(); 
            autuacaoForm.requestSubmit(); 
        }
        return;
    }
    
    if (activeImageId === null && !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    
    switch (e.key.toLowerCase()) {
        case 'arrowdown': navigateThumbnails(1); break;
        case 'arrowup': navigateThumbnails(-1); break;
        case 'enter': 
            e.preventDefault();
            document.getElementById('submit-autuacao-btn').click(); 
            break; 
        case 'delete':
        case 'd':
            discardBtn.click(); break;
    }
}
// --- Fim Funções de UI/UX ---


// [V2.0] Nova função para buscar tipificações e iniciar
async function fetchInitialData() {
    try {
        const response = await fetch(`${API_BASE_URL}/api/tipificacoes`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (response.ok) {
            tipificacoes = await response.json();
            populateDatalist();
        } else {
            console.error('Falha ao buscar tipificações.');
        }
    } catch (error) {
        console.error('Erro de rede ao buscar dados iniciais:', error);
    }
    fetchAutuacaoQueue();
}

function populateDatalist() {
    infractionListDatalist.innerHTML = '';
    tipificacoes.forEach(t => {
        // Formato: CODE - DESCRIPTION
        const option = document.createElement('option');
        option.value = `${t.code} - ${t.description}`;
        infractionListDatalist.appendChild(option);
    });
}

// --- Funções de Carga de Dados (Mantidas da V1.7) ---
function populateCameraFilter(images) {
    const cameraIds = [...new Set(images.map(img => img.camera_id).filter(Boolean))];
    cameraIds.sort();
    while (cameraFilterSelect.options.length > 1) { cameraFilterSelect.remove(1); }
    cameraIds.forEach(id => {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = id;
        cameraFilterSelect.appendChild(option);
    });
}

async function fetchAutuacaoQueue() {
    thumbnailList.innerHTML = '<p class="text-muted p-3">A carregar fila de autuação...</p>';
    resetInterface();
    try {
        const response = await fetch(`${API_BASE_URL}/api/autuacao/queue`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (response.status === 401) { 
            localStorage.removeItem('authToken');
            localStorage.removeItem('user');
            window.location.href = 'login.html'; 
            return;
        }
        if (!response.ok) throw new Error(`Erro de rede: ${response.statusText}`);

        const result = await response.json(); 
        allImages = result.data || [];
        
        populateCameraFilter(allImages);
        renderThumbnails();

        if (filteredImages.length > 0) {
            displayImage(filteredImages[0].id);
        } else {
            viewerPlaceholder.textContent = "Nenhuma imagem validada para Autuação (verifique o filtro).";
        }
    } catch (error) {
        console.error('Falha ao buscar fila de autuação:', error);
        thumbnailList.innerHTML = `<div class="alert alert-danger m-3">Erro ao carregar imagens.</div>`;
    }
}

function renderThumbnails() {
    thumbnailList.innerHTML = '';
    const selectedCamera = cameraFilterSelect.value;

    if (selectedCamera === 'all') {
        filteredImages = [...allImages];
    } else {
        filteredImages = allImages.filter(img => img.camera_id === selectedCamera);
    }

    if (filteredImages.length === 0) {
        thumbnailList.innerHTML = '<p class="text-muted p-3">Nenhuma imagem encontrada para este filtro.</p>';
        resetInterface();
        return;
    }

    filteredImages.forEach(image => {
        const el = document.createElement('div');
        el.className = 'thumbnail-item p-2 mb-2 bg-white rounded border';
        el.style.cursor = 'pointer';
        el.dataset.imageId = image.id;
        const img = document.createElement('img');
        
        // [CORREÇÃO DE VISUALIZAÇÃO DE IMAGEM] Usa o caminho estático do NGINX
        img.src = `${STATIC_IMAGES_BASE_URL}/${image.image_filename}`; 
        
        const info = document.createElement('div');
        info.className = 'info';

        const camId = document.createElement('span');
        camId.className = 'filename';
        camId.textContent = image.camera_id || 'ID Desconhecido';
        camId.style.fontWeight = 'bold';
        camId.style.color = '#555';

        const ts = document.createElement('span');
        ts.className = 'timestamp';
        ts.textContent = new Date(image.capture_timestamp).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'medium' });

        info.appendChild(camId);
        info.appendChild(ts);
        
        el.appendChild(img);
        el.appendChild(info);
        el.addEventListener('click', () => displayImage(image.id));
        thumbnailList.appendChild(el);
    });
    updateActiveThumbnail();
}

function displayImage(imageId) {
    const imageToShow = filteredImages.find(img => img.id === imageId);
    if (!imageToShow) {
        resetInterface();
        return;
    }
    activeImageId = imageId;

    // [CORREÇÃO DE VISUALIZAÇÃO DE IMAGEM] Usa o caminho estático do NGINX
    mainImage.src = `${STATIC_IMAGES_BASE_URL}/${imageToShow.image_filename}`; 
    mainImage.style.display = 'block';
    viewerPlaceholder.style.display = 'none';
    actionsPanel.style.display = 'block';
    actionsPlaceholder.style.display = 'none';
    imageControls.style.display = 'block';
    shortcutsHint.classList.remove('d-none');
    
    // [MUDANÇA] Chama o reset do viewer centralizado
    if (imageViewerControls) {
        imageViewerControls.reset();
    }
    
    resetAutuacaoForm();

    const initialPlate = imageToShow.license_plate || '';
    
    vehicleFieldsContainer.innerHTML = ''; 
    addVehicleField(initialPlate); 
    
    updateActiveThumbnail();
}

function resetInterface() {
    activeImageId = null;
    mainImage.style.display = 'none';
    viewerPlaceholder.style.display = 'block';
    actionsPanel.style.display = 'none';
    actionsPlaceholder.style.display = 'block';
    imageControls.style.display = 'none';
    shortcutsHint.classList.add('d-none');
}

function resetAutuacaoForm() {
    autuacaoForm.reset();
    vehicleFieldsContainer.innerHTML = '<p class="text-muted small">Adicione um veículo para autuar.</p>';
    vehicleCount = 0;
}

// [NOVO V2.0] Implementação do Múltiplos Veículos/Infrações
function addVehicleField(plateValue = '', infractionValue = '', observationValue = '') {
    vehicleCount++;
    const id = vehicleCount;
    
    const newField = document.createElement('div');
    newField.className = 'card mb-3 p-3 bg-light vehicle-field shadow-sm';
    newField.innerHTML = `
        <div class="d-flex justify-content-between align-items-start mb-2">
            <h6 class="card-title mb-0">Veículo #${id}</h6>
            ${id > 1 ? `
            <button type="button" class="btn btn-sm btn-outline-danger remove-vehicle-btn">
                <i class="fas fa-trash-alt"></i> Remover
            </button>` : ''}
        </div>
        
        <div class="mb-3">
            <label for="plate-${id}" class="form-label small">Placa do Veículo</label>
            <input type="text" class="form-control text-uppercase plate-input" id="plate-${id}" value="${plateValue}" required>
        </div>
        
        <div class="mb-3">
            <label for="infraction-type-${id}" class="form-label small">Tipificação de Infração</label>
            <input type="text" 
                   class="form-control infraction-type-input" 
                   id="infraction-type-${id}" 
                   value="${infractionValue}" 
                   required 
                   list="infraction-list">
        </div>

        <div class="mb-1">
            <label for="observation-${id}" class="form-label small">Observação (Opcional)</label>
            <textarea class="form-control observation-input" id="observation-${id}" rows="2">${observationValue}</textarea>
        </div>
    `;
    
    if (vehicleFieldsContainer.querySelector('.text-muted.small')) {
        vehicleFieldsContainer.innerHTML = ''; 
    }
    vehicleFieldsContainer.appendChild(newField);
    
    newField.querySelector('.plate-input').focus();
}

function removeVehicleField(element) {
    element.remove();
    if (vehicleFieldsContainer.children.length === 0) {
        resetAutuacaoForm(); 
    }
}

function handleDownloadImage() {
    const activeImage = filteredImages.find(img => img.id === activeImageId);
    if (!activeImage) return;

    // [CORREÇÃO DE VISUALIZAÇÃO DE IMAGEM] Usa o caminho estático do NGINX
    const imagePath = `${STATIC_IMAGES_BASE_URL}/${activeImage.image_filename}`;
    const link = document.createElement('a');
    link.href = imagePath;
    link.download = path.basename(activeImage.image_filename); 
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
}

async function handleAutuacaoSubmit(e) {
    e.preventDefault();
    if (!activeImageId) return;

    const fields = vehicleFieldsContainer.querySelectorAll('.vehicle-field');
    const autuations = [];
    
    for (const field of fields) {
        const plateInput = field.querySelector('.plate-input');
        const infractionInput = field.querySelector('.infraction-type-input');
        const observationInput = field.querySelector('.observation-input');
        
        if (!plateInput.checkValidity() || !infractionInput.checkValidity()) {
            autuacaoForm.classList.add('was-validated');
            plateInput.focus();
            return;
        }

        const plate = plateInput.value.toUpperCase().trim();
        const infractionFull = infractionInput.value.trim();
        const observation = observationInput.value.trim();

        const [infractionCode, ...rest] = infractionFull.split(' - ');
        
        const tipificacao = tipificacoes.find(t => t.code === infractionCode);
        
        if (!tipificacao) {
            alert(`Tipificação '${infractionCode}' não encontrada. Selecione uma opção válida.`);
            infractionInput.focus();
            return;
        }
        
        const finalObservation = observation || tipificacao.standard_observation || ''; 

        autuations.push({
            license_plate: plate,
            infraction_type: infractionFull, 
            observation: finalObservation
        });
    }
    
    if (autuations.length === 0) {
        alert("Nenhuma infração para autuar.");
        return;
    }
    
    // Processa apenas a primeira autuação, conforme a rota V1.7.
    const autuationData = autuations[0]; 
    
    await processImage({
        evidence_id: activeImageId,
        license_plate: autuationData.license_plate,
        infraction_type: autuationData.infraction_type, 
    }, 'autuar'); 
}

async function handleDiscard() {
    if (!activeImageId) return;
    if (confirm("Tem certeza de que deseja descartar esta infração?")) {
        await processImage({ evidenceId: activeImageId, action: 'discard' }, 'discard');
    }
}

async function processImage(data, actionType) {
    let url;
    let payload;
    let successMessage = '';
    
    if (actionType === 'autuar') {
        url = `${API_BASE_URL}/api/autuar`;
        payload = JSON.stringify(data); 
        successMessage = 'Infração autuada com sucesso.';
    } else if (actionType === 'discard') {
        url = `${API_BASE_URL}/api/autuacao/process`;
        payload = JSON.stringify({ evidenceId: data.evidenceId, action: 'discard' });
        successMessage = 'Evidência descartada com sucesso.';
    } else { return; }
    
    try {
        const masterIndex = allImages.findIndex(img => img.id === data.evidence_id || data.evidenceId);
        
        const response = await fetch(url, { 
            method: 'POST', 
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` }, 
            body: payload, 
        });
        
        if (!response.ok) { 
            const errorData = await response.json().catch(() => ({ error: 'Resposta não é JSON.' })); 
            throw new Error(errorData.error || `Falha no processamento. Status: ${response.status}`); 
        }
        
        console.log(successMessage);
        
        if (masterIndex > -1) { allImages.splice(masterIndex, 1); }
        
        renderThumbnails();
        if (filteredImages.length > 0) {
            displayImage(filteredImages[0].id); 
        } else {
            resetInterface();
            viewerPlaceholder.textContent = "Nenhuma imagem na fila de autuação (verifique o filtro).";
        }
        
    } catch (error) {
        console.error("ERRO na homologação:", error);
        alert('Ocorreu um erro na homologação: ' + error.message);
    }
}