/**
 * Household permissions (ADR-0020). Two levels: full access and read only.
 * Fails closed: a role that is not listed here can only read.
 */
const WRITE_ROLES: ReadonlySet<string> = new Set(['OWNER', 'ADMIN', 'MEMBER']);

export const canWrite = (role: string): boolean => WRITE_ROLES.has(role);

/** What the instance administrator can give someone else. */
export const ASSIGNABLE_ROLES = ['MEMBER', 'VIEWER'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];
