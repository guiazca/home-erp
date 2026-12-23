import { describe, expect, it } from 'vitest';
import { textOrCodeIn, DEFAULT_LOCALE } from '../../shared/error-catalog';
import { loadBuildInfo } from '../system/build-info';

/**
 * ADR-0036: the build-version error moved from system/build-info.ts to packages/i18n.
 * The expectation is the original sentence, written by hand, so the wording and the
 * spacing cannot drift without this test failing.
 */
describe('build version text moved to the catalog keeps its pt-PT wording', () => {
  it('version outside the releases contract, with the value inserted as written', () => {
    const version = 'latest';
    expect(textOrCodeIn(DEFAULT_LOCALE, 'BUILD_VERSION_OUT_OF_CONTRACT', { version })).toBe(
      `Versão fora do contrato de releases: ${version}`,
    );
  });

  it('a user-typed value is inserted as written, never expanded as a placeholder', () => {
    expect(textOrCodeIn(DEFAULT_LOCALE, 'BUILD_VERSION_OUT_OF_CONTRACT', { version: '{{version}}' })).toBe(
      'Versão fora do contrato de releases: {{version}}',
    );
  });
});

describe('the module throws the same sentence as before the move', () => {
  it('a version outside the releases contract', () => {
    expect(() => loadBuildInfo({ HOME_ERP_BUILD_VERSION: 'latest' }, () => '0.3.0')).toThrow(
      new Error('Versão fora do contrato de releases: latest'),
    );
  });
});
