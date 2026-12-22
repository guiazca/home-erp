-- Idioma da instalação (ADR-0048). Uma definição da instância, não de cada pessoa:
-- o administrador escolhe no primeiro acesso e pode trocar depois, nas configurações.
-- Instalações existentes ficam em pt-PT, o único idioma com catálogo completo.
ALTER TABLE "instance_settings"
  ADD COLUMN "language" VARCHAR(10) NOT NULL DEFAULT 'pt-PT';
