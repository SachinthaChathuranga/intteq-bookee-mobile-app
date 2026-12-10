CREATE TABLE salon_shifts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id uuid NOT NULL REFERENCES branches(id),
    barber_id uuid NOT NULL REFERENCES users(id),
    status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PAUSED','ENDED')),
    service_date date NOT NULL,
    started_at timestamptz NOT NULL DEFAULT now(),
    ended_at timestamptz,
    CHECK ((status = 'ENDED') = (ended_at IS NOT NULL))
);
CREATE UNIQUE INDEX salon_shifts_open_barber ON salon_shifts(barber_id) WHERE status IN ('ACTIVE','PAUSED');
CREATE INDEX salon_shifts_branch_date ON salon_shifts(branch_id, service_date);

CREATE TABLE salon_queue (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id uuid NOT NULL REFERENCES branches(id),
    barber_id uuid REFERENCES users(id),
    customer_id uuid REFERENCES users(id),
    customer_name text NOT NULL CHECK (length(btrim(customer_name)) BETWEEN 1 AND 120),
    appointment_id uuid UNIQUE REFERENCES appointments(id),
    service_date date NOT NULL,
    token_number integer CHECK (token_number > 0),
    source text NOT NULL CHECK (source IN ('APP','APPOINTMENT','WALK_IN_ANON','WALK_IN_VERIFIED')),
    status text NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING','CALLED','IN_SERVICE','COMPLETED','NO_SHOW','LEFT')),
    request_id uuid,
    created_by uuid NOT NULL REFERENCES users(id),
    joined_at timestamptz NOT NULL DEFAULT now(),
    called_at timestamptz,
    started_at timestamptz,
    closed_at timestamptz,
    manual_position integer CHECK (manual_position > 0),
    no_show_flagged boolean NOT NULL DEFAULT false,
    UNIQUE (branch_id, service_date, token_number),
    UNIQUE (created_by, request_id),
    CHECK (barber_id IS NOT NULL OR status NOT IN ('CALLED','IN_SERVICE','COMPLETED'))
);
CREATE INDEX salon_queue_branch_date ON salon_queue(branch_id, service_date, joined_at);
CREATE INDEX salon_queue_customer ON salon_queue(customer_id, service_date);
CREATE UNIQUE INDEX salon_queue_chair ON salon_queue(barber_id, service_date) WHERE status IN ('CALLED','IN_SERVICE');
CREATE UNIQUE INDEX salon_queue_active_customer ON salon_queue(customer_id, service_date)
    WHERE customer_id IS NOT NULL AND status IN ('WAITING','CALLED','IN_SERVICE');

CREATE TABLE salon_queue_services (
    entry_id uuid NOT NULL REFERENCES salon_queue(id) ON DELETE CASCADE,
    service_id uuid NOT NULL REFERENCES services(id),
    name text NOT NULL,
    price_lkr numeric(12,2) NOT NULL CHECK (price_lkr >= 0),
    duration_minutes smallint NOT NULL CHECK (duration_minutes > 0),
    PRIMARY KEY (entry_id, service_id)
);

CREATE TABLE salon_visit_payments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    queue_entry_id uuid UNIQUE REFERENCES salon_queue(id),
    appointment_id uuid UNIQUE REFERENCES appointments(id),
    branch_id uuid NOT NULL REFERENCES branches(id),
    barber_id uuid NOT NULL REFERENCES users(id),
    customer_id uuid REFERENCES users(id),
    staff_id uuid REFERENCES salon_staff(id),
    service_date date NOT NULL,
    original_lkr numeric(12,2) NOT NULL CHECK (original_lkr >= 0),
    amount_lkr numeric(12,2) NOT NULL CHECK (amount_lkr >= 0),
    tip_lkr numeric(12,2) NOT NULL DEFAULT 0 CHECK (tip_lkr >= 0),
    method text NOT NULL DEFAULT 'CASH' CHECK (method IN ('CASH','CARD','TRANSFER')),
    adjustment_reason text,
    completed_by uuid NOT NULL REFERENCES users(id),
    completed_at timestamptz NOT NULL DEFAULT now(),
    commission_type text NOT NULL CHECK (commission_type IN ('PERCENT','FIXED','DAILY','PER_SERVICE_PERCENT')),
    commission_value numeric(12,2) NOT NULL CHECK (commission_value >= 0),
    CHECK (queue_entry_id IS NOT NULL OR appointment_id IS NOT NULL)
);
CREATE INDEX salon_visit_payments_branch_date ON salon_visit_payments(branch_id, service_date);
CREATE INDEX salon_visit_payments_barber_date ON salon_visit_payments(barber_id, service_date);

CREATE TABLE salon_queue_counters (
    branch_id uuid NOT NULL REFERENCES branches(id),
    service_date date NOT NULL,
    next_number integer NOT NULL CHECK (next_number > 0),
    PRIMARY KEY (branch_id, service_date)
);
