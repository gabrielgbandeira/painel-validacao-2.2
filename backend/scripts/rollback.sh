#!/bin/bash
#
# Arquivo: backend/scripts/rollback.sh
# Descrição: Script para realizar rollback de deploy em ambiente de produção.
#            Este script para os serviços, restaura o código de uma versão anterior
#            do Git, e opcionalmente restaura o banco de dados de um backup.
#            Projetado para uso em emergências.
#
# Uso:
#   1. Navegue até o diretório raiz do projeto (painel-validacao-dev).
#   2. Execute: bash backend/scripts/rollback.sh [VERSAO_DO_BACKUP_GIT] [OPCIONAL: CAMINHO_DO_BACKUP_DB]
#   Exemplo: bash backend/scripts/rollback.sh v2.2 /var/backups/painel_20231027.sql
#
# Requisitos:
#   - Git instalado e configurado no servidor.
#   - PM2 instalado e configurado.
#   - Acesso ao PostgreSQL (usuário 'postgres' ou outro com privilégios).
#   - Arquivos de backup do banco de dados (se for restaurar o DB).
#   - Permissões de execução para o script.
#

# --- Variáveis de Configuração ---
DEPLOY_DIR="/var/www/painel-validacao" # Diretório raiz do seu projeto em produção
BACKEND_DIR="${DEPLOY_DIR}/backend"
LOG_FILE="${DEPLOY_DIR}/logs/rollback.log"
TIMESTAMP=$(date +"%Y-%m-%d %H:%M:%S")

# --- Cores para saída no terminal ---
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# --- Funções de Logging ---
log_message() {
    local type="$1"
    local message="$2"
    echo -e "${TIMESTAMP} [${type}] ${message}" | tee -a "${LOG_FILE}"
}

log_info() {
    log_message "INFO" "${BLUE}${1}${NC}"
}

log_warn() {
    log_message "WARN" "${YELLOW}${1}${NC}"
}

log_error() {
    log_message "ERROR" "${RED}${1}${NC}"
    exit 1
}

# --- Tratamento de Erros ---
handle_error() {
    local last_command="$BASH_COMMAND"
    local line_number="$BASH_LINENO"
    log_error "Ocorreu um erro inesperado na linha ${line_number} durante a execução de: '${last_command}'. Rollback abortado."
}

# Ativar tratamento de erros
set -e
trap 'handle_error' ERR

# --- Funções de Ação ---

confirm_action() {
    log_warn "ATENÇÃO: Este script irá realizar um ROLLBACK no ambiente de produção."
    log_warn "Isso pode causar interrupção do serviço e perda de dados se não for feito corretamente."
    read -p "Você tem certeza que deseja continuar? (s/N): " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Ss]$ ]]; then
        log_info "Rollback cancelado pelo usuário."
        exit 0
    fi
}

stop_pm2_processes() {
    log_info "Parando todos os processos PM2..."
    pm2 stop all || log_warn "Nenhum processo PM2 encontrado ou erro ao parar. Continuando..."
    log_info "Processos PM2 parados."
}

restore_code_from_git() {
    local version="$1"
    log_info "Restaurando código para a versão Git: ${version}..."
    cd "${DEPLOY_DIR}" || log_error "Diretório de deploy '${DEPLOY_DIR}' não encontrado."
    git fetch --all
    git reset --hard "origin/${version}" || git reset --hard "${version}" || log_error "Falha ao restaurar versão Git '${version}'. Verifique se a branch/tag existe."
    log_info "Código restaurado para a versão ${version}."

    log_info "Reinstalando dependências do backend..."
    cd "${BACKEND_DIR}" || log_error "Diretório do backend '${BACKEND_DIR}' não encontrado."
    npm install --production || log_error "Falha ao reinstalar dependências do backend."
    log_info "Dependências do backend reinstaladas."
}

restore_database() {
    local db_backup_path="$1"
    if [ -z "$db_backup_path" ]; then
        log_info "Nenhum caminho de backup do banco de dados fornecido. Pulando restauração do DB."
        return 0
    fi

    log_warn "Restaurando banco de dados de: ${db_backup_path}..."
    log_warn "Isso irá APAGAR os dados atuais do banco de dados 'painel_validacao' e substituí-los pelo backup."
    read -p "Você tem certeza que deseja restaurar o banco de dados? (s/N): " -n 1 -r
    echo
    if [[ ! $REPLY =~ ^[Ss]$ ]]; then
        log_info "Restauração do banco de dados cancelada pelo usuário."
        return 0
    fi

    if [ ! -f "$db_backup_path" ]; then
        log_error "Arquivo de backup do banco de dados '${db_backup_path}' não encontrado."
    fi

    log_info "Conectando ao PostgreSQL para restaurar o banco de dados..."
    # Assumindo que o usuário 'postgres' tem acesso e o banco 'painel_validacao' existe
    # Adapte o usuário e nome do banco conforme sua configuração
    sudo -u postgres psql -c "SELECT pg_terminate_backend(pg_stat_activity.pid) FROM pg_stat_activity WHERE pg_stat_activity.datname = 'painel_validacao';" || log_warn "Não foi possível terminar conexões ativas com o DB 'painel_validacao'. Pode haver bloqueios."
    sudo -u postgres dropdb painel_validacao || log_warn "Não foi possível dropar o DB 'painel_validacao'. Pode não existir."
    sudo -u postgres createdb painel_validacao -O painel_prod || log_error "Falha ao criar o DB 'painel_validacao'."
    sudo -u postgres psql -d painel_validacao -f "${db_backup_path}" || log_error "Falha ao restaurar o banco de dados de '${db_backup_path}'."
    
    log_info "Banco de dados restaurado com sucesso de '${db_backup_path}'."
}

start_pm2_processes() {
    log_info "Iniciando processos PM2 com ambiente de produção..."
    cd "${BACKEND_DIR}" || log_error "Diretório do backend '${BACKEND_DIR}' não encontrado."
    pm2 start ecosystem.config.js --env production || log_error "Falha ao iniciar processos PM2."
    pm2 save || log_warn "Falha ao salvar configuração PM2."
    log_info "Processos PM2 iniciados com sucesso."
}

# --- Lógica Principal ---
log_info "Iniciando script de Rollback."

# Validar argumentos
if [ -z "$1" ]; then
    log_error "Uso: bash backend/scripts/rollback.sh [VERSAO_DO_BACKUP_GIT] [OPCIONAL: CAMINHO_DO_BACKUP_DB]"
fi

BACKUP_VERSION="$1"
DB_BACKUP_PATH="$2"

confirm_action

stop_pm2_processes
restore_code_from_git "${BACKUP_VERSION}"
restore_database "${DB_BACKUP_PATH}" # Esta função verifica se o caminho foi fornecido
start_pm2_processes

log_info "${GREEN}Rollback para a versão '${BACKUP_VERSION}' concluído com sucesso!${NC}"
log_info "Verifique os logs do PM2 e o status da aplicação."

exit 0