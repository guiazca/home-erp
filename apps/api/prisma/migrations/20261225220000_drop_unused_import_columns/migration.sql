-- Drop import columns that no code path has ever written (IMP-R13).
-- They always hold their defaults (false / NULL / NULL), so no data is lost.
ALTER TABLE "finance"."imported_records" DROP COLUMN "isDuplicate",
DROP COLUMN "duplicateOfId";

ALTER TABLE "finance"."import_batches" DROP COLUMN "errorMessage";
