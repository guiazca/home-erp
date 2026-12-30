/**
 * Declares what each store supplier can do, so the rest of the module can check
 * a capability before it asks an adapter to act. Each supplier is independent:
 * a limitation of one supplier never changes the declaration of another.
 *
 * Pure data and pure functions only: no I/O, no network, no credentials.
 */

export interface SupplierCapabilities {
  priceMonitoring: boolean;
  freeOfferDiscovery: boolean;
  libraryRead: boolean;
  manualClaim: boolean;
  autoClaim: boolean;
  requiresAuth: boolean;
  requiresSubscription: boolean;
}

export type CapabilityProblem = 'auto-claim-requires-auth' | 'auto-claim-requires-library-read' | 'auto-claim-requires-discovery';

/**
 * Automatic claiming is only safe when the supplier can find free offers, can read the
 * library to confirm ownership before a claim, and can use an authenticated session.
 * Returns the list of broken rules; an empty list means the declaration is valid.
 */
export function validateSupplierCapabilities(capabilities: SupplierCapabilities): CapabilityProblem[] {
  const problems: CapabilityProblem[] = [];

  if (capabilities.autoClaim) {
    if (!capabilities.requiresAuth) {
      problems.push('auto-claim-requires-auth');
    }
    if (!capabilities.libraryRead) {
      problems.push('auto-claim-requires-library-read');
    }
    if (!capabilities.freeOfferDiscovery) {
      problems.push('auto-claim-requires-discovery');
    }
  }

  return problems;
}

/**
 * Declarations per supplier. Epic and Steam are listed, and both are read-only:
 * no login, no claim, no account use. Other suppliers are added with their adapters.
 */
export const SUPPLIER_CAPABILITIES = {
  epic: {
    priceMonitoring: false,
    freeOfferDiscovery: true,
    libraryRead: false,
    manualClaim: false,
    autoClaim: false,
    requiresAuth: false,
    requiresSubscription: false,
  },
  steam: {
    priceMonitoring: false,
    freeOfferDiscovery: true,
    libraryRead: false,
    manualClaim: false,
    autoClaim: false,
    requiresAuth: false,
    requiresSubscription: false,
  },
} as const satisfies Record<string, SupplierCapabilities>;

export type SupplierKey = keyof typeof SUPPLIER_CAPABILITIES;
