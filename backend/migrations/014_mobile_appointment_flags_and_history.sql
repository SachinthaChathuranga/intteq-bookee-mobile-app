ALTER TABLE appointments ADD COLUMN no_show_flagged boolean NOT NULL DEFAULT false;

CREATE INDEX salon_visit_payments_customer_completed_idx
    ON salon_visit_payments (customer_id, completed_at DESC, id) WHERE customer_id IS NOT NULL;
