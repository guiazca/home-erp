import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';
import { errorText } from './error-catalog';

/**
 * Texto em português europeu para as mensagens por omissão do class-validator, por
 * restrição (ADR-0036). Os DTOs sem mensagem própria não podem chegar ao utilizador em inglês.
 */
const DEFAULT_MESSAGES_PT: Record<string, string> = {
  whitelistValidation: 'Campo não reconhecido.',
  isString: 'Tem de ser texto.',
  isNotEmpty: 'Não pode estar vazio.',
  isNumberString: 'Tem de ser um número válido.',
  isInt: 'Tem de ser um número inteiro.',
  isBoolean: 'Tem de ser verdadeiro ou falso.',
  isEnum: 'Valor não permitido.',
  isIn: 'Valor não permitido.',
  isArray: 'Tem de ser uma lista.',
  arrayMinSize: 'A lista tem poucos itens.',
  arrayMaxSize: 'A lista tem demasiados itens.',
  isUUID: 'Identificador inválido.',
  isEmail: 'Email inválido.',
  length: 'Tamanho inválido.',
  minLength: 'Texto demasiado curto.',
  maxLength: 'Texto demasiado longo.',
  min: 'Valor abaixo do mínimo permitido.',
  max: 'Valor acima do máximo permitido.',
  matches: 'Formato inválido.',
};

/**
 * Código estável do catálogo `errors` (packages/i18n) para cada restrição. O
 * frontend traduz por este código; o texto acima continua no campo `errors` para
 * clientes antigos (ADR-0036, ponto 3).
 */
const CONSTRAINT_CODES: Record<string, string> = {
  whitelistValidation: 'VALIDATION_WHITELIST',
  isString: 'VALIDATION_IS_STRING',
  isNotEmpty: 'VALIDATION_IS_NOT_EMPTY',
  isNumberString: 'VALIDATION_IS_NUMBER_STRING',
  isInt: 'VALIDATION_IS_INT',
  isBoolean: 'VALIDATION_IS_BOOLEAN',
  isEnum: 'VALIDATION_IS_ENUM',
  isIn: 'VALIDATION_IS_IN',
  isArray: 'VALIDATION_IS_ARRAY',
  arrayMinSize: 'VALIDATION_ARRAY_MIN_SIZE',
  arrayMaxSize: 'VALIDATION_ARRAY_MAX_SIZE',
  isUUID: 'VALIDATION_IS_UUID',
  isEmail: 'VALIDATION_IS_EMAIL',
  length: 'VALIDATION_LENGTH',
  minLength: 'VALIDATION_MIN_LENGTH',
  maxLength: 'VALIDATION_MAX_LENGTH',
  min: 'VALIDATION_MIN',
  max: 'VALIDATION_MAX',
  matches: 'VALIDATION_MATCHES',
};

/** Usado quando a restrição não tem texto próprio: nunca se mostra a mensagem em inglês. */
const FALLBACK_PT = 'Valor inválido.';

/**
 * class-validator gera as mensagens por omissão a começar pelo nome do campo
 * («newPassword must be …»). Uma mensagem personalizada escrita pelo código não tem esse
 * padrão e é mantida como está.
 */
function isDefaultMessage(property: string, constraint: string, message: string): boolean {
  // Unknown properties are reported as «property <name> should not exist».
  return (
    message.startsWith(`${property} `) || (constraint === 'whitelistValidation' && message.startsWith('property '))
  );
}

/**
 * A DTO may name its message by catalog key (e.g. VALIDATION_AMOUNT_NOT_DECIMAL): the
 * text comes from the catalog, and the code travels with it (ADR-0036, opção B).
 */
function catalogCodeOf(message: string): string | null {
  return /^[A-Z][A-Z0-9_]*$/.test(message) && errorText(message) !== undefined ? message : null;
}

function translate(property: string, constraint: string, message: string): string {
  const code = catalogCodeOf(message);
  if (code) return errorText(code)!;
  if (!isDefaultMessage(property, constraint, message)) return message;
  return DEFAULT_MESSAGES_PT[constraint] ?? FALLBACK_PT;
}

/**
 * Código do catálogo para a mensagem, ou `null` quando a mensagem é personalizada
 * (texto escrito no DTO): nesse caso o texto de `errors` é o que se mostra.
 */
function codeOf(property: string, constraint: string, message: string): string | null {
  const code = catalogCodeOf(message);
  if (code) return code;
  if (!isDefaultMessage(property, constraint, message)) return null;
  return CONSTRAINT_CODES[constraint] ?? 'VALIDATION_INVALID';
}

/**
 * Builds the error of a failed validation with the field of each message
 * (#153). The problem filter must not guess the field from the message text:
 * custom messages are sentences, not field names. Default class-validator messages
 * are translated to pt-PT by constraint (ADR-0036). `fieldCodes` runs parallel to
 * `fields`: each entry is the catalog code, or `null` for a custom message.
 */
export function validationExceptionFactory(errors: ValidationError[]): BadRequestException {
  const fields: Record<string, string[]> = {};
  const fieldCodes: Record<string, (string | null)[]> = {};
  const messages: string[] = [];
  const visit = (error: ValidationError, parent: string) => {
    const name = parent ? `${parent}.${error.property}` : error.property;
    for (const [constraint, message] of Object.entries(error.constraints ?? {})) {
      const text = translate(error.property, constraint, message);
      messages.push(text);
      (fields[name] ??= []).push(text);
      (fieldCodes[name] ??= []).push(codeOf(error.property, constraint, message));
    }
    for (const child of error.children ?? []) visit(child, name);
  };
  for (const error of errors) visit(error, '');
  return new BadRequestException({ message: messages, fields, fieldCodes });
}
