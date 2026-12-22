// Characterization (QA 1.2, D5): fixes how the decimal reader treats a dot today.
// Not a decision. In pt-PT the dot groups thousands, yet «250.75» is accepted as decimals
// and «1.250» as one thousand two hundred and fifty. The owner has to choose the rule
// (see the PR description); until then these tests pin what the screens do now.
import { describe, expect, it } from 'vitest';
import { amountRule, readDecimal } from './amount';

const eur = amountRule('EUR');

describe('reading a decimal with a dot (current behaviour, D5)', () => {
  it('reads «250.75» as 250,75 when the dot is not followed by three digits', () => {
    expect(readDecimal('250.75', eur)).toEqual({ ok: true, value: '250.75', grouped: false });
  });

  it('reads «1.250» as one thousand two hundred and fifty (dot as thousands separator)', () => {
    expect(readDecimal('1.250', eur)).toEqual({ ok: true, value: '1250', grouped: true });
  });

  it('reads «1.234,56» as grouped thousands with decimals', () => {
    expect(readDecimal('1.234,56', eur)).toEqual({ ok: true, value: '1234.56', grouped: true });
  });

  it('asks instead of guessing when a three-decimal currency gets «1.234»', () => {
    const bhd = readDecimal('1.234', amountRule('BHD'));
    expect(bhd.ok).toBe(false);
  });
});
