import { describe, expect, it } from 'vitest';
import { appKeyOfPath, deactivateProblem, installProblem, statusOf, type AppStatus } from './app-lifecycle';
import type { AppManifest } from './app-manifest';

const MANIFESTS: AppManifest[] = [
  { key: 'finance', dependsOn: [] },
  { key: 'mail', dependsOn: [] },
  { key: 'bills-mail', dependsOn: ['finance', 'mail'] },
];
const statuses = (entries: Record<string, AppStatus>) => new Map(Object.entries(entries));

describe('statusOf', () => {
  it('no row means the application ships with the system but was never installed', () => {
    expect(statusOf(undefined)).toBe('available');
    expect(statusOf(null)).toBe('available');
  });
  it('a row is installed: active or disabled', () => {
    expect(statusOf({ active: true })).toBe('active');
    expect(statusOf({ active: false })).toBe('disabled');
  });
});

describe('installProblem', () => {
  it('an application without dependencies can be installed', () => {
    expect(installProblem('finance', MANIFESTS, statuses({}))).toBeNull();
  });
  it('an unknown key is refused', () => {
    expect(installProblem('games', MANIFESTS, statuses({}))).toBe('APP_UNKNOWN');
  });
  it('every dependency must be active first', () => {
    expect(installProblem('bills-mail', MANIFESTS, statuses({ finance: 'active' }))).toBe('APP_DEPENDENCY_NOT_ACTIVE');
    expect(installProblem('bills-mail', MANIFESTS, statuses({ finance: 'active', mail: 'disabled' }))).toBe('APP_DEPENDENCY_NOT_ACTIVE');
    expect(installProblem('bills-mail', MANIFESTS, statuses({ finance: 'active', mail: 'active' }))).toBeNull();
  });
});

describe('deactivateProblem', () => {
  it('an active application nothing depends on can be deactivated', () => {
    expect(deactivateProblem('mail', MANIFESTS, statuses({ mail: 'active' }))).toBeNull();
  });
  it('an unknown key is refused', () => {
    expect(deactivateProblem('games', MANIFESTS, statuses({}))).toBe('APP_UNKNOWN');
  });
  it('an application that was never installed cannot be deactivated', () => {
    expect(deactivateProblem('mail', MANIFESTS, statuses({}))).toBe('APP_NOT_INSTALLED');
  });
  it('an application an active one depends on stays', () => {
    const all = statuses({ finance: 'active', mail: 'active', 'bills-mail': 'active' });
    expect(deactivateProblem('finance', MANIFESTS, all)).toBe('APP_REQUIRED_BY_ACTIVE');
  });
  it('a dependant that is disabled does not hold its dependency', () => {
    const some = statuses({ finance: 'active', mail: 'active', 'bills-mail': 'disabled' });
    expect(deactivateProblem('finance', MANIFESTS, some)).toBeNull();
  });
});

describe('appKeyOfPath', () => {
  const keys = ['finance', 'price-tracking'];
  it.each([
    ['/api/v1/finance/bills', 'finance'],
    ['/api/v1/finance', 'finance'],
    ['/api/v1/finance/', 'finance'],
    ['/api/v1/price-tracking/items/1', 'price-tracking'],
  ])('%s belongs to %s', (path, key) => {
    expect(appKeyOfPath(path, keys)).toBe(key);
  });
  it.each([
    '/api/v1/profile',
    '/api/v1/apps/finance/install',
    '/api/v1/financeiro/x',
    '/health/live',
    '/finance/bills',
    '/api/v2/finance/x',
    '',
  ])('%j belongs to no application', (path) => {
    expect(appKeyOfPath(path, keys)).toBeNull();
  });
  it('the comparison ignores case, so a differently cased path cannot slip past', () => {
    expect(appKeyOfPath('/API/V1/Finance/bills', keys)).toBe('finance');
  });
});
