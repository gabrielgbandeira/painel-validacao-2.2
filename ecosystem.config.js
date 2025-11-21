module.exports = {
  apps : [
    {
      name: "painel-validacao-v2-api",
      script: "backend/server.js",
      cwd: "/var/www/v2.0",
      instances: 1,
      exec_mode: "fork",
      watch: true, // Habilita o watch para desenvolvimento
      ignore_watch: ["node_modules", "backend/images", "backend/public/reports"], // Ignora diretórios grandes/logs
      env: {
        "NODE_ENV": "production",
      },
      // Logs específicos para o PM2
      out_file: "logs/api-out.log", 
      error_file: "logs/api-error.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss"
    },
    {
      name: "painel-validacao-v2-audit-worker",
      script: "backend/audit-worker.js",
      cwd: "/var/www/v2.0",
      instances: 1,
      exec_mode: "fork",
      watch: false, // Workers geralmente não precisam de watch
      env: {
        "NODE_ENV": "production",
      },
      // Logs específicos para o Worker
      out_file: "logs/worker-audit-out.log",
      error_file: "logs/worker-audit-error.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss"
    }
    // Adicionar outros workers aqui (ftp-worker, report-worker, cleanup-worker) se necessário
  ]
}