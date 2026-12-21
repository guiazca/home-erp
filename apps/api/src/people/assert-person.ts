import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

/**
 * A holder or responsible person must belong to the same household (invariant
 * I1). A new link to an archived person is refused; keeping an existing one is
 * not, so old records can still be edited.
 */
export async function assertPerson(
  client: Pick<Prisma.TransactionClient, 'person'>,
  householdId: string,
  personId: string,
  currentPersonId?: string | null,
): Promise<void> {
  const person = await client.person.findFirst({
    where: { id: personId, householdId },
    select: { isActive: true },
  });
  if (!person) throw new NotFoundException({ messageCode: 'PERSON_NOT_FOUND' });
  if (!person.isActive && personId !== currentPersonId) {
    throw new BadRequestException({ messageCode: 'PERSON_ARCHIVED' });
  }
}
