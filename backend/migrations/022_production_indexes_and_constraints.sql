-- Production hot-path indexes
CREATE INDEX IF NOT EXISTS salon_visit_payments_staff_branch_date_idx
    ON salon_visit_payments (staff_id, branch_id, service_date);

CREATE INDEX IF NOT EXISTS salon_visit_payments_barber_customer_idx
    ON salon_visit_payments (barber_id, customer_id);

CREATE INDEX IF NOT EXISTS salon_advance_allocations_advance_idx
    ON salon_advance_allocations (advance_id);

CREATE INDEX IF NOT EXISTS favourite_barbers_barber_branch_idx
    ON favourite_barbers (barber_id, branch_id);

CREATE INDEX IF NOT EXISTS salon_workdays_branch_date_idx
    ON salon_workdays (branch_id, service_date);

CREATE INDEX IF NOT EXISTS salon_workdays_staff_date_idx
    ON salon_workdays (staff_id, service_date);

CREATE INDEX IF NOT EXISTS salon_shifts_open_branch_idx
    ON salon_shifts (branch_id)
    WHERE status IN ('ACTIVE', 'PAUSED');

CREATE INDEX IF NOT EXISTS salon_reviews_branch_idx
    ON salon_reviews (branch_id);

CREATE INDEX IF NOT EXISTS role_assignments_branch_role_idx
    ON role_assignments (branch_id, role);

CREATE INDEX IF NOT EXISTS role_assignments_business_role_idx
    ON role_assignments (business_id, role);

CREATE INDEX IF NOT EXISTS salon_staff_user_idx
    ON salon_staff (user_id);

CREATE INDEX IF NOT EXISTS services_template_idx
    ON services (template_id);

CREATE INDEX IF NOT EXISTS service_templates_owner_idx
    ON service_templates (owner_id);

CREATE INDEX IF NOT EXISTS salon_queue_services_service_idx
    ON salon_queue_services (service_id);

CREATE INDEX IF NOT EXISTS appointment_services_service_idx
    ON appointment_services (service_id);

CREATE INDEX IF NOT EXISTS salon_queue_barber_date_idx
    ON salon_queue (barber_id, service_date);

CREATE INDEX IF NOT EXISTS appointments_approved_start_idx
    ON appointments (start_at)
    WHERE status = 'APPROVED';

CREATE INDEX IF NOT EXISTS app_push_deliveries_receipt_due_idx
    ON app_push_deliveries (receipt_due_at)
    WHERE finished_at IS NULL AND receipt_due_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS app_push_deliveries_device_idx
    ON app_push_deliveries (device_id);

-- Clean up stale barber settings/services left behind for managers on non-working branches
UPDATE barber_booking_settings s
SET accepts_appointments = false
WHERE s.accepts_appointments
  AND NOT EXISTS (
      SELECT 1 FROM role_assignments r
      WHERE r.branch_id = s.branch_id AND r.user_id = s.barber_id AND r.role = 'BARBER'
  );

DELETE FROM barber_services bs
USING services svc
WHERE bs.service_id = svc.id
  AND NOT EXISTS (
      SELECT 1 FROM role_assignments r
      WHERE r.branch_id = svc.branch_id AND r.user_id = bs.barber_id AND r.role = 'BARBER'
  );

-- Scope contact_change OTP uniqueness per requester so one user cannot overwrite another's in-flight OTP
ALTER TABLE auth_otps DROP CONSTRAINT IF EXISTS auth_otps_channel_destination_purpose_key;
CREATE UNIQUE INDEX IF NOT EXISTS auth_otps_public_unique_idx
    ON auth_otps (channel, destination, purpose)
    WHERE requested_by IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS auth_otps_contact_change_unique_idx
    ON auth_otps (channel, destination, purpose, requested_by)
    WHERE requested_by IS NOT NULL;

-- Allow users to submit a new account deletion request if a prior one was rejected
ALTER TABLE account_deletion_requests DROP CONSTRAINT IF EXISTS account_deletion_requests_user_id_key;
CREATE UNIQUE INDEX IF NOT EXISTS account_deletion_open_user_idx
    ON account_deletion_requests (user_id)
    WHERE status IN ('PENDING', 'IN_REVIEW') AND user_id IS NOT NULL;

-- Allow one customer account to hold simultaneous appointments with different barbers
-- while still preventing duplicate stand-alone queue joins and duplicate active entries per barber.
DROP INDEX IF EXISTS salon_queue_active_customer;
CREATE UNIQUE INDEX IF NOT EXISTS salon_queue_active_customer
    ON salon_queue (customer_id, service_date)
    WHERE customer_id IS NOT NULL AND appointment_id IS NULL AND status IN ('WAITING', 'CALLED', 'IN_SERVICE');

CREATE UNIQUE INDEX IF NOT EXISTS salon_queue_active_customer_barber
    ON salon_queue (customer_id, barber_id, service_date)
    WHERE customer_id IS NOT NULL AND barber_id IS NOT NULL AND status IN ('WAITING', 'CALLED', 'IN_SERVICE');
