-- Additive: whether a message offers one-click cancellation (RFC 8058). Rows read before this stay false,
-- so their link is only offered for the person to open.
ALTER TABLE "mail"."MailMessageMetadata" ADD COLUMN "listUnsubscribePost" BOOLEAN NOT NULL DEFAULT false;
