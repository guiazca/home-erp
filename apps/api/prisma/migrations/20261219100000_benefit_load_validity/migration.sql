-- Validade opcional do saldo carregado num cartão alimentação (issue #287).
ALTER TABLE "transactions" ADD COLUMN "benefitValidUntil" DATE;
