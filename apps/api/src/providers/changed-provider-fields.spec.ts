import { describe, expect, it } from 'vitest';
import { changedProviderFields } from './providers.service';

const existing = {
  name: 'Operadora sintética',
  serviceType: 'Internet',
  country: 'PT',
  notes: null,
  isActive: true,
};

describe('changedProviderFields', () => {
  it('records only the field whose value changed when renaming', () => {
    expect(
      changedProviderFields(existing, {
        name: 'Operadora renomeada',
        serviceType: 'Internet',
        country: 'PT',
        notes: null,
        isActive: undefined,
      }),
    ).toEqual(['name']);
  });

  it('records nothing when every sent value equals the stored one', () => {
    expect(changedProviderFields(existing, { name: 'Operadora sintética', serviceType: 'Internet', notes: null })).toEqual([]);
  });

  it('ignores fields the request did not send', () => {
    expect(changedProviderFields(existing, { country: 'BR', name: undefined })).toEqual(['country']);
  });

  it('records the archive toggle only when it changes the flag', () => {
    expect(changedProviderFields(existing, { isActive: false })).toEqual(['isActive']);
    expect(changedProviderFields(existing, { isActive: true })).toEqual([]);
  });

  it('treats a cleared optional field as a change', () => {
    expect(changedProviderFields(existing, { serviceType: null })).toEqual(['serviceType']);
  });
});
