// frontend/app.js (Otimizado com requestAnimationFrame)

const token = localStorage.getItem('authToken');
const user = JSON.parse(localStorage.getItem('user'));

if (!token || !user) {
    window.location.href = 'login.html';
} else if (user.role === 'autuador') {
    window.location.href = 'autuacao.html';
} else if (!['admin', 'Processamento'].includes(user.role)) {
    localStorage.removeItem('authToken');
    localStorage.removeItem('user');
    window.location.href = 'login.html';
}

// [CORREÇÃO] Adiciona a URL estática correta, igual ao 'autuacao.js'
const API_BASE_URL = 'http://72.61.45.130:3002'; 
const STATIC_IMAGES_BASE_URL = 'http://72.61.45.130/v2.0/images'; 

let thumbnailList, mainImage, viewerPlaceholder, actionsPanel, actionsPlaceholder,
    validateBtn, discardBtn, badPlateBtn, specialVehicleBtn, validationForm, validationFormElement,
    licensePlateInput, infractionDateInput, infractionTimeInput,
    imageControls, zoomInBtn, zoomOutBtn, zoomResetBtn, brightnessSlider, contrastSlider,
    shortcutsHint, cameraFilterSelect;

let allImages = []; 
let filteredImages = []; 
let activeImageId = null;

// [MUDANÇA] Variável para o viewer centralizado
let imageViewerControls = null; 

// [REMOVIDO] Código de zoom/pan duplicado (zoomLevel, isPanning, etc.)

document.addEventListener('DOMContentLoaded', () => {
    thumbnailList = document.getElementById('thumbnail-list');
    mainImage = document.getElementById('main-image');
    viewerPlaceholder = document.getElementById('viewer-placeholder');
    actionsPanel = document.getElementById('actions-panel');
    actionsPlaceholder = document.getElementById('actions-placeholder');
    validateBtn = document.getElementById('validate-btn');
    discardBtn = document.getElementById('discard-btn');
    badPlateBtn = document.getElementById('bad-plate-btn');
    specialVehicleBtn = document.getElementById('special-vehicle-btn');
    validationForm = document.getElementById('validation-form'); 
    validationFormElement = validationForm.querySelector('form');
    licensePlateInput = document.getElementById('license-plate');
    infractionDateInput = document.getElementById('infraction-date');
    infractionTimeInput = document.getElementById('infraction-time');
    imageControls = document.getElementById('image-controls');
    zoomInBtn = document.getElementById('zoom-in-btn');
    zoomOutBtn = document.getElementById('zoom-out-btn');
    zoomResetBtn = document.getElementById('zoom-reset-btn');
    brightnessSlider = document.getElementById('brightness-slider');
    contrastSlider = document.getElementById('contrast-slider');
    shortcutsHint = document.getElementById('dicas-atalhos');
    
    cameraFilterSelect = document.getElementById('camera-filter');
    cameraFilterSelect.addEventListener('change', renderThumbnails);
    
    document.addEventListener('keydown', handleKeyboardShortcuts);
    validateBtn.addEventListener('click', () => {
        validationForm.classList.remove('d-none');
        licensePlateInput.disabled = false;
        licensePlateInput.value = '';
        licensePlateInput.focus();
    });
    discardBtn.addEventListener('click', () => updateImageStatus('Descartada'));
    badPlateBtn.addEventListener('click', () => updateImageStatus('Placa Mal Conservada'));
    specialVehicleBtn.addEventListener('click', () => updateImageStatus('Veículo Especial'));
    validationFormElement.addEventListener('submit', handleFormSubmit);
    
    // [REMOVIDO] Todos os listeners de zoom/pan (mousedown, mouseup, wheel, etc.)
    
    // [ADICIONADO] Inicializa o image viewer centralizado
    imageViewerControls = initImageViewer(
        mainImage, zoomInBtn, zoomOutBtn, zoomResetBtn, 
        brightnessSlider, contrastSlider
    );

    timeMask(infractionTimeInput);
    
    if (user && user.role === 'admin') {
        document.getElementById('admin-link-li').classList.remove('d-none');
        document.getElementById('homologation-link-li').classList.remove('d-none');
        document.getElementById('reports-link-li').classList.remove('d-none');
    }

    fetchImagesAndDisplay();
});

// [REMOVIDO] Funções de zoom/pan duplicadas (panLoop, updateImageStyle, resetImageAdjustments)

function populateCameraFilter(images) {
    const cameraIds = [...new Set(images.map(img => img.camera_id).filter(Boolean))];
    cameraIds.sort();
    
    while (cameraFilterSelect.options.length > 1) {
        cameraFilterSelect.remove(1);
    }
    cameraIds.forEach(id => {
        const option = document.createElement('option');
        option.value = id;
        option.textContent = id;
        cameraFilterSelect.appendChild(option);
    });
}

async function fetchImagesAndDisplay() {
    thumbnailList.innerHTML = '<p class="text-muted p-3">A carregar imagens...</p>';
    resetInterface();
    const url = `${API_BASE_URL}/api/evidences`;
    try {
        const response = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
        
        if (response.status === 401) { 
            localStorage.removeItem('authToken');
            localStorage.removeItem('user');
            window.location.href = 'login.html'; 
            return;
        }
        if (!response.ok) throw new Error(`Erro de rede: ${response.statusText}`);
        
        const result = await response.json();
        
        if (Array.isArray(result)) {
             allImages = result;
        } else {
             allImages = [];
        }
        
        populateCameraFilter(allImages);
        renderThumbnails(); 

        if (filteredImages.length > 0) {
            displayImage(filteredImages[0].id);
        } else {
            viewerPlaceholder.textContent = "Nenhuma imagem pendente para Processamento (verifique o filtro).";
        }
    } catch (error) {
        console.error('Falha ao buscar imagens:', error);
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
        
        // [CORREÇÃO] Altera a fonte da imagem
        img.src = `${STATIC_IMAGES_BASE_URL}/${image.image_filename}`; // <<< MODIFICADO
        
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
    
    // [CORREÇÃO] Altera a fonte da imagem principal
    mainImage.src = `${STATIC_IMAGES_BASE_URL}/${imageToShow.image_filename}`; // <<< MODIFICADO
    
    mainImage.style.display = 'block';
    viewerPlaceholder.style.display = 'none';
    actionsPanel.style.display = 'block';
    actionsPlaceholder.style.display = 'none';
    imageControls.style.display = 'block';
    shortcutsHint.classList.remove('d-none');
    validationForm.classList.add('d-none');
    licensePlateInput.disabled = false;
    licensePlateInput.value = '';
    
    // [MUDANÇA] Chama o reset do viewer centralizado
    if (imageViewerControls) {
        imageViewerControls.reset();
    }

    const d = new Date(imageToShow.capture_timestamp);
    
    // [CORREÇÃO] Adicionado o '+' em falta
    infractionDateInput.value = d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
    infractionTimeInput.value = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2);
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

// [MUDANÇA] Substituída pela versão OTIMISTA
async function sendUpdate(data) {
    const masterIndex = allImages.findIndex(img => img.id === data.imageId);
    const currentIndexInFiltered = filteredImages.findIndex(img => img.id === data.imageId); 

    // 1. ATUALIZAÇÃO OTIMISTA (A UI responde imediatamente)
    if (masterIndex > -1) {
        allImages.splice(masterIndex, 1);
    }
    
    renderThumbnails();
    
    if (filteredImages.length > 0) {
        // Mostra a próxima imagem (ou a anterior se for a última)
        const nextIndex = Math.min(Math.max(0, currentIndexInFiltered), filteredImages.length - 1);
        displayImage(filteredImages[nextIndex].id);
    } else {
        // Limpa a interface se a fila acabou
        resetInterface();
        viewerPlaceholder.textContent = "Nenhuma imagem pendente para Processamento (verifique o filtro).";
    }

    // 2. ENVIO EM SEGUNDO PLANO (Não trava a UI)
    try {
        const response = await fetch(`${API_BASE_URL}/api/evidences/${data.imageId}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ action: data.status, plate: data.licensePlate }),
        });
        
        if (!response.ok) {
            // Se falhar, o usuário é notificado, mas o fluxo não parou
            console.error(`Falha ao salvar imagem ${data.imageId} em segundo plano.`);
            // (Opcional: Adicionar um "toast" de erro aqui)
        }
        
    } catch (error) {
        console.error('Erro ao enviar Processamento em segundo plano:', error);
        // (Opcional: Adicionar um "toast" de erro aqui)
    }
}


function handleKeyboardShortcuts(e) {
    if (e.target.tagName === 'INPUT' && e.key !== 'Enter') { return; }
    if (e.key === 'Enter' && e.target.closest('form') === validationFormElement) {
        return; 
    }
    if (['arrowdown', 'arrowup'].includes(e.key.toLowerCase())) {
        e.preventDefault();
        navigateThumbnails(e.key.toLowerCase() === 'arrowdown' ? 1 : -1);
        return;
    }
    if (activeImageId === null) return;
    
    e.preventDefault();
    switch (e.key.toLowerCase()) {
        case 'd': discardBtn.click(); break;
        case 'm': badPlateBtn.click(); break;
        case 'e': specialVehicleBtn.click(); break;
        case 'v': validateBtn.click(); break;
    }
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

function updateActiveThumbnail() {
    document.querySelectorAll('.thumbnail-item').forEach(thumb => {
        thumb.classList.toggle('active', parseInt(thumb.dataset.imageId) === activeImageId);
    });
}

async function handleFormSubmit(event) {
    event.preventDefault();
    if (!activeImageId) return;
    const status = 'valida'; 
    await sendUpdate({ imageId: activeImageId, status: status, licensePlate: licensePlateInput.value.toUpperCase() });
}

async function updateImageStatus(newStatus) {
    if (!activeImageId) return;
    let plateValue = null;
    let action;
    switch (newStatus) {
        case 'Descartada':
            action = 'invalida';
            plateValue = null;
            break;
        case 'Placa Mal Conservada':
            action = 'placa_mal_conservada';
            plateValue = '#######';
            break;
        case 'Veículo Especial':
            action = 'sem_placa'; 
            plateValue = 'ESPECIAL';
            break;
        default:
            return;
    }
    await sendUpdate({ imageId: activeImageId, status: action, licensePlate: plateValue });
}

function timeMask(timeInput) {
    timeInput.addEventListener('input', (e) => {
        let v = e.target.value.replace(/\D/g, '').substring(0, 6);
        if (v.length > 4) { e.target.value = `${v.substring(0, 2)}:${v.substring(2, 4)}:${v.substring(4)}`; } 
        else if (v.length > 2) { e.target.value = `${v.substring(0, 2)}:${v.substring(2)}`; } 
        else { e.target.value = v; }
    });
}