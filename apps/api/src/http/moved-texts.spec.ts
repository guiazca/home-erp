import { IsString, validateSync } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../config/env';
import { MaintenanceMiddleware } from '../maintenance/maintenance.middleware';
import type { MaintenanceService } from '../maintenance/maintenance.service';
import { IsCivilDate, IsCivilMonthOrDate, IsCurrencyCode } from '../shared/validation';
import { errorText, textOrCode } from './error-catalog';

/**
 * ADR-0036: these texts moved from the code to packages/i18n. The person must read
 * exactly what they read before, so each one is pinned here to its previous value.
 */

const SAVED = ['NODE_ENV', 'SESSION_SECRET', 'DATABASE_URL', 'SYSTEM_INFO_TOKEN'] as const;
const saved = Object.fromEntries(SAVED.map((k) => [k, process.env[k]]));

function restoreEnv(): void {
  for (const k of SAVED) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
}

function baseEnv(): void {
  process.env.SESSION_SECRET = 'x'.repeat(40);
  process.env.DATABASE_URL = 'postgresql://u:p@h:5432/d';
  delete process.env.SYSTEM_INFO_TOKEN;
  process.env.NODE_ENV = 'development';
}

function loadError(): string {
  try {
    loadConfig();
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('loadConfig did not throw');
}

describe('texts moved to the catalog keep their pt-PT wording', () => {
  it('maintenance response and phases', () => {
    expect(errorText('MAINTENANCE_TITLE')).toBe('Em manutenção');
    expect(errorText('MAINTENANCE_DETAIL')).toBe(
      'O sistema está em manutenção (restauro de backup). Tente novamente dentro de alguns minutos.',
    );
    expect(errorText('MAINTENANCE_PHASE_DEFAULT')).toBe('Manutenção');
    expect(errorText('MAINTENANCE_PHASE_RECONNECTING')).toBe('A reiniciar as ligações');
  });

  it('maintenance middleware sends the catalog title and detail', () => {
    const service = { current: () => ({ since: '2026-12-21T10:00:00.000Z', phase: 'Restauro' }) } as unknown as MaintenanceService;
    const send = vi.fn();
    const res = {
      status: vi.fn(() => res),
      set: vi.fn(() => res),
      type: vi.fn(() => res),
      send,
    };
    const next = vi.fn();
    new MaintenanceMiddleware(service).use({ originalUrl: '/api/v1/x' } as never, res as never, next);

    expect(next).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Em manutenção',
        detail: 'O sistema está em manutenção (restauro de backup). Tente novamente dentro de alguns minutos.',
        status: 503,
      }),
    );
  });

  it('backup refusal fallback', () => {
    expect(textOrCode('BACKUP_SERVICE_REFUSED')).toBe('O serviço de backup recusou o pedido.');
  });

  it('database reconnect timeout', () => {
    expect(textOrCode('DB_RECONNECT_TIMEOUT')).toBe('As ligações à base de dados não recuperaram a tempo.');
  });

  it('startup configuration errors', () => {
    try {
      baseEnv();
      delete process.env.SESSION_SECRET;
      expect(loadError()).toBe(
        'Variável de ambiente obrigatória em falta: SESSION_SECRET. Copiar .env.example para .env.',
      );

      process.env.SESSION_SECRET = 'x'.repeat(31);
      expect(loadError()).toBe('SESSION_SECRET tem de ter pelo menos 32 caracteres.');

      baseEnv();
      process.env.NODE_ENV = 'production';
      process.env.SESSION_SECRET = 'CHANGE_ME_' + 'x'.repeat(40);
      expect(loadError()).toBe('SESSION_SECRET de exemplo não pode ser usado em produção.');

      baseEnv();
      process.env.SYSTEM_INFO_TOKEN = 'y'.repeat(10);
      expect(loadError()).toBe(
        'SYSTEM_INFO_TOKEN tem de ter pelo menos 32 caracteres (ou ficar por definir para desativar o endpoint).',
      );
    } finally {
      restoreEnv();
    }
  });

  it('validation defaults name the field and keep their wording', () => {
    class Dto {
      @IsString() @IsCivilDate() when!: string;
      @IsString() @IsCivilMonthOrDate() month!: string;
      @IsString() @IsCurrencyCode() currency!: string;
    }
    const dto = Object.assign(new Dto(), { when: '2026-02-30', month: 'x', currency: 'ZZZ' });
    const messages = Object.fromEntries(
      validateSync(dto).map((e) => [e.property, Object.values(e.constraints ?? {})]),
    );
    expect(messages.when).toEqual(['when tem de ser uma data que exista, no formato AAAA-MM-DD, sem hora']);
    expect(messages.month).toEqual(['month tem de ser um mês (AAAA-MM) ou um dia que exista (AAAA-MM-DD)']);
    expect(messages.currency).toEqual(['currency tem de ser um código de moeda ISO 4217 que exista']);
  });
});
