-- Leituras reais ou estimadas de uma fatura (issue #285). Nulo = desconhecido.
CREATE TYPE "ReadingKind" AS ENUM ('ACTUAL', 'ESTIMATED');

ALTER TABLE "bills" ADD COLUMN "readingKind" "ReadingKind";
