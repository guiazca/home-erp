import { afterEach, describe, expect, it, vi } from 'vitest';
import { markInPage, originOf } from './erp';

const answers = (...statuses: number[]) => {
  const fetch = vi.fn(() => Promise.resolve({ status: statuses.shift() }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
};

afterEach(() => vi.unstubAllGlobals());

describe('markInPage', () => {
  it('marks each game and leaves for later the one the server does not know yet', async () => {
    const fetch = answers(204, 404, 204);
    expect(await markInPage(['epic:a', 'epic:b', 'epic:c'])).toEqual({ result: 'ok', marked: ['epic:a', 'epic:c'] });
    expect(fetch).toHaveBeenCalledWith('/api/v1/game-deals/free-offers/epic%3Aa/claimed', { method: 'PUT', credentials: 'same-origin' });
  });

  it.each([
    [401, 'signed-out'],
    [403, 'app-off'],
    [502, 'unreachable'],
  ])('stops on %i and keeps what was marked', async (status, result) => {
    answers(204, status);
    expect(await markInPage(['epic:a', 'epic:b', 'epic:c'])).toEqual({ result, marked: ['epic:a'] });
  });
});

describe('originOf', () => {
  it('keeps the address without its path, and refuses anything else', () => {
    expect(originOf(' http://192.0.2.10:8080/jogos-gratis ')).toBe('http://192.0.2.10:8080');
    expect(originOf('casa')).toBeNull();
    expect(originOf('javascript:alert(1)')).toBeNull();
  });
});
