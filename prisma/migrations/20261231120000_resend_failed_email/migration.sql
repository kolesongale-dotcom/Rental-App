-- D-088: a tenant or guest email that couldn't be sent keeps its text for up to 30 days, so staff
-- can send it again. Any other status still refuses a body, because bodies carry links.
ALTER TABLE "OutboundEmail" DROP CONSTRAINT "outbound_email_body_only_while_held";
ALTER TABLE "OutboundEmail" ADD CONSTRAINT "outbound_email_body_only_while_held"
  CHECK ("status"::text IN ('held', 'failed') OR ("heldText" IS NULL AND "heldHtml" IS NULL));
