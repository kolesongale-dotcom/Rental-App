-- D-086 (owner, 2026-12-08): a payment method needs only a name; link and description are both optional.
ALTER TABLE "PaymentOption" DROP CONSTRAINT "payment_option_values";
ALTER TABLE "PaymentOption" ADD CONSTRAINT "payment_option_values" CHECK (
  length("label") BETWEEN 1 AND 60
  AND ("url" IS NULL OR "url" ~ '^https://')
  AND "position" >= 0
);
