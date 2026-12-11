ALTER TABLE users ADD COLUMN suspended_at timestamptz;

CREATE INDEX users_registered_directory_idx ON users (created_at DESC, id DESC)
    WHERE registered_at IS NOT NULL;

CREATE TABLE account_status_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    changed_by uuid REFERENCES users(id) ON DELETE SET NULL,
    status text NOT NULL CHECK (status IN ('ACTIVE', 'SUSPENDED')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX account_status_events_user_idx ON account_status_events (user_id, created_at DESC);
