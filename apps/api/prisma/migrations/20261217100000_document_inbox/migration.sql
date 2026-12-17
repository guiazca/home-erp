-- Pilha de documentos por rever (#231) e credencial de leitura com submissão de QR (ADR-0035).
-- Aditiva: nenhuma tabela ou coluna existente é alterada além do acrescento abaixo.
ALTER TABLE "sessions" ADD COLUMN "apiSubmitInbox" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "document_inbox_items" (
    "id" UUID NOT NULL,
    "householdId" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "source" VARCHAR(16) NOT NULL DEFAULT 'QR_FISCAL',
    "contentHash" CHAR(64) NOT NULL,
    "issuerNif" CHAR(9) NOT NULL,
    "customerNif" CHAR(9) NOT NULL,
    "documentType" VARCHAR(4) NOT NULL,
    "documentStatus" CHAR(1) NOT NULL,
    "documentDate" DATE NOT NULL,
    "documentNumber" VARCHAR(60) NOT NULL,
    "atcud" VARCHAR(100) NOT NULL,
    "totalTaxes" DECIMAL(20,6) NOT NULL,
    "grossTotal" DECIMAL(20,6) NOT NULL,
    "hashFour" CHAR(4) NOT NULL,
    "certificateNumber" VARCHAR(20) NOT NULL,
    "warnings" TEXT[] NOT NULL,
    "createdByUserId" UUID NOT NULL,
    "createdByActor" "ActorType" NOT NULL DEFAULT 'HUMAN',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_inbox_items_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "document_inbox_items_householdId_contentHash_key" ON "document_inbox_items"("householdId", "contentHash");
CREATE INDEX "document_inbox_items_householdId_status_createdAt_idx" ON "document_inbox_items"("householdId", "status", "createdAt");

ALTER TABLE "document_inbox_items" ADD CONSTRAINT "document_inbox_items_householdId_fkey"
    FOREIGN KEY ("householdId") REFERENCES "households"("id") ON DELETE CASCADE ON UPDATE CASCADE;
