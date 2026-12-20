-- Motivo escolhido pelo utilizador para um alerta de divergência (issue #286).
-- Só acrescenta colunas: nenhum valor contabilizado é alterado.
CREATE TYPE "ReviewAnswer" AS ENUM ('CONTRACT_CHANGE', 'HIGHER_CONSUMPTION', 'UNDUE_CHARGE', 'PERIOD_SETTLEMENT', 'EXCEPTIONAL_EXPENSE', 'DONT_KNOW', 'OTHER');

ALTER TABLE "review_items" ADD COLUMN "answer" "ReviewAnswer";
ALTER TABLE "review_items" ADD COLUMN "answeredAt" TIMESTAMPTZ(6);
