-- CreateEnum
CREATE TYPE "ImportConfirmationState" AS ENUM ('IDLE', 'RUNNING', 'DONE', 'FAILED');

-- AlterTable
ALTER TABLE "import_batches" ADD COLUMN     "confirmationDone" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "confirmationError" TEXT,
ADD COLUMN     "confirmationResult" JSONB,
ADD COLUMN     "confirmationStartedAt" TIMESTAMPTZ(6),
ADD COLUMN     "confirmationState" "ImportConfirmationState" NOT NULL DEFAULT 'IDLE',
ADD COLUMN     "confirmationTotal" INTEGER NOT NULL DEFAULT 0;

