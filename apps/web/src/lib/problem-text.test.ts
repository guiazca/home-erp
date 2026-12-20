import { describe, expect, it } from 'vitest';
import { ApiError, type ProblemDetails } from './api';
import { catalogText, translatedFieldMessages } from './problem-text';
import { fieldErrorsOf } from './field-errors';

describe('catalogText', () => {
  it('returns the pt-PT text of a known code', () => {
    expect(catalogText('PRISMA_UNIQUE_CONFLICT')).toBe('Já existe um registo com estes valores.');
  });

  it('returns null for a missing or unknown code, so the caller shows the server text', () => {
    expect(catalogText(undefined)).toBeNull();
    expect(catalogText('CODIGO_QUE_NAO_EXISTE')).toBeNull();
  });
});

describe('translatedFieldMessages', () => {
  it('translates a field message by its code and keeps a custom one as it came', () => {
    const problem: Partial<ProblemDetails> = {
      errors: { newPassword: ['Tamanho inválido.'], name: ['a palavra tem de ter letras'] },
      fieldCodes: { newPassword: ['VALIDATION_LENGTH'], name: [null] },
    };
    expect(translatedFieldMessages(problem)).toEqual({
      newPassword: ['Tamanho inválido.'],
      name: ['a palavra tem de ter letras'],
    });
  });

  it('keeps the server text of an old API without fieldCodes', () => {
    expect(translatedFieldMessages({ errors: { amount: ['Montante inválido.'] } })).toEqual({ amount: ['Montante inválido.'] });
  });

  it('shows the catalog text, not the server text, when the code is known', () => {
    const problem: Partial<ProblemDetails> = {
      errors: { name: ['name should not be empty'] },
      fieldCodes: { name: ['VALIDATION_IS_NOT_EMPTY'] },
    };
    expect(translatedFieldMessages(problem)).toEqual({ name: ['Não pode estar vazio.'] });
  });
});

describe('fieldErrorsOf uses the catalog text', () => {
  it('translates by code', () => {
    const error = new ApiError(
      {
        title: 'Dados inválidos.',
        status: 400,
        errors: { name: ['name should not be empty'] },
        fieldCodes: { name: ['VALIDATION_IS_NOT_EMPTY'] },
      } as never,
      400,
    );
    expect(fieldErrorsOf(error)).toEqual({ name: 'Não pode estar vazio.' });
  });
});
