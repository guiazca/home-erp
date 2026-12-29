-- Last read of each store, shown on the screen: an empty list is not the same as a store that could not be read.
CREATE TABLE "game_deals"."supplier_checks" (
    "supplier" VARCHAR(50) NOT NULL,
    "lastAttemptAt" TIMESTAMPTZ(6) NOT NULL,
    "lastSuccessAt" TIMESTAMPTZ(6),
    "lastFailure" VARCHAR(20),

    CONSTRAINT "supplier_checks_pkey" PRIMARY KEY ("supplier"),
    CONSTRAINT "supplier_checks_lastFailure_check" CHECK ("lastFailure" IN ('network', 'invalid-payload'))
);
