import type { Prisma } from '@prisma/client';
import { formatIso } from '../../../shared/dates';
import { toMoneyString } from '../../../shared/money';

/**
 * What the API says about one account (financial audit, FIN-023). Bank identifiers are level 3
 * data: only the end of the IBAN leaves the server, and the other identifiers not at all.
 */
export function presentAccount(account: Prisma.FinancialAccountGetPayload<{ include: { institution: true } }>) {
  return {
    id: account.id,
    name: account.name,
    kind: account.kind,
    type: account.type,
    currency: account.currency,
    country: account.country,
    institutionId: account.institutionId,
    institutionName: account.institution?.name ?? null,
    holderPersonId: account.holderPersonId,
    openingBalance: toMoneyString(account.openingBalance.toString()),
    openingBalanceDate: formatIso(account.openingBalanceDate),
    ibanMasked: maskIban(account.iban),
    notes: account.notes,
    status: account.status,
    sortOrder: account.sortOrder,
    /** Version for optimistic concurrency control (stale form detection). */
    updatedAt: account.updatedAt,
  };
}

function maskIban(iban: string | null): string | null {
  if (!iban) return null;
  const compact = iban.replace(/\s/g, '');
  // A value too short to be an IBAN shows nothing: its last four could be all of it.
  return compact.length > 8 ? `••••${compact.slice(-4)}` : '••••';
}
