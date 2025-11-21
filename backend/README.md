# ==============================================================================
# ARQUIVO DE OBSERVAÇÕES (DESCRITIVO COMPLETO DO SISTEMA)
# Versão: 2.0
# Objetivo: Documentar a arquitetura, fluxo de trabalho e APIs para Superadmins.
# ==============================================================================

# --- I. Visão Geral e Arquitetura do Sistema ---
#
# O Painel de Validação 2.0 é um Sistema de Gerenciamento de Fluxo de Trabalho de Infração (IWF) 
# projetado para processamento e homologação de evidências de videomonitoramento.

# Componente | Tecnologia | Função Principal
# -----------------------------------------------------------------------------------------------------
# Backend (API) | Node.js (Express), PostgreSQL | Central de dados, autenticação (JWT), e exposição de serviços.
# Backend (API) | | Está configurado para rodar na porta 3002.
# Frontend (UI) | HTML5, JavaScript Puro, Bootstrap 5 | Interface responsiva para o fluxo de trabalho de validação e autuação.
# Workers | node-cron | Executa tarefas agendadas: Ingestão de Imagens (Monitoramento Local), Geração de Relatórios e Rotinas de Limpeza.
# Hospedagem | VPS Hostinger KVM 2, NGINX | NGINX faz proxy para a API na porta 3002 e serve o frontend estático em /v2.0/.

# --- II. Fluxo de Trabalho por Perfil (UX e Regras de Negócio) ---

# 1. Fluxo de Ingestão (Worker)
# * Fonte: O ftp-worker.js foi modificado para monitorar um diretório local (simulando a ingestão de arquivos).
# * Rastreabilidade: Ao detectar um novo camera_id, o worker o insere automaticamente na tabela 'cameras' com o status "Endereço Pendente".
# * Destino: As imagens são movidas para 'images/1_novas_imagens' e registradas no DB com status = 'Pendente'.

# 2. Perfil Processamento (Validação - index.html)
# * Objetivo: Triar evidências com status = 'Pendente'.
# * Ações: Validar (insere a placa), Descartar (invalida), ou marcar por motivos específicos (ex: placa_mal_conservada).
# * UX: A interface possui controles otimizados de zoom/pan e atalhos de teclado para alta produtividade.

# 3. Perfil Autuador (Homologação - autuacao.html)
# * Objetivo: Homologar evidências com status = 'Validada'.
# * Regra N-para-1: O formulário permite registrar múltiplas infrações para a mesma imagem de evidência (ex: 2 veículos distintos).
# * Tipificação: Usa a lista de Tipificações Padrão (administrada pelo Admin) para preenchimento.

# 4. Perfil Administrador (admin.html)
# * Utilizadores: CRUD de contas de usuário.
# * Endereços de Câmeras: Gerencia o campo 'address' para Câmeras com status "Endereço Pendente", agilizando o cadastro.
# * Tipificações Padrão: CRUD dos códigos de infração (código, descrição, gravidade, pontos).
# * Sugestões de Melhoria: Gerencia o fluxo de ideias submetidas por usuários (Status: Aguardando -> Produção -> Concluídas/Descartada).
# * Logs de Autuação: Dashboard de logs de auditoria (Detalhes na Seção III-B).

# --- III. Documentação Técnica da API ---

# A. Endpoint Principal de Dados Autuados (API de Integração)
# * Propósito: Exportar infrações prontas para sistemas externos.
# * Método: GET
# * Caminho: /api/integration/autuations
# * Restrição: Requer autenticação Bearer Token do perfil 'admin'.

# ESTRUTURA DE RETORNO:
# Campo | Tipo | Notas de Integração
# -----------------------------------------------------------------------------------------------------
# autuacao_id | INTEGER | CHAVE ÚNICA (PK). Use para garantir a idempotência.
# TipoDeAbordagem | STRING | Fixo: "videomonitoramento".
# Placa | STRING | Placa final, pós-edição/validação.
# Tipificacao | STRING | Código e descrição completa da infração.
# Observacao | STRING | Observação gerada pelo Painel (inclui o nome do autuador).
# HorarioDeCaptura | STRING | Timestamp original da câmera (ISO 8601).
# LinkParaImagem | STRING | URL completa para o arquivo estático via NGINX (/v2.0/images/).

# B. Dashboard de Logs de Auditoria (SRE)
# * Propósito: Fornecer visibilidade sobre a ingestão de logs de autuações externas.
# * Método: GET
# * Caminho: /api/admin/autuation-logs
# * Restrição: Requer autenticação Bearer Token do perfil 'admin'.
# * Fonte: Consulta registros da tabela 'audit_autuations' dos últimos 7 dias.

# CAMPOS CRÍTICOS:
# Coluna | Status/Detalhe Crítico | Ação Necessária do Superadmin
# -----------------------------------------------------------------------------------------------------
# status | 'FAILURE' (Linha Vermelha) | Indica que o registro não foi inserido.
# details / raw_data | Contém o motivo da falha ('reason') e os dados brutos. | Usado para corrigir o arquivo de lote na fonte antes de reprocessamento.
# processed_at | Logs retidos por 7 dias. | Monitorar se a ingestão externa está ativa.

# --- IV. Observações Finais de Infraestrutura ---

# * URLs Estáticas: O frontend V2.0 acessa arquivos estáticos (imagens/relatórios) usando o caminho NGINX: http://72.61.45.130/v2.0/images/...
# * Portas: A API usa a porta 3002 para requisições de dados (proxy NGINX) e a porta 80 é usada para acesso público.