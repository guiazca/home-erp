/**
 * Which memberships `restore-access` may reinstate. Only those revoked by the restore itself
 * (no `revokedById`). A membership an administrator revoked on purpose records who did it, and
 * stays revoked: reinstating it would undo that decision (senior review L3-07).
 */
export interface RevocableMembership {
  id: string;
  revokedAt: Date | null;
  revokedById: string | null;
}

export function restorableMembershipIds(memberships: RevocableMembership[]): string[] {
  return memberships.filter((m) => m.revokedAt !== null && m.revokedById === null).map((m) => m.id);
}
