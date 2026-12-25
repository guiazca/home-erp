import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { UnlinkPaymentDto } from './contracts.controller';

/** Unlinking a bill payment needs a reason, as refunds do (FIN-27). */
describe('UnlinkPaymentDto', () => {
  it('refuses a missing or empty reason', async () => {
    expect(await validate(plainToInstance(UnlinkPaymentDto, {}))).not.toHaveLength(0);
    expect(await validate(plainToInstance(UnlinkPaymentDto, { reason: '' }))).not.toHaveLength(0);
  });

  it('refuses a reason longer than 500 characters', async () => {
    expect(await validate(plainToInstance(UnlinkPaymentDto, { reason: 'x'.repeat(501) }))).not.toHaveLength(0);
  });

  it('refuses a reason with only whitespace', async () => {
    expect(await validate(plainToInstance(UnlinkPaymentDto, { reason: '   ' }))).not.toHaveLength(0);
  });

  it('accepts a reason of 1 to 500 characters', async () => {
    expect(await validate(plainToInstance(UnlinkPaymentDto, { reason: 'x' }))).toHaveLength(0);
    expect(await validate(plainToInstance(UnlinkPaymentDto, { reason: 'Pagamento lançado por engano' }))).toHaveLength(0);
    expect(await validate(plainToInstance(UnlinkPaymentDto, { reason: 'x'.repeat(500) }))).toHaveLength(0);
  });
});
