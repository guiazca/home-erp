/**
 * Pure safety rules for the demo seed (FIN-41). Kept free of Prisma and I/O so the
 * unit tests in test/seed-safety.spec.ts can cover them.
 */

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/**
 * True only when the database URL points at this machine. The seed deletes data, so an
 * unknown or unparseable target is refused. A `host` query parameter overrides the URL
 * host in libpq-style connection strings, so it must be local too when present.
 */
export function isLocalDatabaseUrl(url: string | undefined): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  // WHATWG URL keeps the brackets of an IPv6 literal; the allow-list holds the bare address.
  const hostname = parsed.hostname.replace(/^\[(.*)\]$/, '$1');
  if (!LOCAL_HOSTS.has(hostname)) return false;
  const hostParam = parsed.searchParams.get('host');
  if (hostParam !== null && !LOCAL_HOSTS.has(hostParam)) return false;
  return true;
}

export interface DemoMembership {
  householdId: string;
  householdName: string;
  /** Members of that household, the demo user included. */
  memberCount: number;
}

/**
 * The seed recreates only the household it created: a household with the demo name whose
 * sole member is the demo user. A household with other members, or with another name, is
 * never deleted, even when the demo user belongs to it.
 */
export function selectDemoHouseholdIdsToRemove(memberships: DemoMembership[], demoHouseholdName: string): string[] {
  return memberships.filter((m) => m.householdName === demoHouseholdName && m.memberCount === 1).map((m) => m.householdId);
}
