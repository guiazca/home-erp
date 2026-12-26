import { describe, expect, it, vi } from 'vitest';
import { generateIdempotencyKey } from './idempotency';

describe('generateIdempotencyKey', () => {
  it('gera chaves no formato aceite pela API: 8 a 80 caracteres, letras, dígitos, hífen e sublinhado', () => {
    for (let i = 0; i < 50; i++) {
      const key = generateIdempotencyKey();
      expect(key.length).toBeGreaterThanOrEqual(8);
      expect(key.length).toBeLessThanOrEqual(80);
      expect(key).toMatch(/^[A-Za-z0-9_-]+$/);
    }
  });

  it('gera 128 bits aleatórios em hexadecimal (WEB-02-10: um só gerador, com entropia criptográfica)', () => {
    const key = generateIdempotencyKey();
    expect(key).toMatch(/^[0-9a-f]{32}$/);
  });

  it('usa o gerador criptográfico, não Math.random', () => {
    const random = vi.spyOn(Math, 'random');
    try {
      generateIdempotencyKey();
      expect(random).not.toHaveBeenCalled();
    } finally {
      random.mockRestore();
    }
  });

  it('não repete chaves em gerações sucessivas', () => {
    const keys = new Set(Array.from({ length: 500 }, () => generateIdempotencyKey()));
    expect(keys.size).toBe(500);
  });
});
