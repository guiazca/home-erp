// @vitest-environment jsdom
/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { RulesPage } from './RulesPage';
import { ME, mockApi, renderWithClient } from '../test-utils';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sources = import.meta.glob<string>(['../**/*.{ts,tsx}', '!../**/*.test.{ts,tsx}'], { query: '?raw', import: 'default', eager: true });

describe('confirmations', () => {
  it('no screen opens a native browser dialog', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(20);
    const offenders = Object.entries(sources).filter(([, code]) => /\bwindow\.(confirm|alert|prompt)\(/.test(code)).map(([file]) => file);
    expect(offenders).toEqual([]);
  });

  const rule = { id: 'r1', name: 'Luz', matchType: 'CONTAINS', pattern: 'luz', priority: 100, isActive: true, version: 1, category: { id: 'c', path: 'Casa / Luz' } };
  const open = () => {
    const calls = mockApi({
      'GET /categorization/rules': { body: [rule] },
      'GET /categories/flat': { body: [] },
      'DELETE /categorization/rules/r1': { body: {} },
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
