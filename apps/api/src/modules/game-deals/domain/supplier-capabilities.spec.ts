import { describe, expect, it } from 'vitest';
import { SUPPLIER_CAPABILITIES, validateSupplierCapabilities, type SupplierCapabilities } from './supplier-capabilities';

function capabilities(overrides: Partial<SupplierCapabilities> = {}): SupplierCapabilities {
  return {
    priceMonitoring: false,
    freeOfferDiscovery: true,
    libraryRead: false,
    manualClaim: false,
    autoClaim: false,
    requiresAuth: false,
    requiresSubscription: false,
    ...overrides,
  };
}

describe('validateSupplierCapabilities', () => {
  it('accepts a read-only supplier that needs no account', () => {
    expect(validateSupplierCapabilities(capabilities())).toEqual([]);
  });

  it('rejects automatic claiming without authentication', () => {
    expect(validateSupplierCapabilities(capabilities({ autoClaim: true, libraryRead: true, requiresAuth: false }))).toContain(
      'auto-claim-requires-auth',
    );
  });

  it('rejects automatic claiming without library reads, because ownership must be checked before a claim', () => {
    expect(validateSupplierCapabilities(capabilities({ autoClaim: true, requiresAuth: true, libraryRead: false }))).toContain(
      'auto-claim-requires-library-read',
    );
  });

  it('rejects automatic claiming without free-offer discovery', () => {
    expect(
      validateSupplierCapabilities(capabilities({ autoClaim: true, requiresAuth: true, libraryRead: true, freeOfferDiscovery: false })),
    ).toContain('auto-claim-requires-discovery');
  });

  it('accepts a fully capable supplier with auto-claim', () => {
    expect(
      validateSupplierCapabilities(
        capabilities({ autoClaim: true, manualClaim: true, requiresAuth: true, libraryRead: true, priceMonitoring: true }),
      ),
    ).toEqual([]);
  });
});

describe('SUPPLIER_CAPABILITIES', () => {
  it('declares Epic Games Store as read-only for now, with no claim and no account use', () => {
    const epic = SUPPLIER_CAPABILITIES.epic;
    expect(epic.freeOfferDiscovery).toBe(true);
    expect(epic.autoClaim).toBe(false);
    expect(epic.manualClaim).toBe(false);
    expect(epic.requiresAuth).toBe(false);
    expect(validateSupplierCapabilities(epic)).toEqual([]);
  });

  it('keeps every declared supplier valid', () => {
    for (const [key, value] of Object.entries(SUPPLIER_CAPABILITIES)) {
      expect(validateSupplierCapabilities(value), key).toEqual([]);
    }
  });
});
