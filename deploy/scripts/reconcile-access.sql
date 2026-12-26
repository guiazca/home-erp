-- Access reconciliation of a restored database (decision D12). Runs on the NEW
-- database, before it replaces the current one, in one transaction.
--
-- The files hold the access state of the CURRENT database. restore-live.sh stops
-- before it gets here when that state cannot be read in full (L09-06): these files
-- are never empty for a database that had users. Rule: nobody leaves a restore with more access than they had
-- right before it, nor than they had in the backup. A link the current state does
-- not know is blocked until the administrator reviews it.
\set ON_ERROR_STOP on
CREATE TEMP TABLE cur_users (id uuid, password_hash text, hash_version int, is_active boolean);
CREATE TEMP TABLE cur_members (id uuid, household_id uuid, user_id uuid, role text, revoked_at timestamptz, revoked_by uuid);
CREATE TEMP TABLE cur_admin (user_id uuid);
\copy cur_users FROM 'cur_users.csv' WITH (FORMAT csv)
\copy cur_members FROM 'cur_members.csv' WITH (FORMAT csv)
\copy cur_admin FROM 'cur_admin.csv' WITH (FORMAT csv)

DO $$
DECLARE
  has_settings boolean := to_regclass('core.instance_settings') IS NOT NULL;
  has_revocation boolean := EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'core' AND table_name = 'household_memberships' AND column_name = 'revokedAt');
  admin_id uuid;
  backup_admin_id uuid;
  current_admin_id uuid;
  full_roles text[] := ARRAY['OWNER', 'ADMIN', 'MEMBER'];
  blocked int := 0;
  narrowed int := 0;
BEGIN
  -- The administrator stays able to get in and review. Priority (BKP-009):
  -- 1. Current admin if they exist in the restored database (were in backup)
  -- 2. Backup's admin, if still present in the restored database
  -- 3. First user in restored database if admin is completely unknown
  -- A current admin created AFTER the backup is not in the restored database and
  -- cannot be the administrator: instance_settings.adminUserId references users.

  -- Read current admin from the state being replaced
  SELECT c.user_id INTO current_admin_id FROM cur_admin c LIMIT 1;

  -- Check if current admin exists in the restored database
  IF current_admin_id IS NOT NULL THEN
    SELECT id INTO admin_id FROM core.users WHERE id = current_admin_id;
  END IF;

  -- Fallback to backup's admin when the current one is not in the backup
  IF admin_id IS NULL AND has_settings THEN
    SELECT "adminUserId" INTO backup_admin_id FROM core.instance_settings WHERE id = 1;
    IF backup_admin_id IS NOT NULL AND EXISTS (SELECT 1 FROM core.users WHERE id = backup_admin_id) THEN
      admin_id := backup_admin_id;
    END IF;
  END IF;

  -- Last resort: first user ever created in the restored database
  IF admin_id IS NULL THEN
    SELECT id INTO admin_id FROM core.users ORDER BY "createdAt", id LIMIT 1;
  END IF;

  -- Update instance settings with the determined admin
  IF has_settings AND admin_id IS NOT NULL THEN
    -- Public registration is always closed by a restore.
    UPDATE core.instance_settings SET "adminUserId" = admin_id, "registrationOpen" = false WHERE id = 1;
  END IF;

  -- Current passwords win: an old or leaked one does not come back to life. An
  -- account disabled on either side stays disabled.
  UPDATE core.users u SET "passwordHash" = c.password_hash, "hashVersion" = c.hash_version, "isActive" = u."isActive" AND c.is_active
  FROM cur_users c WHERE c.id = u.id;

  -- Read-only on either side stays read-only.
  UPDATE core.household_memberships m SET role = 'VIEWER'
  FROM cur_members c
  WHERE c.household_id = m."householdId" AND c.user_id = m."userId" AND m."userId" IS DISTINCT FROM admin_id
    AND m.role = ANY (full_roles) AND NOT (c.role = ANY (full_roles));
  GET DIAGNOSTICS narrowed = ROW_COUNT;

  CREATE TEMP TABLE to_block ON COMMIT DROP AS
    SELECT m.id, m."householdId" AS household_id, m."userId" AS user_id,
           c.revoked_at, c.revoked_by,
           CASE WHEN c.id IS NULL THEN 'unknown' ELSE 'revoked' END AS why
    FROM core.household_memberships m
    LEFT JOIN cur_members c ON c.household_id = m."householdId" AND c.user_id = m."userId"
    WHERE m."userId" IS DISTINCT FROM admin_id AND (c.id IS NULL OR c.revoked_at IS NOT NULL);

  IF has_revocation THEN
    EXECUTE $q$
      UPDATE core.household_memberships m
      SET "revokedAt" = COALESCE(m."revokedAt", b.revoked_at, now()), "revokedById" = COALESCE(m."revokedById", b.revoked_by)
      FROM to_block b WHERE b.id = m.id $q$;
    GET DIAGNOSTICS blocked = ROW_COUNT;
  ELSE
    -- The backup is older than per-household access: the whole account is disabled.
    UPDATE core.users SET "isActive" = false WHERE id IN (SELECT user_id FROM to_block);
    GET DIAGNOSTICS blocked = ROW_COUNT;
  END IF;

  INSERT INTO core.audit_events (id, "householdId", "actorType", action, "entityType", "entityId", reason)
  SELECT gen_random_uuid(), b.household_id, 'SYSTEM', 'restore.access_blocked', 'HouseholdMembership', b.id,
         CASE b.why WHEN 'revoked' THEN 'Restauro: o acesso estava retirado antes de restaurar e continua retirado.'
                    ELSE 'Restauro: não foi possível confirmar este acesso no estado anterior. Bloqueado até revisão pelo administrador.' END
  FROM to_block b;

  RAISE NOTICE 'access reconciled: % blocked, % narrowed to read-only, % current accounts known, registration %',
    blocked, narrowed, (SELECT count(*) FROM cur_users), CASE WHEN has_settings THEN 'closed' ELSE 'NOT AVAILABLE in this backup' END;
END
$$;
