-- The first version used a CASE expression that referenced NEW."invoiceId"
-- even when fired on "Invoice" (which has no such column), so Postgres
-- rejected it. Same check, with the branch chosen by IF.
CREATE OR REPLACE FUNCTION rentals_invoice_total_check() RETURNS trigger AS $$
DECLARE
  inv_id text;
  expected bigint;
  cached bigint;
BEGIN
  IF TG_TABLE_NAME = 'Invoice' THEN
    inv_id := NEW."id";
  ELSE
    inv_id := NEW."invoiceId";
  END IF;
  SELECT "totalCents" INTO cached FROM "Invoice" WHERE "id" = inv_id;
  SELECT COALESCE((SELECT SUM("amountCents") FROM "InvoiceLine" WHERE "invoiceId" = inv_id), 0)
       + COALESCE((SELECT SUM("amountCents") FROM "InvoiceAdjustment" WHERE "invoiceId" = inv_id), 0)
    INTO expected;
  IF cached IS DISTINCT FROM expected THEN
    RAISE EXCEPTION 'Invoice total % does not equal lines + adjustments %', cached, expected USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END
$$ LANGUAGE plpgsql;
