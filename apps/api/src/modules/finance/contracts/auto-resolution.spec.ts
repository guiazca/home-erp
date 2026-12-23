import { describe, expect, it, vi } from 'vitest';

// The catalog gives a different text for every key. Reopening must not depend on it:
// the stored values are codes or stored sentences, never catalog lookups.
vi.mock('../../../shared/error-catalog', () => ({ textOrCode: () => 'TEXTO DO CATÁLOGO ALTERADO' }));

import { AUTO_RESOLUTION, isAutoResolution } from './debit-alerts';

/** The sentence already stored in the database by closings made before the code existed. */
const HISTORICAL = 'Fechado automaticamente: a divergência deixou de se aplicar.';

describe('automatic closing marker', () => {
  it('reopens an alert closed by the system, with the code or with the stored historical sentence', () => {
    expect(isAutoResolution(AUTO_RESOLUTION)).toBe(true);
    expect(isAutoResolution(HISTORICAL)).toBe(true);
  });

  it('never reopens an alert closed by a person, or one that is not closed', () => {
    expect(isAutoResolution('Confirmado pelo utilizador')).toBe(false);
    expect(isAutoResolution('')).toBe(false);
    expect(isAutoResolution(null)).toBe(false);
  });

  it('writes the stable code for new closings', () => {
    expect(AUTO_RESOLUTION).toBe('CONTRACT_AUTO_RESOLUTION');
  });
});
