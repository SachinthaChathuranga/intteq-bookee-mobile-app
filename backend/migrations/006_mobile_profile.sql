CREATE TABLE media_assets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
    content bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 5242880),
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE users ADD COLUMN avatar_id uuid REFERENCES media_assets(id) ON DELETE SET NULL;

ALTER TABLE auth_otps
    DROP CONSTRAINT auth_otps_purpose_check,
    ADD COLUMN requested_by uuid REFERENCES users(id) ON DELETE CASCADE,
    ADD CONSTRAINT auth_otps_purpose_check CHECK (purpose IN ('signup', 'reset', 'contact_change')),
    ADD CONSTRAINT auth_otps_requester_check CHECK ((purpose = 'contact_change') = (requested_by IS NOT NULL));
