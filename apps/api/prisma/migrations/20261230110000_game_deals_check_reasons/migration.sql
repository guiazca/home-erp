-- A store with no free game is not a failed read, and a read that breaks on our side is recorded too.
ALTER TABLE "game_deals"."supplier_checks" DROP CONSTRAINT "supplier_checks_lastFailure_check";

ALTER TABLE "game_deals"."supplier_checks"
  ADD CONSTRAINT "supplier_checks_lastFailure_check"
  CHECK ("lastFailure" IN ('network', 'invalid-payload', 'no-offers', 'internal'));
