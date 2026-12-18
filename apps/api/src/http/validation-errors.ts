import { BadRequestException } from '@nestjs/common';
import type { ValidationError } from 'class-validator';

/**
 * Builds the error of a failed validation with the field of each message
 * (#153). The problem filter must not guess the field from the message text:
 * custom messages are sentences, not field names.
 */
export function validationExceptionFactory(errors: ValidationError[]): BadRequestException {
  const fields: Record<string, string[]> = {};
  const messages: string[] = [];
  const visit = (error: ValidationError, parent: string) => {
    const name = parent ? `${parent}.${error.property}` : error.property;
    for (const message of Object.values(error.constraints ?? {})) {
      messages.push(message);
      (fields[name] ??= []).push(message);
    }
    for (const child of error.children ?? []) visit(child, name);
  };
  for (const error of errors) visit(error, '');
  return new BadRequestException({ message: messages, fields });
}
