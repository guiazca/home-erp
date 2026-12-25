/**
 * Who an audit event is attributed to. A person when a user acted; the system when nothing
 * did (scheduled jobs, reconciliation). Never a fixed value: a system event labelled as a
 * person's would misstate who changed a financial record (FIN-16).
 */
export function actorTypeOf(actorId: string | null | undefined): 'HUMAN' | 'SYSTEM' {
  return actorId ? 'HUMAN' : 'SYSTEM';
}
