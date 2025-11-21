/**
 * backend/middleware/validation.js
 *
 * Middleware de Validação de Input.
 * Utiliza a biblioteca Joi para definir esquemas de validação para os dados
 * de entrada (req.body) de diferentes endpoints.
 * Garante que os dados recebidos estejam no formato e tipo esperados.
 *
 * Dependências: joi, winston (para logger)
 */

const Joi = require('joi');
const { logger } = require('./auditLogger'); // Usar o logger centralizado

// ============================================================================\
// ESQUEMAS DE VALIDAÇÃO JOI
// ============================================================================\

const schemas = {
  /**
   * Esquema para atualização de evidências (validar/descartar).
   * @property {string} action - Ação a ser realizada ('validar' ou 'descartar').
   * @property {string} [license_plate] - Placa do veículo (obrigatório se action for 'validar').
   * @property {string} [status] - Novo status da evidência (opcional, pode ser inferido).
   */
  evidenceUpdate: Joi.object({
    action: Joi.string().valid('validar', 'descartar').required()
      .messages({
        'any.only': 'Ação deve ser "validar" ou "descartar".',
        'any.required': 'A ação é obrigatória.'
      }),
    license_plate: Joi.string().pattern(/^[A-Z]{3}\d[A-Z0-9]\d{2}$/) // Padrão Mercosul (3 letras, 1 número, 1 letra/número, 2 números)
      .allow(null, '') // Permitir nulo ou vazio se não for validar
      .messages({
        'string.pattern.base': 'Formato da placa inválido. Use o padrão Mercosul (ex: ABC1D23).'
      }),
    status: Joi.string().valid('Pendente', 'Validada', 'Rejeitada', 'Autuada', 'Descartada').optional()
  }).custom((value, helpers) => {
    // Lógica condicional: se a ação for 'validar', license_plate é obrigatório
    if (value.action === 'validar' && (!value.license_plate || value.license_plate.trim() === '')) {
      return helpers.error('any.required', { label: 'license_plate' });
    }
    return value;
  }, 'License Plate Conditional Validation').messages({
    'any.required': 'A placa é obrigatória para validar a evidência.'
  }),

  /**
   * Esquema para criação de autuações.
   * @property {number} evidence_id - ID da evidência relacionada.
   * @property {string} license_plate - Placa do veículo autuado.
   * @property {string} infraction_type - Código da tipificação da infração.
   */
  autuacao: Joi.object({
    evidence_id: Joi.number().integer().positive().required()
      .messages({
        'number.base': 'ID da evidência deve ser um número.',
        'number.integer': 'ID da evidência deve ser um número inteiro.',
        'number.positive': 'ID da evidência deve ser um número positivo.',
        'any.required': 'O ID da evidência é obrigatório.'
      }),
    license_plate: Joi.string().pattern(/^[A-Z]{3}\d[A-Z0-9]\d{2}$/).required()
      .messages({
        'string.pattern.base': 'Formato da placa inválido. Use o padrão Mercosul (ex: ABC1D23).',
        'any.required': 'A placa é obrigatória.'
      }),
    infraction_type: Joi.string().pattern(/^\d{3}-\d{2}$/).required() // Ex: "574-63"
      .messages({
        'string.pattern.base': 'Formato do tipo de infração inválido. Use o padrão XXX-YY (ex: 574-63).',
        'any.required': 'O tipo de infração é obrigatório.'
      })
  }),

  /**
   * Esquema para criação de novos usuários.
   * @property {string} username - Nome de usuário.
   * @property {string} password - Senha do usuário.
   * @property {string} role - Papel do usuário ('superadmin', 'admin', 'autuador', 'processamento').
   */
  userCreate: Joi.object({
    username: Joi.string().alphanum().min(3).max(30).required()
      .messages({
        'string.alphanum': 'Nome de usuário deve conter apenas letras e números.',
        'string.min': 'Nome de usuário deve ter no mínimo {#limit} caracteres.',
        'string.max': 'Nome de usuário deve ter no máximo {#limit} caracteres.',
        'any.required': 'O nome de usuário é obrigatório.'
      }),
    password: Joi.string().min(8).required()
      .messages({
        'string.min': 'Senha deve ter no mínimo {#limit} caracteres.',
        'any.required': 'A senha é obrigatória.'
      }),
    role: Joi.string().valid('superadmin', 'admin', 'autuador', 'processamento').required()
      .messages({
        'any.only': 'Papel inválido. Deve ser "superadmin", "admin", "autuador" ou "processamento".',
        'any.required': 'O papel do usuário é obrigatório.'
      })
  }),

  /**
   * Esquema para criação de novas câmeras.
   * @property {string} camera_id - ID único da câmera.
   * @property {string} address - Endereço ou localização da câmera.
   */
  cameraCreate: Joi.object({
    camera_id: Joi.string().min(3).max(50).required()
      .messages({
        'string.min': 'ID da câmera deve ter no mínimo {#limit} caracteres.',
        'string.max': 'ID da câmera deve ter no máximo {#limit} caracteres.',
        'any.required': 'O ID da câmera é obrigatório.'
      }),
    address: Joi.string().min(5).max(255).required()
      .messages({
        'string.min': 'Endereço deve ter no mínimo {#limit} caracteres.',
        'string.max': 'Endereço deve ter no máximo {#limit} caracteres.',
        'any.required': 'O endereço da câmera é obrigatório.'
      })
  }),

  /**
   * Esquema para atualização de câmeras.
   * @property {string} [address] - Novo endereço ou localização da câmera.
   * @property {string} [status] - Novo status da câmera.
   */
  cameraUpdate: Joi.object({
    address: Joi.string().min(5).max(255).optional()
      .messages({
        'string.min': 'Endereço deve ter no mínimo {#limit} caracteres.',
        'string.max': 'Endereço deve ter no máximo {#limit} caracteres.'
      }),
    status: Joi.string().valid('Ativo', 'Inativo', 'Manutenção').optional()
      .messages({
        'any.only': 'Status inválido. Deve ser "Ativo", "Inativo" ou "Manutenção".'
      })
  }).min(1) // Pelo menos um campo deve ser fornecido para atualização
    .messages({
      'object.min': 'Pelo menos um campo (address ou status) deve ser fornecido para atualização da câmera.'
    }),

  /**
   * Esquema para criação de tipificações.
   * @property {string} code - Código da tipificação (ex: "574-63").
   * @property {string} description - Descrição da infração.
   * @property {string} severity - Severidade da infração ('Baixa', 'Média', 'Alta', 'Gravíssima').
   * @property {number} points - Pontos na CNH.
   */
  tipificacaoCreate: Joi.object({
    code: Joi.string().pattern(/^\d{3}-\d{2}$/).required()
      .messages({
        'string.pattern.base': 'Formato do código da tipificação inválido. Use o padrão XXX-YY (ex: 574-63).',
        'any.required': 'O código da tipificação é obrigatório.'
      }),
    description: Joi.string().min(5).max(255).required()
      .messages({
        'string.min': 'Descrição deve ter no mínimo {#limit} caracteres.',
        'string.max': 'Descrição deve ter no máximo {#limit} caracteres.',
        'any.required': 'A descrição é obrigatória.'
      }),
    severity: Joi.string().valid('Baixa', 'Média', 'Alta', 'Gravíssima').required()
      .messages({
        'any.only': 'Severidade inválida. Deve ser "Baixa", "Média", "Alta" ou "Gravíssima".',
        'any.required': 'A severidade é obrigatória.'
      }),
    points: Joi.number().integer().min(0).max(7).required()
      .messages({
        'number.base': 'Pontos devem ser um número.',
        'number.integer': 'Pontos devem ser um número inteiro.',
        'number.min': 'Pontos devem ser no mínimo {#limit}.',
        'number.max': 'Pontos devem ser no máximo {#limit}.',
        'any.required': 'Os pontos são obrigatórios.'
      })
  }),

  /**
   * Esquema para atualização de tipificações.
   * @property {string} [description] - Nova descrição da infração.
   * @property {string} [severity] - Nova severidade da infração.
   * @property {number} [points] - Novos pontos na CNH.
   */
  tipificacaoUpdate: Joi.object({
    description: Joi.string().min(5).max(255).optional()
      .messages({
        'string.min': 'Descrição deve ter no mínimo {#limit} caracteres.',
        'string.max': 'Descrição deve ter no máximo {#limit} caracteres.'
      }),
    severity: Joi.string().valid('Baixa', 'Média', 'Alta', 'Gravíssima').optional()
      .messages({
        'any.only': 'Severidade inválida. Deve ser "Baixa", "Média", "Alta" ou "Gravíssima".'
      }),
    points: Joi.number().integer().min(0).max(7).optional()
      .messages({
        'number.base': 'Pontos devem ser um número.',
        'number.integer': 'Pontos devem ser um número inteiro.',
        'number.min': 'Pontos devem ser no mínimo {#limit}.',
        'number.max': 'Pontos devem ser no máximo {#limit}.'
      })
  }).min(1) // Pelo menos um campo deve ser fornecido para atualização
    .messages({
      'object.min': 'Pelo menos um campo (description, severity ou points) deve ser fornecido para atualização da tipificação.'
    })
};

// ============================================================================\
// FUNÇÃO MIDDLEWARE DE VALIDAÇÃO
// ============================================================================\

/**
 * Middleware genérico para validar o corpo da requisição (req.body)
 * contra um esquema Joi pré-definido.
 *
 * @param {string} schemaName - O nome do esquema Joi a ser usado (chave no objeto `schemas`).
 * @returns {function} - Um middleware Express que executa a validação.
 */
function validateInput(schemaName) {
  return (req, res, next) => {
    const schema = schemas[schemaName];

    // 1. Verificar se o esquema solicitado existe
    if (!schema) {
      logger.error(`Erro de configuração: Esquema de validação '${schemaName}' não encontrado.`, {
        ip: req.ip,
        path: req.path,
        method: req.method
      });
      return res.status(500).json({ error: 'Internal Server Error', message: `Esquema de validação '${schemaName}' não configurado.` });
    }

    // 2. Validar o corpo da requisição
    const { error, value } = schema.validate(req.body, {
      abortEarly: false, // Coleta todos os erros de validação, não para no primeiro
      allowUnknown: false // Não permite campos que não estão definidos no esquema
    });

    // 3. Se houver erros de validação, retornar 400 Bad Request
    if (error) {
      const validationErrors = error.details.map(d => ({
        field: d.path.join('.'),
        message: d.message.replace(/\"/g, '') // Remove aspas duplas das mensagens
      }));
      logger.warn(`Falha na validação de input para '${schemaName}':`, {
        ip: req.ip,
        userId: req.user?.id,
        username: req.user?.username,
        path: req.path,
        method: req.method,
        errors: validationErrors
      });
      return res.status(400).json({
        error: 'Validation Failed',
        message: 'Os dados fornecidos são inválidos.',
        details: validationErrors
      });
    }

    // 4. Se a validação for bem-sucedida, anexa os dados validados à requisição
    // Isso garante que o restante da aplicação use dados já limpos e validados.
    req.validatedBody = value;
    logger.debug(`Validação de input bem-sucedida para '${schemaName}'.`, {
      ip: req.ip,
      userId: req.user?.id,
      username: req.user?.username,
      path: req.path,
      method: req.method
    });
    next();
  };
}

module.exports = {
  validateInput,
  schemas // Exporta os schemas também, caso sejam necessários para testes ou outras validações
};