-- CreateEnum
CREATE TYPE "ImportLineRefusal" AS ENUM ('REFUSED', 'SKIPPED');

-- AlterTable: motivo guardado por linha na última confirmação (TRC-008); sem valor para linhas antigas
ALTER TABLE "imported_records" ADD COLUMN "refusal" "ImportLineRefusal",
ADD COLUMN "refusalReason" TEXT;
