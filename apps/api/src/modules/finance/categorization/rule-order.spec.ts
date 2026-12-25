import { describe, expect, it } from 'vitest';
import { RULE_ORDER } from './rule-order';

describe('categorization rule order (senior review, 01b FIN-45)', () => {
  it('breaks a tie in priority by creation and then by id, so equal priorities always apply in the same order', () => {
    expect(RULE_ORDER).toEqual([{ priority: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]);
  });
});
