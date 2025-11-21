// frontend/reports.js
const token = localStorage.getItem('authToken');
const user = JSON.parse(localStorage.getItem('user'));
// CORREÇÃO: IP FIXO ALTERADO PARA O ENDEREÇO DE REDE ATUAL
const API_BASE_URL = 'http://72.61.45.130:3002';

// Apenas administradores devem aceder a esta página
if (!token || !user || user.role !== 'admin') {
    window.location.href = 'login.html'; 
}

document.addEventListener('DOMContentLoaded', () => {
    const reportListBody = document.getElementById('report-list');
    const refreshButton = document.getElementById('refresh-reports');
    
    // Função para mostrar/esconder links de navegação com base no perfil
    const setupNavbar = () => {
        const validationLink = document.getElementById('validation-link-li');
        const homologationLink = document.getElementById('homologation-link-li');
        const adminLink = document.getElementById('admin-link-li');
        
        // Esconde todos por defeito
        validationLink.classList.add('d-none');
        homologationLink.classList.add('d-none');
        adminLink.classList.add('d-none');
        
        // Mostra com base no perfil
        if (user.role === 'admin') {
            validationLink.classList.remove('d-none');
            homologationLink.classList.remove('d-none');
            adminLink.classList.remove('d-none');
        } else if (user.role === 'Processamento') {
            validationLink.classList.remove('d-none');
        } else if (user.role === 'autuador') {
            homologationLink.classList.remove('d-none');
        }
    };

    const fetchReports = async () => {
        reportListBody.innerHTML = '<tr><td colspan="3" class="text-center">A carregar relatórios...</td></tr>';
        try {
            // Usa API_BASE_URL (corrigido para o IP de rede)
            const response = await fetch(`${API_BASE_URL}/api/reports`, {
                headers: { 'Authorization': `Bearer ${token}` }
            });

            if (!response.ok) {
                 if (response.status === 401) { window.location.href = 'login.html'; }
                throw new Error('Falha ao procurar relatórios.');
            }

            const reports = await response.json();
            reportListBody.innerHTML = '';

            if (reports.length > 0) {
                reports.forEach(report => {
                    const row = document.createElement('tr');
                    row.innerHTML = `
                        <td>${report.filename}</td>
                        <td>${report.lastModified}</td>
                        <td>
                            <a href="${API_BASE_URL}${report.url}" class="btn btn-sm btn-primary" download>
                                <i class="fas fa-download me-2"></i>Descarregar
                            </a>
                        </td>
                    `;
                    reportListBody.appendChild(row);
                });
            } else {
                reportListBody.innerHTML = '<tr><td colspan="3" class="text-center">Nenhum relatório encontrado.</td></tr>';
            }
        } catch (error) {
            console.error('Erro:', error);
            reportListBody.innerHTML = `<tr><td colspan="3" class="text-center text-danger">${error.message} (Verifique se o backend está ativo)</td></tr>`;
        }
    };
    
    refreshButton.addEventListener('click', fetchReports);
    
    setupNavbar();
    fetchReports();
});