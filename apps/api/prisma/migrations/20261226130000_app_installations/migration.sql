-- CreateTable: applications installed on this instance (ADR-0060).
-- No row means the application ships with the release but was never installed.
CREATE TABLE "core"."app_installations" (
    "key" VARCHAR(40) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "installedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "app_installations_pkey" PRIMARY KEY ("key")
);

-- The applications whose routes already answered before this table existed stay installed,
-- so nothing changes for an instance in use. An application added later starts without a row.
INSERT INTO "core"."app_installations" ("key") VALUES
    ('finance'),
    ('mail'),
    ('price-tracking'),
    ('video-downloads');
