-- Financial audit FIN-005, ADR-0057: the database itself keeps the ledger balanced and keeps a
-- booked line as it was written. Existing rows are not checked, so no upgrade can fail on them.

-- The lines of a movement add up to zero in each currency. Deferred to the commit, because the
-- lines of one movement are written one after another.
CREATE FUNCTION "finance"."assert_postings_balanced"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  line record;
  total numeric;
BEGIN
  IF TG_OP = 'DELETE' THEN line := OLD; ELSE line := NEW; END IF;
  SELECT SUM("amount") INTO total FROM "finance"."postings"
    WHERE "transactionId" = line."transactionId" AND "currency" = line."currency";
  -- NULL: the movement has no lines left in this currency (it was deleted as a whole).
  IF total <> 0 THEN
    RAISE EXCEPTION 'transaction % does not balance in %: %', line."transactionId", line."currency", total
      USING ERRCODE = 'check_violation', CONSTRAINT = 'postings_balanced';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "postings_balanced"
  AFTER INSERT OR DELETE ON "finance"."postings"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "finance"."assert_postings_balanced"();

-- A line keeps its movement, account, amount and currency. A correction is a new movement;
-- changing the category, the memo or the conversion stays possible.
CREATE FUNCTION "finance"."refuse_posting_rewrite"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."transactionId" IS DISTINCT FROM OLD."transactionId"
    OR NEW."accountId" IS DISTINCT FROM OLD."accountId"
    OR NEW."amount" IS DISTINCT FROM OLD."amount"
    OR NEW."currency" IS DISTINCT FROM OLD."currency"
  THEN
    RAISE EXCEPTION 'posting % is booked: its movement, account, amount and currency do not change', OLD."id"
      USING ERRCODE = 'check_violation', CONSTRAINT = 'postings_immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "postings_immutable"
  BEFORE UPDATE ON "finance"."postings"
  FOR EACH ROW EXECUTE FUNCTION "finance"."refuse_posting_rewrite"();
