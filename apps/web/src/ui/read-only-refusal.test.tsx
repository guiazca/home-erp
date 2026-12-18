// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { ApiError } from '../lib/api';
import { problemMessage } from './index';

describe('a write refused to a read-only member (UI-RO-01, #152)', () => {
  it('shows the server reason instead of a generic failure', () => {
    const error = new ApiError({ type: 'about:blank', title: 'Forbidden', status: 403, detail: 'O seu acesso é só de leitura.' }, 403);
    expect(problemMessage(error)).toBe('O seu acesso é só de leitura.');
  });
});
