import { describe, expect, it } from 'vitest';
import { civilDate } from '../../../shared/dates';
import { investmentAlertDrafts } from './investment-alert-drafts';

const TODAY = civilDate(2027, 1, 10);
const day = (n: number) => new Date(TODAY.getTime() + n * 86_400_000);

describe('investmentAlertDrafts', () => {
  it('reports a maturity 30 days ahead in the 30-day step, and 7 days or fewer in the 7-day step', () => {
    const drafts = investmentAlertDrafts(
      [
        { id: 'a', name: 'CDB', maturityDate: day(30) },
        { id: 'b', name: 'Tesouro', maturityDate: day(7) },
        { id: 'c', name: 'LCI', maturityDate: day(0) },
      ],
      TODAY,
    );
    expect(drafts.map((d) => d.key)).toEqual(['investment:a:2027-02-09:30', 'investment:b:2027-01-17:7', 'investment:c:2027-01-10:7']);
    expect(drafts[0]).toMatchObject({ kind: 'INVESTMENT_MATURITY', params: { name: 'CDB', date: '2027-02-09' }, link: '/investimentos' });
  });

  it('ignores matured assets and maturities beyond 30 days', () => {
    expect(
      investmentAlertDrafts(
        [
          { id: 'x', name: 'Passado', maturityDate: day(-1) },
          { id: 'y', name: 'Longe', maturityDate: day(31) },
        ],
        TODAY,
      ),
    ).toEqual([]);
  });
});
