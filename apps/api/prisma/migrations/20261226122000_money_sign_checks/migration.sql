-- Financial audit FIN-025: the sign of the money columns that only the application checked.
-- NOT VALID: new and changed rows are checked, existing ones are not, so no upgrade fails on them.
-- A NULL passes. Left without a check, because a negative value is legitimate:
-- card_statements."totalAmount" (refunds larger than purchases), bills."totalAmount" and
-- bill_lines."amount" (credit notes and discounts).

ALTER TABLE "finance"."transactions" ADD CONSTRAINT "transactions_originalAmount_positive"
  CHECK ("originalAmount" > 0) NOT VALID;
ALTER TABLE "finance"."cards" ADD CONSTRAINT "cards_creditLimit_not_negative"
  CHECK ("creditLimit" >= 0) NOT VALID;
ALTER TABLE "finance"."card_statements" ADD CONSTRAINT "card_statements_paidAmount_not_negative"
  CHECK ("paidAmount" >= 0) NOT VALID;
ALTER TABLE "finance"."card_statements" ADD CONSTRAINT "card_statements_creditBroughtForward_not_negative"
  CHECK ("creditBroughtForward" >= 0) NOT VALID;
ALTER TABLE "finance"."card_statements" ADD CONSTRAINT "card_statements_creditApplied_not_negative"
  CHECK ("creditApplied" >= 0) NOT VALID;
ALTER TABLE "finance"."installment_plans" ADD CONSTRAINT "installment_plans_principalAmount_positive"
  CHECK ("principalAmount" > 0) NOT VALID;
ALTER TABLE "finance"."installment_plans" ADD CONSTRAINT "installment_plans_financedAmount_positive"
  CHECK ("financedAmount" > 0) NOT VALID;
ALTER TABLE "finance"."installments" ADD CONSTRAINT "installments_amount_positive"
  CHECK ("amount" > 0) NOT VALID;
ALTER TABLE "finance"."recurring_rules" ADD CONSTRAINT "recurring_rules_expectedAmount_not_negative"
  CHECK ("expectedAmount" >= 0) NOT VALID;
ALTER TABLE "finance"."expected_charges" ADD CONSTRAINT "expected_charges_expectedAmount_not_negative"
  CHECK ("expectedAmount" >= 0) NOT VALID;
ALTER TABLE "finance"."contracts" ADD CONSTRAINT "contracts_contractedAmount_not_negative"
  CHECK ("contractedAmount" >= 0) NOT VALID;
ALTER TABLE "finance"."budget_lines" ADD CONSTRAINT "budget_lines_plannedAmount_positive"
  CHECK ("plannedAmount" > 0) NOT VALID;
