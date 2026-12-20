import { describe, expect, it } from 'vitest';
import { ApiError } from './api';
import { fieldErrorsOf } from './field-errors';

describe('fieldErrorsOf (#153)', () => {
  it('maps each field of a validation problem to its own message', () => {
    const error = new ApiError(
      { title: 'Dados inválidos.', status: 400, errors: { amount: ['Montante inválido.'], date: ['Data em falta.'] } } as never,
      400,
    );
    expect(fieldErrorsOf(error)).toEqual({ amount: 'Montante inválido.', date: 'Data em falta.' });
  });

  it('joins several messages of the same field with a space', () => {
    const error = new ApiError(
      { title: 'Dados inválidos.', status: 400, errors: { name: ['Nome em falta.', 'Nome demasiado longo.'] } } as never,
      400,
    );
    expect(fieldErrorsOf(error)).toEqual({ name: 'Nome em falta. Nome demasiado longo.' });
  });

  it('returns nothing when the problem names no field', () => {
    expect(fieldErrorsOf(new ApiError({ title: 'Não autorizado.', status: 403 } as never, 403))).toEqual({});
  });

  it('returns nothing for an error that is not an API answer', () => {
    expect(fieldErrorsOf(new Error('boom'))).toEqual({});
    expect(fieldErrorsOf(null)).toEqual({});
  });
});
