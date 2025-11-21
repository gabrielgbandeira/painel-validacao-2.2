// frontend/imageViewer.js

function initImageViewer(imageElement, zoomInBtn, zoomOutBtn, zoomResetBtn, brightnessSlider, contrastSlider) {
    
    let zoomLevel = 1.0, brightnessLevel = 100, contrastLevel = 100;
    let isPanning = false, startX, startY, translateX = 0, translateY = 0;
    let currentX, currentY; 
    let animationFrameId = null; 

    function updateImageStyle() {
        if (zoomLevel > 1) { imageElement.classList.add('pannable'); } else { imageElement.classList.remove('pannable'); }
        imageElement.style.transformOrigin = 'center center';
        imageElement.style.transform = `translate(${translateX}px, ${translateY}px) scale(${zoomLevel})`;
        imageElement.style.filter = `brightness(${brightnessLevel}%) contrast(${contrastLevel}%)`;
    }

    function resetImageAdjustments() {
        zoomLevel = 1.0; brightnessLevel = 100; contrastLevel = 100; translateX = 0; translateY = 0;
        brightnessSlider.value = brightnessLevel;
        contrastSlider.value = contrastLevel;
        updateImageStyle();
    }

    function panLoop() {
        if (!isPanning) return; 
        translateX = currentX - startX;
        translateY = currentY - startY;
        updateImageStyle(); 
        animationFrameId = requestAnimationFrame(panLoop);
    }

    // --- Listeners de Eventos ---
    zoomInBtn.addEventListener('click', () => { zoomLevel = Math.min(3.0, zoomLevel + 0.2); updateImageStyle(); });
    zoomOutBtn.addEventListener('click', () => { zoomLevel = Math.max(1.0, zoomLevel - 0.2); if (zoomLevel === 1.0) { resetImageAdjustments(); } else { updateImageStyle(); } });
    zoomResetBtn.addEventListener('click', resetImageAdjustments);
    brightnessSlider.addEventListener('input', () => { brightnessLevel = brightnessSlider.value; updateImageStyle(); });
    contrastSlider.addEventListener('input', () => { contrastLevel = contrastSlider.value; updateImageStyle(); });

    imageElement.addEventListener('mousedown', (e) => { 
        if (zoomLevel <= 1) return; 
        e.preventDefault(); 
        isPanning = true; 
        startX = e.clientX - translateX; 
        startY = e.clientY - translateY;
        currentX = e.clientX;
        currentY = e.clientY;
        imageElement.classList.add('panning');
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        panLoop(); 
    });
    
    imageElement.addEventListener('mouseup', () => { 
        isPanning = false; 
        imageElement.classList.remove('panning');
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    });
    
    imageElement.addEventListener('mouseleave', () => { 
        isPanning = false; 
        imageElement.classList.remove('panning');
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    });
    
    imageElement.addEventListener('mousemove', (e) => { 
        if (!isPanning) return; 
        e.preventDefault(); 
        currentX = e.clientX;
        currentY = e.clientY;
    });

    imageElement.addEventListener('wheel', (e) => { e.preventDefault(); let newZoomLevel = zoomLevel - e.deltaY * 0.01; newZoomLevel = Math.max(1.0, Math.min(3.0, newZoomLevel)); if (newZoomLevel === zoomLevel) return; zoomLevel = newZoomLevel; updateImageStyle(); if (zoomLevel === 1.0) { resetImageAdjustments(); } }, { passive: false });

    // Expõe a função de reset para que possa ser chamada externamente (ao trocar de imagem)
    return { reset: resetImageAdjustments };
}