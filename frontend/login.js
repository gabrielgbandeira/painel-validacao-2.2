// frontend/login.js
document.addEventListener('DOMContentLoaded', () => {
    const loginForm = document.getElementById('login-form');
    const errorMessageDiv = document.getElementById('error-message');
    
    const API_BASE_URL = 'http://72.61.45.130:3002'; 

    loginForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;
        errorMessageDiv.classList.add('d-none');

        try {
            const response = await fetch(`${API_BASE_URL}/api/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password }),
            });

            const data = await response.json().catch(() => ({ error: 'Resposta do servidor não é JSON válido.' }));

            if (!response.ok) {
                errorMessageDiv.textContent = data.error || `Erro de Servidor: ${response.status}`;
                errorMessageDiv.classList.remove('d-none');
                return; 
            }

            localStorage.setItem('authToken', data.token);
            localStorage.setItem('user', JSON.stringify(data.user));

            // [MUDANÇA CRÍTICA] Redireciona TODOS os perfis para o novo 'hub.html'
            switch (data.user.role) {
                case 'admin':
                case 'Processamento':
                case 'autuador':
                    window.location.href = 'hub.html'; // <<< MODIFICADO
                    break;
                default:
                    errorMessageDiv.textContent = 'Perfil de utilizador desconhecido.';
                    errorMessageDiv.classList.remove('d-none');
                    localStorage.removeItem('authToken');
                    localStorage.removeItem('user');
            }

        } catch (error) {
            console.error("Erro fatal na comunicação:", error);
            errorMessageDiv.textContent = 'Não foi possível ligar ao servidor.';
            errorMessageDiv.classList.remove('d-none');
        }
    });
});