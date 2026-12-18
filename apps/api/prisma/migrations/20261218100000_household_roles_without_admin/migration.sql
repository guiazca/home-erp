-- ADR-0035: the ADMIN household role is removed. ADMIN and MEMBER had the same
-- write access, so existing ADMIN rows become MEMBER without any permission change.
UPDATE "household_memberships" SET "role" = 'MEMBER' WHERE "role" = 'ADMIN';
