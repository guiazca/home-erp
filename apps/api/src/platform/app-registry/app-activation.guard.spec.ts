import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AppActivationGuard } from './app-activation.guard';
import type { AppRegistryService } from './app-registry.service';

function make(active: string[]) {
  const registry = {
    keys: () => ['finance', 'mail'],
    isActive: vi.fn((key: string) => Promise.resolve(active.includes(key))),
  };
  const guard = new AppActivationGuard(registry as unknown as AppRegistryService);
  const at = (path: string) => ({ switchToHttp: () => ({ getRequest: () => ({ path }) }) }) as unknown as ExecutionContext;
  return { guard, registry, at };
}

describe('AppActivationGuard', () => {
  it('lets a route of an active application through', async () => {
    const { guard, at } = make(['finance']);
    await expect(guard.canActivate(at('/api/v1/finance/bills'))).resolves.toBe(true);
  });

  it('refuses a route of an application that is not active, with its own error code', async () => {
    const { guard, at } = make(['finance']);
    await expect(guard.canActivate(at('/api/v1/mail/accounts'))).rejects.toBeInstanceOf(ForbiddenException);
    await expect(guard.canActivate(at('/api/v1/mail/accounts'))).rejects.toMatchObject({ response: { messageCode: 'APP_NOT_ACTIVE' } });
  });

  it('does not ask about platform routes, which never depend on an application', async () => {
    const { guard, registry, at } = make([]);
    await expect(guard.canActivate(at('/api/v1/profile'))).resolves.toBe(true);
    await expect(guard.canActivate(at('/api/v1/apps/finance/install'))).resolves.toBe(true);
    await expect(guard.canActivate(at('/health/live'))).resolves.toBe(true);
    expect(registry.isActive).not.toHaveBeenCalled();
  });

  it('refuses a path that differs only in case, as the router would still match it', async () => {
    const { guard, at } = make([]);
    await expect(guard.canActivate(at('/API/V1/Finance/bills'))).rejects.toMatchObject({ response: { messageCode: 'APP_NOT_ACTIVE' } });
  });
});
