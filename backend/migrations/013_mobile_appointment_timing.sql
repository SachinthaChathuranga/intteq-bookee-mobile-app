ALTER TABLE appointments
    ADD COLUMN suggested_from_start_at timestamptz,
    ADD COLUMN shifted_by_minutes integer NOT NULL DEFAULT 0 CHECK (shifted_by_minutes >= 0);

CREATE INDEX appointments_branch_start_idx ON appointments (branch_id, start_at);
