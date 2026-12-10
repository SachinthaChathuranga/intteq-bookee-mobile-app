ALTER TABLE account_deletion_requests
    DROP CONSTRAINT account_deletion_requests_status_check,
    ADD CONSTRAINT account_deletion_requests_status_check CHECK (status IN ('PENDING', 'IN_REVIEW', 'COMPLETED', 'REJECTED')),
    ADD COLUMN requester_name text CHECK (length(btrim(requester_name)) BETWEEN 1 AND 120),
    ADD COLUMN contact_channel text CHECK (contact_channel IN ('phone', 'email')),
    ADD COLUMN contact_value text CHECK (length(contact_value) BETWEEN 1 AND 254),
    ADD COLUMN reviewed_by uuid REFERENCES users(id) ON DELETE SET NULL,
    ADD COLUMN reviewed_at timestamptz,
    ADD CONSTRAINT account_deletion_request_contact_pair CHECK ((contact_channel IS NULL) = (contact_value IS NULL));

CREATE UNIQUE INDEX account_deletion_open_contact_idx
    ON account_deletion_requests (contact_channel, contact_value)
    WHERE status IN ('PENDING', 'IN_REVIEW') AND contact_value IS NOT NULL;

CREATE INDEX account_deletion_review_queue_idx ON account_deletion_requests (requested_at DESC, id DESC);
