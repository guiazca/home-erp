-- Additive: a lower price than the previous observation now raises an alert too.
-- Existing rows keep TARGET_REACHED.
ALTER TYPE "price_tracking"."PriceTrackingAlertReason" ADD VALUE 'PRICE_DROP';
