-- Credit balance carried between card statements (decision C2-A). Additive.
ALTER TABLE "card_statements"
  ADD COLUMN "creditBroughtForward" DECIMAL(20,6) NOT NULL DEFAULT 0,
  ADD COLUMN "creditApplied" DECIMAL(20,6) NOT NULL DEFAULT 0;

-- Existing statements: a payment above the total (a charge cancelled after it
-- was paid) already is a credit balance. Same walk as carryCredit() in the API.
-- Movements that never had a statement are left alone (decision C3-B).
DO $$
DECLARE
  s RECORD;
  current_card UUID := NULL;
  carry DECIMAL(20,6) := 0;
  due DECIMAL(20,6);
  applied DECIMAL(20,6);
BEGIN
  FOR s IN
    SELECT id, "cardId", "totalAmount", "paidAmount", status
    FROM card_statements ORDER BY "cardId", "closingDate"
  LOOP
    IF current_card IS DISTINCT FROM s."cardId" THEN
      current_card := s."cardId";
      carry := 0;
    END IF;
    due := GREATEST(s."totalAmount" - s."paidAmount", 0);
    applied := LEAST(carry, due);
    IF carry <> 0 OR applied <> 0 THEN
      UPDATE card_statements SET
        "creditBroughtForward" = carry,
        "creditApplied" = applied,
        status = CASE
          WHEN due - applied = 0 AND (s."totalAmount" > 0 OR s."paidAmount" > 0) THEN 'PAID'::"StatementStatus"
          WHEN s."paidAmount" + applied > 0 THEN 'PARTIALLY_PAID'::"StatementStatus"
          ELSE s.status
        END
      WHERE id = s.id;
    END IF;
    carry := carry - applied + GREATEST(s."paidAmount" - s."totalAmount", 0);
  END LOOP;
END $$;
