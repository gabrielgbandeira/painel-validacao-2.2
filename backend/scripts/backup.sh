#!/bin/bash

# ==============================================================================
# SCRIPT DE BACKUP AUTOMÁTICO DO POSTGRESQL
# ------------------------------------------------------------------------------
# Este script realiza um backup completo de um banco de dados PostgreSQL,
# comprime o backup e gerencia a rotação, mantendo apenas os backups dos
# últimos N dias. Ideal para ser agendado via cron.
#
# Uso:
# 1. Edite as variáveis de configuração abaixo.
# 2. Conceda permissões de execução: chmod +x /path/to/your/backup.sh
# 3. Agende no crontab (ex: para executar diariamente à 01:00 AM):
#    0 1 * * * /bin/bash /path/to/your/backup.sh
#    (Certifique-se de que o usuário do cron tenha acesso ao PGPASSWORD ou .pgpass)
# ==============================================================================

# --- 1. VARIÁVEIS DE CONFIGURAÇÃO ---
DB_USER="painel_prod"             # Usuário do PostgreSQL com permissões de backup
DB_HOST="localhost"               # Host do PostgreSQL (ex: localhost, 127.0.0.1)
DB_NAME="painel_validacao"        # Nome do banco de dados a ser backupado
BACKUP_DIR="/var/backups/painel_validacao_db" # Diretório onde os backups serão armazenados
LOG_FILE="/var/log/painel_validacao_db_backup.log" # Arquivo para registrar logs do script
RETENTION_DAYS=7                  # Número de dias para manter os backups (ex: 7 para uma semana)

# ATENÇÃO: Por segurança, evite hardcodar a senha aqui.
# Considere usar:
# 1. Variável de ambiente PGPASSWORD no ambiente do cron.
#    Ex: PGPASSWORD="sua_senha_secreta" 0 1 * * * /bin/bash /path/to/your/backup.sh
# 2. Arquivo .pgpass no diretório home do usuário que executa o cron.
#    Formato: hostname:port:database:username:password
#    Permissões: chmod 0600 ~/.pgpass
# Para este script, assumimos que PGPASSWORD será fornecida via ambiente ou .pgpass.
# Se precisar testar localmente com senha, descomente e preencha a linha abaixo:
# export PGPASSWORD="sua_senha_secreta_aqui"

# --- 2. FUNÇÕES DE LOGGING E TRATAMENTO DE ERROS ---
log_message() {
    local type="$1" # INFO, WARN, ERROR
    local message="$2"
    TIMESTAMP=$(date +"%Y-%m-%d %H:%M:%S")
    echo "[$TIMESTAMP] [$type] $message" | tee -a "$LOG_FILE"
}

log_info() {
    log_message "INFO" "$1"
}

log_warn() {
    log_message "WARN" "$1"
}

log_error() {
    log_message "ERROR" "$1"
    exit 1 # Sair do script em caso de erro crítico
}

# --- 3. PREPARAÇÃO DO AMBIENTE ---
# Cria o diretório de backup se não existir
mkdir -p "$BACKUP_DIR" || log_error "Falha ao criar diretório de backup: $BACKUP_DIR. Verifique permissões."

# Cria ou garante que o arquivo de log exista
touch "$LOG_FILE" || log_error "Falha ao criar arquivo de log: $LOG_FILE. Verifique permissões."

log_info "Iniciando script de backup para o banco de dados '$DB_NAME' em '$DB_HOST'."

# --- 4. REALIZAR BACKUP COM PG_DUMP E COMPRESSÃO ---
DATE_FORMAT=$(date +"%Y%m%d_%H%M%S")
BACKUP_FILE="$BACKUP_DIR/$DB_NAME-$DATE_FORMAT.sql.gz"

log_info "Executando pg_dump para '$DB_NAME'. Saída para: $BACKUP_FILE"

# O comando pg_dump -Fc cria um arquivo de formato personalizado, ideal para pg_restore.
# A saída é então pipeada para gzip para compressão.
pg_dump -U "$DB_USER" -h "$DB_HOST" -Fc "$DB_NAME" | gzip > "$BACKUP_FILE"

if [ $? -eq 0 ]; then
    log_info "Backup de '$DB_NAME' criado com sucesso."
else
    log_error "Falha ao criar backup de '$DB_NAME'. Verifique as credenciais do DB, conectividade ou permissões."
fi

# --- 5. ROTAÇÃO DE BACKUPS (EXCLUIR ARQUIVOS ANTIGOS) ---
log_info "Iniciando rotação de backups. Excluindo arquivos mais antigos que $RETENTION_DAYS dias..."

# Encontra e deleta arquivos de backup com o padrão correto, modificados há mais de RETENTION_DAYS dias.
find "$BACKUP_DIR" -type f -name "$DB_NAME-*.sql.gz" -mtime +"$RETENTION_DAYS" -delete

if [ $? -eq 0 ]; then
    log_info "Rotação de backups concluída. Arquivos antigos excluídos com sucesso."
else
    log_warn "Falha na rotação de backups. Pode haver problemas de permissão ou arquivos não foram encontrados."
fi

log_info "Script de backup concluído com sucesso."

# ==============================================================================
# FIM DO SCRIPT
# ==============================================================================