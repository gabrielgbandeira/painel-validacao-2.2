// frontend/admin.js (V2.0 - Gestão Completa com Logs de Auditoria)
const token = localStorage.getItem('authToken');
const user = JSON.parse(localStorage.getItem('user'));
// IMPORTANTE: Use o endereço do seu backend Node.js (porta 3002)
const API_BASE_URL = 'http://72.61.45.130:3002'; 

// Apenas administradores devem aceder a esta página
if (!token || !user || user.role !== 'admin') {
    window.location.href = 'login.html'; 
}

let userModal, deleteModal, tipificacaoModal;
let currentUserId = null; 
let currentTipificacaoId = null;

document.addEventListener('DOMContentLoaded', () => {
    // Função para configurar a barra de navegação (Nav Bar)
    const setupNavbar = () => {
        const validationLink = document.getElementById('validation-link-li');
        const autuacaoLink = document.getElementById('autuacao-link-li');
        const reportsLink = document.getElementById('reports-link-li');
        
        // Esconde todos por defeito
        validationLink.classList.add('d-none');
        autuacaoLink.classList.add('d-none');
        reportsLink.classList.add('d-none');
        
        // Mostra com base no perfil
        if (user.role === 'admin') {
            validationLink.classList.remove('d-none');
            autuacaoLink.classList.remove('d-none');
            reportsLink.classList.remove('d-none');
        } else if (user.role === 'Processamento') {
            validationLink.classList.remove('d-none');
        } else if (user.role === 'autuador') {
            autuacaoLink.classList.remove('d-none');
        }
    };
    setupNavbar();

    // Inicialização de Modais
    userModal = new bootstrap.Modal(document.getElementById('userModal'));
    deleteModal = new bootstrap.Modal(document.getElementById('deleteConfirmationModal'));
    tipificacaoModal = new bootstrap.Modal(document.getElementById('tipificacaoModal')); 

    // Listeners do Painel Utilizadores
    const userForm = document.getElementById('user-form');
    userForm.addEventListener('submit', handleUserFormSubmit);
    const addUserButton = document.querySelector('button[data-bs-target="#userModal"]');
    addUserButton.addEventListener('click', prepareCreateModal);
    const confirmDeleteButton = document.getElementById('confirm-delete-btn');
    confirmDeleteButton.addEventListener('click', handleDeleteUser);
    
    // Listeners para Tipificações
    const tipificacaoForm = document.getElementById('tipificacao-form');
    tipificacaoForm.addEventListener('submit', handleTipificacaoFormSubmit);
    
    // Listeners para Câmeras
    document.getElementById('refresh-cameras-btn').addEventListener('click', fetchCameras);
    
    // Listeners para Sugestões
    document.getElementById('refresh-suggestions-btn').addEventListener('click', fetchSuggestions);
    document.getElementById('suggestions-filter').addEventListener('change', fetchSuggestions);

    // [NOVO] Listeners para Logs de Autuação
    document.getElementById('refresh-logs-btn').addEventListener('click', fetchAutuationLogs);


    // Ativação e Carregamento de Dados Iniciais/Abas
    const adminTabs = document.getElementById('adminTabs');
    adminTabs.addEventListener('shown.bs.tab', function (e) {
        const targetId = e.target.getAttribute('data-bs-target');
        if (targetId === '#cameras-panel') {
            fetchCameras();
        } else if (targetId === '#tipificacoes-panel') {
            fetchTipificacoes();
        } else if (targetId === '#suggestions-panel') {
            fetchSuggestions();
        } else if (targetId === '#autuation-logs-panel') { // NOVO
            fetchAutuationLogs();
        } else if (targetId === '#users-panel') {
            fetchUsers();
        }
    });

    // Chamada inicial para a aba ativa (Utilizadores)
    fetchUsers();
});


// ===================================================
// FUNÇÕES DE UTILIZADORES (MANTIDAS / RECONSTRUÍDAS)
// ===================================================

function prepareCreateModal() {
    currentUserId = null;
    document.getElementById('user-form').reset();
    document.getElementById('userModalLabel').textContent = 'Adicionar Novo Utilizador';
    document.getElementById('password-input').required = true;
    document.getElementById('passwordHelp').textContent = '';
    document.getElementById('user-form-error-message').classList.add('d-none');
}

function prepareEditModal(userData) {
    currentUserId = userData.id;
    document.getElementById('userModalLabel').textContent = `Editar Utilizador: ${userData.username}`;
    document.getElementById('username-input').value = userData.username;
    document.getElementById('role-select').value = userData.role;
    document.getElementById('password-input').value = '';
    document.getElementById('password-input').required = false;
    document.getElementById('passwordHelp').textContent = 'Deixe em branco para manter a senha atual.';
    document.getElementById('user-form-error-message').classList.add('d-none');
    userModal.show();
}

function prepareDeleteModal(id, username) {
    currentUserId = id;
    document.getElementById('user-to-delete-name').textContent = username;
    deleteModal.show();
}

async function handleUserFormSubmit(e) {
    e.preventDefault();
    const formError = document.getElementById('user-form-error-message');
    formError.classList.add('d-none');
    
    const username = document.getElementById('username-input').value;
    const password = document.getElementById('password-input').value;
    const role = document.getElementById('role-select').value;

    const userData = { username, role };
    if (password) {
        userData.password = password;
    }

    const isEditing = currentUserId !== null;
    const url = isEditing ? `${API_BASE_URL}/api/users/${currentUserId}` : `${API_BASE_URL}/api/users`;
    const method = isEditing ? 'PUT' : 'POST';

    try {
        const response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify(userData)
        });

        if (response.status === 401) { window.location.href = 'login.html'; return; }

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || 'Erro desconhecido');
        }
        
        userModal.hide();
        fetchUsers();
    } catch (error) {
        formError.textContent = error.message;
        formError.classList.remove('d-none');
    }
}

async function handleDeleteUser() {
    if (!currentUserId) return;
    try {
        const response = await fetch(`${API_BASE_URL}/api/users/${currentUserId}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (response.status === 401) { window.location.href = 'login.html'; return; }
        if (!response.ok) throw new Error('Falha ao excluir utilizador.');
        
        deleteModal.hide();
        currentUserId = null;
        fetchUsers();
    } catch (error) {
        alert(error.message); 
        deleteModal.hide();
    }
}

async function fetchUsers() {
    const userListBody = document.getElementById('user-list');
    userListBody.innerHTML = '<tr><td colspan="4" class="text-center">A carregar utilizadores...</td></tr>';
    try {
        const response = await fetch(`${API_BASE_URL}/api/users`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (response.status === 401) { window.location.href = 'login.html'; return; }
        if (!response.ok) throw new Error('Falha ao buscar utilizadores.');
        
        const users = await response.json();
        userListBody.innerHTML = '';

        if (users.length > 0) {
            users.forEach(u => {
                const row = document.createElement('tr');
                row.innerHTML = `
                    <td>${u.id}</td>
                    <td>${u.username}</td>
                    <td>${u.role}</td>
                    <td class="text-end">
                        <button class="btn btn-sm btn-outline-primary edit-btn" data-user-id="${u.id}" data-username="${u.username}">
                            <i class="fas fa-edit"></i> Editar
                        </button>
                        <button class="btn btn-sm btn-outline-danger ms-1 delete-btn" data-user-id="${u.id}" data-username="${u.username}">
                            <i class="fas fa-trash-alt"></i> Excluir
                        </button>
                    </td>
                `;
                userListBody.appendChild(row);
            });
            
            // Adicionar event listeners aos novos botões
            document.querySelectorAll('.edit-btn').forEach(button => {
                button.addEventListener('click', (e) => {
                    const userId = e.currentTarget.dataset.userId;
                    const userToEdit = users.find(usr => usr.id == userId);
                    if (userToEdit) {
                        prepareEditModal(userToEdit);
                    }
                });
            });

            document.querySelectorAll('.delete-btn').forEach(button => {
                button.addEventListener('click', (e) => {
                    const userId = e.currentTarget.dataset.userId;
                    const username = e.currentTarget.dataset.username;
                    prepareDeleteModal(userId, username);
                });
            });

        } else {
            userListBody.innerHTML = '<tr><td colspan="4" class="text-center">Nenhum utilizador encontrado.</td></tr>';
        }

    } catch (error) {
        userListBody.innerHTML = `<tr><td colspan="4" class="text-center text-danger">${error.message}</td></tr>`;
    }
}


// ===================================================
// FUNÇÕES DE TIPIFICAÇÕES PADRÃO (V2.0)
// ===================================================

function prepareCreateTipificacaoModal() {
    currentTipificacaoId = null;
    document.getElementById('tipificacao-form').reset();
    document.getElementById('tipificacaoModalLabel').textContent = 'Adicionar Nova Tipificação';
    document.getElementById('tipificacao-form-error-message').classList.add('d-none');
    tipificacaoModal.show();
}

function prepareEditTipificacaoModal(data) {
    currentTipificacaoId = data.id;
    document.getElementById('tipificacaoModalLabel').textContent = `Editar Tipificação: ${data.code}`;
    document.getElementById('tipificacao-code').value = data.code;
    document.getElementById('tipificacao-description').value = data.description;
    document.getElementById('tipificacao-gravidade').value = data.gravidade;
    document.getElementById('tipificacao-points').value = data.points;
    document.getElementById('tipificacao-form-error-message').classList.add('d-none');
    tipificacaoModal.show();
}

async function handleTipificacaoFormSubmit(e) {
    e.preventDefault();
    const formError = document.getElementById('tipificacao-form-error-message');
    formError.classList.add('d-none');
    
    const code = document.getElementById('tipificacao-code').value;
    const description = document.getElementById('tipificacao-description').value;
    const gravidade = document.getElementById('tipificacao-gravidade').value;
    const points = document.getElementById('tipificacao-points').value;

    const tipificacaoData = { code, description, gravidade, points: parseInt(points) };

    const isEditing = currentTipificacaoId !== null;
    const url = isEditing ? `${API_BASE_URL}/api/tipificacoes/${currentTipificacaoId}` : `${API_BASE_URL}/api/tipificacoes`;
    const method = isEditing ? 'PUT' : 'POST';

    try {
        const response = await fetch(url, {
            method: method,
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify(tipificacaoData)
        });

        if (response.status === 401) { window.location.href = 'login.html'; return; }

        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.error || 'Erro desconhecido');
        }
        
        tipificacaoModal.hide();
        fetchTipificacoes();
    } catch (error) {
        formError.textContent = error.message;
        formError.classList.remove('d-none');
    }
}

async function fetchTipificacoes() {
    const tipificacaoListBody = document.getElementById('tipificacao-list');
    tipificacaoListBody.innerHTML = '<tr><td colspan="4" class="text-center">A carregar tipificações...</td></tr>';
    try {
        const response = await fetch(`${API_BASE_URL}/api/tipificacoes`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (response.status === 401) { window.location.href = 'login.html'; return; }
        if (!response.ok) throw new Error('Falha ao buscar tipificações.');
        
        const tipificacoes = await response.json();
        tipificacaoListBody.innerHTML = '';

        tipificacoes.forEach(t => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${t.code}</td>
                <td>${t.description}</td>
                <td>${t.gravidade} (${t.points} pts)</td>
                <td class="text-end">
                    <button class="btn btn-sm btn-outline-primary edit-tipificacao-btn" data-id="${t.id}">
                        <i class="fas fa-edit"></i> Editar
                    </button>
                    <button class="btn btn-sm btn-outline-danger ms-1 delete-tipificacao-btn" data-id="${t.id}">
                        <i class="fas fa-trash-alt"></i> Excluir
                    </button>
                </td>
            `;
            tipificacaoListBody.appendChild(row);
        });

        // Adicionar Listeners de Edição
        document.querySelectorAll('.edit-tipificacao-btn').forEach(button => {
            button.addEventListener('click', () => {
                const tipificacao = tipificacoes.find(t => t.id == button.dataset.id);
                if (tipificacao) prepareEditTipificacaoModal(tipificacao);
            });
        });
        // Adicionar Listeners de Exclusão
        document.querySelectorAll('.delete-tipificacao-btn').forEach(button => {
            button.addEventListener('click', () => handleDeleteTipificacao(button.dataset.id));
        });

    } catch (error) {
        tipificacaoListBody.innerHTML = `<tr><td colspan="4" class="text-center text-danger">${error.message}</td></tr>`;
    }
}

async function handleDeleteTipificacao(id) {
    if (!confirm('Tem certeza de que deseja excluir esta tipificação?')) return;
    try {
        const response = await fetch(`${API_BASE_URL}/api/tipificacoes/${id}`, {
            method: 'DELETE',
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (response.status === 401) { window.location.href = 'login.html'; return; }
        if (!response.ok) throw new Error('Falha ao excluir tipificação.');
        fetchTipificacoes();
    } catch (error) {
        alert(error.message); 
    }
}


// ===================================================
// FUNÇÕES DE CÂMERAS (V2.0)
// ===================================================

async function fetchCameras() {
    const cameraListBody = document.getElementById('camera-list');
    cameraListBody.innerHTML = '<tr><td colspan="6" class="text-center">A carregar câmeras...</td></tr>';
    try {
        const response = await fetch(`${API_BASE_URL}/api/cameras`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (response.status === 401) { window.location.href = 'login.html'; return; }
        if (!response.ok) throw new Error('Falha ao buscar câmeras.');
        
        const cameras = await response.json();
        cameraListBody.innerHTML = '';

        cameras.forEach(c => {
            const isPending = c.status === 'Endereço Pendente';
            const row = document.createElement('tr');
            row.classList.toggle('table-warning', isPending);
            row.innerHTML = `
                <td>${c.id}</td>
                <td>${c.camera_id}</td>
                <td id="address-${c.id}">${c.address || 'N/A'}</td>
                <td>${c.status}</td>
                <td>${new Date(c.last_seen).toLocaleString('pt-BR')}</td>
                <td class="text-end">
                    <button class="btn btn-sm ${isPending ? 'btn-warning' : 'btn-outline-primary'} edit-camera-btn" data-id="${c.id}" data-camera-id="${c.camera_id}" data-address="${c.address || ''}" data-status="${c.status}">
                        <i class="fas fa-map-marker-alt"></i> ${isPending ? 'Definir Endereço' : 'Editar'}
                    </button>
                </td>
            `;
            cameraListBody.appendChild(row);
        });

        document.querySelectorAll('.edit-camera-btn').forEach(button => {
            button.addEventListener('click', (e) => {
                const id = e.currentTarget.dataset.id;
                const cameraId = e.currentTarget.dataset.cameraId;
                const currentAddress = e.currentTarget.dataset.address;
                const newStatus = e.currentTarget.dataset.status === 'Endereço Pendente' ? 'Ativa' : e.currentTarget.dataset.status;
                
                const newAddress = prompt(`Definir Endereço para Câmera ${cameraId}:`, currentAddress);
                if (newAddress !== null) {
                    updateCameraAddress(id, newAddress, newStatus);
                }
            });
        });

    } catch (error) {
        cameraListBody.innerHTML = `<tr><td colspan="6" class="text-center text-danger">${error.message}</td></tr>`;
    }
}

async function updateCameraAddress(id, address, status) {
    try {
        const response = await fetch(`${API_BASE_URL}/api/cameras/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ address, status })
        });
        if (response.status === 401) { window.location.href = 'login.html'; return; }
        if (!response.ok) throw new Error('Falha ao atualizar endereço da câmera.');
        fetchCameras();
    } catch (error) {
        alert(error.message); 
    }
}

// ===================================================
// FUNÇÕES DE SUGESTÕES DE MELHORIA (V2.0)
// ===================================================

async function fetchSuggestions() {
    const suggestionListBody = document.getElementById('suggestion-list');
    const filterStatus = document.getElementById('suggestions-filter').value;
    suggestionListBody.innerHTML = '<tr><td colspan="5" class="text-center">A carregar sugestões...</td></tr>';
    
    try {
        const response = await fetch(`${API_BASE_URL}/api/suggestions?status=${filterStatus}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        
        if (response.status === 401) { window.location.href = 'login.html'; return; }
        if (!response.ok) throw new Error('Falha ao buscar sugestões.');
        
        const suggestions = await response.json();
        suggestionListBody.innerHTML = '';
        
        const statusMap = {
            'Aguardando': 'warning',
            'Produção': 'info',
            'Concluídas': 'success',
            'Descartada': 'danger'
        };

        suggestions.forEach(s => {
            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${s.id}</td>
                <td>${s.suggestion_text.substring(0, 80)}${s.suggestion_text.length > 80 ? '...' : ''}</td>
                <td><span class="badge bg-${statusMap[s.status] || 'secondary'}">${s.status}</span></td>
                <td>${s.username}</td>
                <td class="text-end">
                    ${s.status === 'Aguardando' ? `
                        <button class="btn btn-sm btn-success accept-suggestion-btn me-1" data-id="${s.id}">
                            <i class="fas fa-check"></i> Aceitar (Produção)
                        </button>
                        <button class="btn btn-sm btn-danger discard-suggestion-btn" data-id="${s.id}">
                            <i class="fas fa-times"></i> Descartar
                        </button>
                    ` : s.status === 'Produção' ? `
                         <button class="btn btn-sm btn-success complete-suggestion-btn" data-id="${s.id}">
                            <i class="fas fa-award"></i> Concluída
                        </button>
                    ` : `
                        <button class="btn btn-sm btn-outline-secondary" disabled>Processada</button>
                    `}
                </td>
            `;
            suggestionListBody.appendChild(row);
        });

        // Adicionar Listeners
        document.querySelectorAll('.accept-suggestion-btn').forEach(btn => btn.addEventListener('click', () => updateSuggestionStatus(btn.dataset.id, 'Produção')));
        document.querySelectorAll('.discard-suggestion-btn').forEach(btn => btn.addEventListener('click', () => updateSuggestionStatus(btn.dataset.id, 'Descartada')));
        document.querySelectorAll('.complete-suggestion-btn').forEach(btn => btn.addEventListener('click', () => updateSuggestionStatus(btn.dataset.id, 'Concluídas')));


    } catch (error) {
        suggestionListBody.innerHTML = `<tr><td colspan="5" class="text-center text-danger">${error.message}</td></tr>`;
    }
}

async function updateSuggestionStatus(id, newStatus) {
    if (newStatus === 'Descartada' && !confirm('Tem certeza de que deseja descartar esta sugestão?')) return;
    
    try {
        const response = await fetch(`${API_BASE_URL}/api/suggestions/${id}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
            body: JSON.stringify({ status: newStatus })
        });

        if (response.status === 401) { window.location.href = 'login.html'; return; }
        if (!response.ok) throw new Error('Falha ao atualizar status da sugestão.');

        fetchSuggestions();
    } catch (error) {
        alert(error.message);
    }
}

// ===================================================
// FUNÇÃO NOVO: LOGS DE AUDITORIA (V2.0)
// ===================================================

async function fetchAutuationLogs() {
    const logsListBody = document.getElementById('autuation-logs-list');
    logsListBody.innerHTML = '<tr><td colspan="6" class="text-center text-muted"><i class="fas fa-spinner fa-spin me-2"></i>A carregar logs...</td></tr>';

    try {
        const response = await fetch(`${API_BASE_URL}/api/admin/autuation-logs`, {
            method: 'GET',
            headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json'
            }
        });

        if (response.status === 401) { window.location.href = 'login.html'; return; }
        if (!response.ok) { throw new Error('Falha ao buscar logs de autuação.'); }

        const logs = await response.json();
        logsListBody.innerHTML = '';

        if (logs.length > 0) {
            logs.forEach(log => {
                const isFailure = log.status === 'FAILURE';
                const row = document.createElement('tr');
                
                if (isFailure) {
                    row.classList.add('table-danger'); 
                } else {
                    row.classList.add('table-success'); 
                }

                let detailsDisplay = '';
                // Tentativa de parsear e exibir detalhes
                if (log.details) {
                    try {
                        const detailsObj = JSON.parse(log.details);
                        if (isFailure && detailsObj.reason) {
                            detailsDisplay = `**Falha**: ${detailsObj.reason}`;
                            if (detailsObj.raw_data) {
                                detailsDisplay += ` | <button class="btn btn-sm btn-outline-secondary mt-1" onclick="alert('Dados Brutos:\\n' + JSON.stringify(${log.raw_data || log.details}, null, 2))">Ver Dados Brutos</button>`;
                            }
                        } else if (log.status === 'SUCCESS') {
                            detailsDisplay = `Processado com sucesso.`;
                        }
                    } catch (e) {
                        detailsDisplay = 'Erro ao ler detalhes JSON.';
                    }
                } else if (isFailure && log.raw_data) {
                    detailsDisplay = `Falha: Dados brutos não processados.`;
                }

                row.innerHTML = `
                    <td>${log.id}</td>
                    <td><span class="badge text-bg-${isFailure ? 'danger' : 'success'}">${log.status}</span></td>
                    <td>${new Date(log.processed_at).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}</td>
                    <td>${log.filename}</td>
                    <td>${log.processed_by_user || 'N/A'}</td>
                    <td>
                        <small>
                            ${detailsDisplay}
                        </small>
                    </td>
                `;
                logsListBody.appendChild(row);
            });
        } else {
            logsListBody.innerHTML = '<tr><td colspan="6" class="text-center">Nenhum log de autuação encontrado nos últimos 7 dias.</td></tr>';
        }

    } catch (error) {
        console.error('Erro:', error);
        logsListBody.innerHTML = `<tr><td colspan="6" class="text-center text-danger">${error.message} (Verifique se o backend está ativo)</td></tr>`;
    }
}