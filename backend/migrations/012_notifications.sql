CREATE TABLE user_push_devices (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token text NOT NULL UNIQUE,
    platform text NOT NULL CHECK (platform IN ('ios','android')),
    updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_push_devices_user ON user_push_devices(user_id);

CREATE TABLE app_notifications (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    event_key text NOT NULL,
    kind text NOT NULL,
    payload jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    read_at timestamptz,
    UNIQUE (user_id,event_key)
);
CREATE INDEX app_notifications_user ON app_notifications(user_id,created_at DESC,id);

CREATE TABLE app_push_deliveries (
    notification_id uuid NOT NULL REFERENCES app_notifications(id) ON DELETE CASCADE,
    device_id uuid NOT NULL REFERENCES user_push_devices(id) ON DELETE CASCADE,
    attempts integer NOT NULL DEFAULT 0,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    ticket_id text,
    receipt_due_at timestamptz,
    finished_at timestamptz,
    transport_status text,
    PRIMARY KEY (notification_id,device_id)
);
CREATE INDEX app_push_deliveries_pending ON app_push_deliveries(next_attempt_at) WHERE finished_at IS NULL;

CREATE TABLE salon_cancellation_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    entry_id uuid NOT NULL UNIQUE REFERENCES salon_queue(id),
    actor_id uuid NOT NULL REFERENCES users(id),
    requested_at timestamptz NOT NULL DEFAULT now()
);
