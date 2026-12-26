/**
 * One pass over the eligible offers: asks the supplier port to claim each one, once,
 * and turns each answer into a result row with the retry decision.
 *
 * No timers and no sleeping: the caller schedules retries from `retry`.
 * The port is the only thing that touches a store or an account. This file never
 * sees credentials, cookies or raw supplier messages.
 */

import { decideClaimRetry, type ClaimFailure, type ClaimRetryDecision } from './claim-retry';
import type { ClaimPlanItem } from './claim-plan';

export type ClaimOutcome =
  | { status: 'CLAIMED' }
  | { status: 'ALREADY_OWNED' }
  | { status: 'FAILED'; failure: ClaimFailure };

export interface ClaimPort {
  claim(input: { offerKey: string; accountRef: string }): Promise<ClaimOutcome>;
}

export interface ClaimCycleOptions {
  port: ClaimPort;
  accountRef: string;
  /** 1-based number of this pass for the offer. Defaults to 1. */
  attempt?: number;
}

export type ClaimCycleStatus = 'CLAIMED' | 'ALREADY_OWNED' | 'FAILED' | 'NEEDS_INTERVENTION';

export interface ClaimCycleResult {
  offerKey: string;
  status: ClaimCycleStatus;
  attemptNumber: number;
  errorCode: string | null;
  retry: ClaimRetryDecision | null;
}

/** Runs the port for each eligible item, in order. A blocked item is skipped and never reaches the port. */
export async function runClaimCycle(items: readonly ClaimPlanItem[], options: ClaimCycleOptions): Promise<ClaimCycleResult[]> {
  const attempt = options.attempt ?? 1;
  const results: ClaimCycleResult[] = [];

  for (const item of items) {
    if (item.eligibility.status !== 'eligible') continue;

    const offerKey = item.offer.key;
    const outcome = await callPort(options.port, { offerKey, accountRef: options.accountRef });

    if (outcome.status === 'CLAIMED' || outcome.status === 'ALREADY_OWNED') {
      results.push({ offerKey, status: outcome.status, attemptNumber: attempt, errorCode: null, retry: null });
      continue;
    }

    const retry = decideClaimRetry({ failure: outcome.failure, attempt });
    const status: ClaimCycleStatus = retry.action === 'needs-user-intervention' ? 'NEEDS_INTERVENTION' : 'FAILED';
    results.push({ offerKey, status, attemptNumber: attempt, errorCode: outcome.failure, retry });
  }

  return results;
}

/** A port that throws is treated as an unknown failure. The message is dropped so it never reaches the history. */
async function callPort(port: ClaimPort, input: { offerKey: string; accountRef: string }): Promise<ClaimOutcome> {
  try {
    return await port.claim(input);
  } catch {
    return { status: 'FAILED', failure: 'unknown' };
  }
}
