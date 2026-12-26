import { describe, expect, it } from 'vitest';
import { START_PAGE_REGISTRY, START_PAGES, startPagesFor } from './start-pages';

const paths = (role: string | null) => startPagesFor(role).map((p) => p.path);

describe('start page registry', () => {
  it('lists every page that can be chosen as the first screen, once', () => {
    expect(new Set(START_PAGES).size).toBe(START_PAGES.length);
    expect(START_PAGES).toContain('/');
    expect(START_PAGES).toContain('/importar');
  });

  it('offers the home screen and the first screen of each application that has screens (ADR-0060)', () => {
    // '/' is the home screen, where the person picks an application; it is what "no preference" means.
    expect(paths('VIEWER')).toEqual(expect.arrayContaining(['/', '/financeiro', '/acompanhamento-precos']));
  });

  it('offers read-only members only the pages that do not change data', () => {
    const readable = paths('VIEWER');
    expect(readable).toContain('/transacoes');
    expect(readable).not.toContain('/importar');
  });

  it('offers the write pages to owners and members', () => {
    expect(paths('OWNER')).toContain('/importar');
    expect(paths('MEMBER')).toContain('/importar');
  });

  it('fails closed: a missing or unknown role sees only read pages', () => {
    expect(paths(null)).toEqual(paths('VIEWER'));
    expect(paths('ADMIN')).toEqual(paths('VIEWER'));
  });

  it('lists each start page once, so a role never sees the same choice twice (senior review, 02 L3-14)', () => {
    expect(new Set(START_PAGES).size).toBe(START_PAGES.length);
    expect(START_PAGE_REGISTRY.map((p) => p.path)).toEqual(START_PAGES);
  });
});
