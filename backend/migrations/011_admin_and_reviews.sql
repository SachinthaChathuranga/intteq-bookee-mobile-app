ALTER TABLE businesses ADD COLUMN held_from_status text CHECK (held_from_status IN ('PENDING','PUBLISHED'));
UPDATE businesses SET held_from_status='PENDING' WHERE status='ON_HOLD' AND held_from_status IS NULL;

CREATE TABLE salon_publication_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id uuid NOT NULL REFERENCES businesses(id),
    actor_id uuid NOT NULL REFERENCES users(id),
    action text NOT NULL CHECK (action IN ('create','accept','hold','resume','reject','rename')),
    previous_status text,
    new_status text NOT NULL,
    previous_name text,
    new_name text,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX salon_publication_events_business ON salon_publication_events(business_id,created_at);

ALTER TABLE appointments
    ADD COLUMN decision_note text,
    ADD COLUMN rejection_reason text,
    ADD COLUMN original_requested_barber_id uuid REFERENCES users(id);

UPDATE appointments SET original_requested_barber_id=barber_id WHERE booking_mode='SPECIFIC';

CREATE TABLE salon_reviews (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id uuid NOT NULL UNIQUE REFERENCES salon_visit_payments(id),
    customer_id uuid NOT NULL REFERENCES users(id),
    barber_id uuid NOT NULL REFERENCES users(id),
    branch_id uuid NOT NULL REFERENCES branches(id),
    stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
    comment text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX salon_reviews_barber ON salon_reviews(barber_id,created_at DESC);

CREATE TABLE salon_customer_notes (
    barber_id uuid NOT NULL REFERENCES users(id),
    customer_id uuid NOT NULL REFERENCES users(id),
    note text NOT NULL CHECK (length(btrim(note)) BETWEEN 1 AND 1000),
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (barber_id,customer_id)
);
