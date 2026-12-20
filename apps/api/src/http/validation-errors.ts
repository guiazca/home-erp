import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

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

/** Usado quando a restrição não tem texto próprio: nunca se mostra a mensagem em inglês. */
const FALLBACK_PT = 'Valor inválido.';

/**
 * class-validator gera as mensagens por omissão a começar pelo nome do campo
 * («newPassword must be …»). Uma mensagem personalizada escrita pelo código não tem esse
 * padrão e é mantida como está.
 */
function translate(property: string, constraint: string, message: string): string {
  // Unknown properties are reported as «property <name> should not exist».
  const isDefault =
    message.startsWith(`${property} `) || (constraint === 'whitelistValidation' && message.startsWith('property '));
  if (!isDefault) return message;
  return DEFAULT_MESSAGES_PT[constraint] ?? FALLBACK_PT;
}

/**
 * Builds the error of a failed validation with the field of each message
 * (#153). The problem filter must not guess the field from the message text:
 * custom messages are sentences, not field names. Default class-validator messages
 * are translated to pt-PT by constraint (ADR-0036).
 */
export function validationExceptionFactory(errors: ValidationError[]): BadRequestException {
  const fields: Record<string, string[]> = {};
  const messages: string[] = [];
  const visit = (error: ValidationError, parent: string) => {
    const name = parent ? `${parent}.${error.property}` : error.property;
    for (const [constraint, message] of Object.entries(error.constraints ?? {})) {
      const text = translate(error.property, constraint, message);
      messages.push(text);
      (fields[name] ??= []).push(text);
    }
    for (const child of error.children ?? []) visit(child, name);
  };
  for (const error of errors) visit(error, '');
  return new BadRequestException({ message: messages, fields });
}
