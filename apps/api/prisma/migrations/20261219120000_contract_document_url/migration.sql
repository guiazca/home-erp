-- AlterTable: ligação opcional ao documento do contrato, guardada fora do Home ERP (issue #276)
ALTER TABLE "contracts" ADD COLUMN "documentUrl" VARCHAR(2048);
