ALTER TABLE auth_sessions ADD COLUMN channel text NOT NULL DEFAULT 'APP' CHECK (channel IN ('APP', 'WEB'));
ALTER TABLE branches ADD COLUMN public_area text, ADD COLUMN public_phone text, ADD COLUMN cover_url text;

CREATE TABLE branch_hours (
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    opens_at time NOT NULL,
    closes_at time NOT NULL,
    PRIMARY KEY (branch_id, day_of_week),
    CHECK (closes_at > opens_at)
);

CREATE TABLE services (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    description text,
    price_lkr integer NOT NULL CHECK (price_lkr >= 0),
    duration_minutes smallint NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
    category text NOT NULL DEFAULT 'STANDARD' CHECK (category IN ('STANDARD', 'SPECIAL', 'PACKAGE')),
    is_active boolean NOT NULL DEFAULT true,
    UNIQUE (id, branch_id)
);

CREATE TABLE barber_services (
    barber_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    service_id uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
    PRIMARY KEY (barber_id, service_id)
);

CREATE TABLE barber_booking_settings (
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    barber_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    accepts_appointments boolean NOT NULL DEFAULT true,
    has_app boolean NOT NULL DEFAULT false,
    PRIMARY KEY (branch_id, barber_id)
);

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA public;

CREATE TABLE appointments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id uuid NOT NULL REFERENCES users(id),
    branch_id uuid NOT NULL REFERENCES branches(id),
    barber_id uuid NOT NULL REFERENCES users(id),
    request_id uuid NOT NULL,
    booking_mode text NOT NULL CHECK (booking_mode IN ('SPECIFIC', 'ANY')),
    request_target text NOT NULL CHECK (request_target IN ('BARBER', 'DESK')),
    status text NOT NULL DEFAULT 'PENDING' CHECK (
        status IN ('PENDING', 'SUGGESTED', 'APPROVED', 'CANCELLED', 'REJECTED', 'COMPLETED', 'NO_SHOW')
    ),
    start_at timestamptz NOT NULL,
    end_at timestamptz NOT NULL CHECK (end_at > start_at),
    tight_gap boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (customer_id, request_id),
    EXCLUDE USING gist (barber_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&)
        WHERE (status IN ('APPROVED', 'COMPLETED'))
);

CREATE INDEX appointments_customer_start_idx ON appointments (customer_id, start_at DESC);
CREATE INDEX appointments_barber_start_idx ON appointments (barber_id, start_at);

CREATE TABLE appointment_services (
    appointment_id uuid NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
    service_id uuid NOT NULL REFERENCES services(id),
    service_name text NOT NULL,
    price_lkr integer NOT NULL CHECK (price_lkr >= 0),
    duration_minutes smallint NOT NULL CHECK (duration_minutes > 0),
    PRIMARY KEY (appointment_id, service_id)
);

CREATE TABLE favourite_branches (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, branch_id)
);

CREATE TABLE favourite_barbers (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL,
    barber_id uuid NOT NULL,
    PRIMARY KEY (user_id, branch_id, barber_id),
    FOREIGN KEY (branch_id, barber_id) REFERENCES barber_booking_settings(branch_id, barber_id) ON DELETE CASCADE
);
