-- Financial audit FIN-021, ADR-0058: the audit trail says what changed and which request did
-- it, and the database refuses to rewrite history. Existing rows are left as they are.

ALTER TABLE "core"."audit_events" ADD COLUMN "changes" JSONB;
-- Text, not uuid: a client may send its own x-correlation-id.
ALTER TABLE "core"."audit_events" ADD COLUMN "requestId" TEXT;

-- History is never updated. It is deleted only together with what it belongs to: a foreign key
-- cascade runs after the parent row is gone, a direct DELETE finds it still there.
CREATE FUNCTION "core"."refuse_history_rewrite"() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME = 'audit_events' THEN
      IF NOT EXISTS (SELECT 1 FROM "core"."households" WHERE "id" = OLD."householdId") THEN
        RETURN OLD;
      END IF;
    ELSIF NOT EXISTS (SELECT 1 FROM "finance"."transactions" WHERE "id" = OLD."transactionId") THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'history is append-only: % on %.% is refused', TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = 'check_violation', CONSTRAINT = 'history_append_only';
END;
$$;

CREATE TRIGGER "audit_events_append_only"
  BEFORE UPDATE OR DELETE ON "core"."audit_events"
  FOR EACH ROW EXECUTE FUNCTION "core"."refuse_history_rewrite"();

CREATE TRIGGER "transaction_revisions_append_only"
  BEFORE UPDATE OR DELETE ON "finance"."transaction_revisions"
  FOR EACH ROW EXECUTE FUNCTION "core"."refuse_history_rewrite"();
