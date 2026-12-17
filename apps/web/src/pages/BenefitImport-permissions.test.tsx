// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen } from '@testing-library/react';
import { BenefitImport } from './BenefitImport';
import { ME, mockApi, renderWithClient } from '../test-utils';
import type { BenefitCard } from '../lib/benefits';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const card = { id: 'c1', name: 'Refeição A', currency: 'EUR', status: 'ACTIVE' } as BenefitCard;

describe('BenefitImport for a read-only member (issue #152)', () => {
  it('offers no file upload, preview or confirm control', () => {
    mockApi({ 'GET /categories/flat': { body: [] } });
    const readOnly = { ...ME, readOnly: true };
    const { container } = renderWithClient(
      <BenefitImport me={readOnly} card={card} movements={[]} onClose={() => undefined} />,
      readOnly,
    );

    expect(container.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Pré-visualizar' })).toBeNull();
    expect(container.textContent).toBe('');
  });
});
