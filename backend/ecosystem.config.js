/**
 * backend/ecosystem.config.js
 * 
 * Configuração do PM2 para gerenciar os processos da aplicação Node.js.
 * Define configurações separadas para ambientes de desenvolvimento e produção.
 * 
 * - `painel-api`: O servidor Express principal.
 * - `ftp-worker`: Processo para ingestão de imagens via FTP.
 * - `cleanup-worker`: Processo para limpeza de dados e arquivos antigos.
 */

module.exports = {
  apps: [
    {
      name: 'painel-api',
      script: 'server.js',
      instances: 'max', // Utiliza o máximo de CPUs disponíveis
      exec_mode: 'cluster', // Modo cluster para balanceamento de carga
      watch: false, // Desabilitar watch em produção
      ignore_watch: ['node_modules', 'logs', '.env'],
      max_memory_restart: '500M', // Reinicia se o consumo de memória exceder 500MB
      env: {
        NODE_ENV: 'development',
        PORT: 3002,
      },
      env_production: {
        NODE_ENV: 'production',
        PORT: 3002,
      },
      log_date_format: 'YYYY-MM-DD HH:mm:ss.SSS',
      error_file: './logs/pm2-error.log',
      out_file: './logs/pm2-out.log',
    },
    {
      name: 'ftp-worker',
      script: 'ftp-worker.js',
      instances: 1, // Apenas uma instância para o worker FTP
      watch: false,
      env: {
        NODE_ENV: 'development',
      },
      env_production: {
        NODE_ENV: 'production',
      },
      log_date_format: 'YYYY-MM-DD HH:mm:ss.SSS',
      error_file: './logs/pm2-ftp-error.log',
      out_file: './logs/pm2-ftp-out.log',
    },
    {
      name: 'cleanup-worker',
      script: 'cleanup-worker.js',
      instances: 1, // Apenas uma instância para o worker de limpeza
      watch: false,
      env: {
        NODE_ENV: 'development',
      },
      env_production: {
        NODE_ENV: 'production',
      },
      log_date_format: 'YYYY-MM-DD HH:mm:ss.SSS',
      error_file: './logs/pm2-cleanup-error.log',
      out_file: './logs/pm2-cleanup-out.log',
    },
  ],
};