/**
 * Household permissions (ADR-0020, amended by ADR-0035). Two levels: full access
 * and read only. OWNER is the single holder of the household; MEMBER has full
 * access. Fails closed: a role that is not listed here can only read.
 */
const WRITE_ROLES: ReadonlySet<string> = new Set(['OWNER', 'MEMBER']);

export const canWrite = (role: string): boolean => WRITE_ROLES.has(role);

/** Roles the household OWNER may give someone else (ADR-0035). */
export const ASSIGNABLE_ROLES = ['MEMBER', 'VIEWER'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];
