-- Avatar opcional do perfil (ADR-0052: tabela da plataforma, esquema "core").
-- Aditiva: nenhuma tabela existente muda.
CREATE TABLE "core"."user_avatars" (
    "userId" UUID NOT NULL,
    "mimeType" VARCHAR(20) NOT NULL,
    "bytes" BYTEA NOT NULL,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "user_avatars_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "core"."user_avatars" ADD CONSTRAINT "user_avatars_userId_fkey" FOREIGN KEY ("userId") REFERENCES "core"."users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
