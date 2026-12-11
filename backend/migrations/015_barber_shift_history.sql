CREATE INDEX salon_shifts_branch_barber_date_idx
    ON salon_shifts (branch_id, barber_id, service_date DESC, started_at DESC);
