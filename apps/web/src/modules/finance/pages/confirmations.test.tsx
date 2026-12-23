// @vitest-environment jsdom
/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RulesPage } from './RulesPage';
import { ME, mockApi, renderWithClient } from '../../../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true });

// Matches native dialogs called bare (`confirm(...)`) or via window/globalThis/self, not `dialog.confirm(...)`.
const NATIVE_DIALOG = /(?<![\w$.])(?:(?:window|globalThis|self)\.)?(?:confirm|alert|prompt)\s*\(/;

describe('confirmations', () => {
  it('the guard detects bare and qualified native dialog calls', () => {
    for (const code of [
      'confirm("x")',
      'if (confirm ("x")) {}',
      'window.confirm("x")',
      'globalThis.alert("x")',
      'self.prompt("x")',
      'const ok = !confirm("x");',
    ]) {
      expect(NATIVE_DIALOG.test(code), code).toBe(true);
    }
    for (const code of ['dialog.confirm("x")', 'onConfirm("x")', 'const confirmed = true', 'await askConfirm("x")']) {
      expect(NATIVE_DIALOG.test(code), code).toBe(false);
    }
  });

  it('no screen opens a native browser dialog', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    const offenders = Object.entries(sources)
      .filter(([, code]) => NATIVE_DIALOG.test(code))
      .map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  const rule = {
    id: 'r1',
    name: 'Luz',
    matchType: 'CONTAINS',
    pattern: 'luz',
    priority: 100,
    isActive: true,
    version: 1,
    category: { id: 'c', path: 'Casa / Luz' },
  };
  const open = () => {
    const calls = mockApi({
      'GET /finance/categorization/rules': { body: [rule] },
      'GET /finance/categories/flat': { body: [] },
      'DELETE /finance/categorization/rules/r1': { body: {} },
    });
    renderWithClient(<RulesPage me={ME} />);
    return calls;
  };

  it('deleting a rule asks in the application’s dialog, and cancelling sends nothing', async () => {
    const calls = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar a regra «luz»' }));
    const dialog = screen.getByRole('dialog', { name: 'Apagar a regra «luz»?' });
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Voltar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
  });

  it('confirming deletes it', async () => {
    const calls = open();
    fireEvent.click(await screen.findByRole('button', { name: 'Apagar a regra «luz»' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Apagar regra' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE')).toBe(true));
  });
});
