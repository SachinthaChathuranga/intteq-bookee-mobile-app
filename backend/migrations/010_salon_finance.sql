CREATE TABLE salon_cash_days (
    branch_id uuid NOT NULL REFERENCES branches(id),
    service_date date NOT NULL,
    opening_lkr numeric(12,2) CHECK (opening_lkr >= 0),
    closing_adjustment_lkr numeric(12,2) NOT NULL DEFAULT 0,
    generated_from date,
    PRIMARY KEY (branch_id,service_date)
);

CREATE TABLE salon_cash_closes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id uuid NOT NULL REFERENCES branches(id),
    service_date date NOT NULL,
    counted_lkr numeric(12,2) NOT NULL CHECK (counted_lkr >= 0),
    carry_lkr numeric(12,2) NOT NULL CHECK (carry_lkr BETWEEN 0 AND counted_lkr),
    expected_lkr numeric(12,2) NOT NULL,
    closed_by uuid NOT NULL REFERENCES users(id),
    closed_at timestamptz NOT NULL DEFAULT now(),
    reopened_by uuid REFERENCES users(id),
    reopened_at timestamptz,
    CHECK ((reopened_by IS NULL) = (reopened_at IS NULL))
);
CREATE UNIQUE INDEX salon_cash_closed_day ON salon_cash_closes(branch_id,service_date) WHERE reopened_at IS NULL;

CREATE TABLE salon_expenses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id uuid NOT NULL REFERENCES branches(id),
    service_date date NOT NULL,
    category text NOT NULL CHECK (category IN ('TEA','UTILITIES','CLEANING','PRODUCTS','OTHER')),
    amount_lkr numeric(12,2) NOT NULL CHECK (amount_lkr > 0),
    note text NOT NULL DEFAULT '',
    actor_id uuid NOT NULL REFERENCES users(id),
    actor_name text NOT NULL,
    actor_role text NOT NULL CHECK (actor_role IN ('OWNER','MANAGER','RECEPTIONIST','BARBER')),
    created_at timestamptz NOT NULL DEFAULT now(),
    voided_by uuid REFERENCES users(id),
    voided_at timestamptz
);
CREATE INDEX salon_expenses_branch_date ON salon_expenses(branch_id,service_date);

CREATE TABLE salon_workdays (
    staff_id uuid NOT NULL REFERENCES salon_staff(id),
    branch_id uuid NOT NULL REFERENCES branches(id),
    service_date date NOT NULL,
    recorded_by uuid NOT NULL REFERENCES users(id),
    commission_type text NOT NULL CHECK (commission_type IN ('PERCENT','FIXED','DAILY','PER_SERVICE_PERCENT')),
    commission_value numeric(12,2) NOT NULL CHECK (commission_value >= 0),
    bonus_enabled boolean NOT NULL,
    bonus_tiers jsonb NOT NULL DEFAULT '[]',
    recorded_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (staff_id,branch_id,service_date)
);

CREATE TABLE salon_payouts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id uuid NOT NULL REFERENCES salon_staff(id),
    branch_id uuid NOT NULL REFERENCES branches(id),
    service_date date NOT NULL,
    paid_on date NOT NULL,
    kind text NOT NULL CHECK (kind IN ('ADVANCE','PARTIAL','DAILY')),
    cash_lkr numeric(12,2) NOT NULL CHECK (cash_lkr >= 0),
    actor_id uuid NOT NULL REFERENCES users(id),
    actor_name text NOT NULL,
    actor_role text NOT NULL CHECK (actor_role IN ('OWNER','MANAGER')),
    snapshot jsonb,
    request_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    voided_by uuid REFERENCES users(id),
    voided_at timestamptz,
    UNIQUE (actor_id, request_id, staff_id, branch_id, service_date)
);
CREATE INDEX salon_payouts_staff_date ON salon_payouts(staff_id,service_date);
CREATE INDEX salon_payouts_branch_paid ON salon_payouts(branch_id,paid_on);

CREATE TABLE salon_advance_allocations (
    settlement_id uuid NOT NULL REFERENCES salon_payouts(id),
    advance_id uuid NOT NULL REFERENCES salon_payouts(id),
    amount_lkr numeric(12,2) NOT NULL CHECK (amount_lkr > 0),
    PRIMARY KEY (settlement_id, advance_id),
    CHECK (settlement_id <> advance_id)
);
