/** Outcome of one automatic or manual claim attempt for one offer and one external account. */
export type ClaimStatus = 'CLAIMED' | 'ALREADY_OWNED' | 'FAILED' | 'NEEDS_INTERVENTION';

/**
 * Private history row. `accountRef` identifies the external account (never its credentials);
 * `errorCode` is a short machine code, never a raw supplier message or stack trace.
 */
export interface ClaimAttempt {
  householdId: string;
  accountRef: string;
  supplier: string;
  offerKey: string;
  status: ClaimStatus;
  attemptNumber: number;
  errorCode: string | null;
  occurredAt: Date;
}
