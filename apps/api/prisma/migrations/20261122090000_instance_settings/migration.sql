-- Definições da instância (uma só linha): administrador da instância e cadastro público.
-- O administrador da instância é distinto dos papéis de household (OWNER/ADMIN/...):
-- gere o que afeta a instalação inteira (backups, cadastro). Fica registado aqui,
-- de forma atómica, em vez de se deduzir da ordem de criação dos utilizadores.
CREATE TABLE "instance_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "registrationOpen" BOOLEAN NOT NULL DEFAULT true,
    "adminUserId" UUID,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),

    CONSTRAINT "instance_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "instance_settings_single_row" CHECK ("id" = 1)
);

ALTER TABLE "instance_settings"
  ADD CONSTRAINT "instance_settings_adminUserId_fkey"
  FOREIGN KEY ("adminUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Instalações existentes: o administrador é o utilizador mais antigo (o que já
-- era tratado como tal pelo backup). O cadastro mantém-se aberto, como antes;
-- fechá-lo é uma decisão do administrador (Configurações → Utilizadores).
INSERT INTO "instance_settings" ("id", "registrationOpen", "adminUserId")
VALUES (1, true, (SELECT "id" FROM "users" ORDER BY "createdAt" ASC, "id" ASC LIMIT 1));
