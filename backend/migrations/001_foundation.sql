CREATE TABLE users (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    phone text UNIQUE,
    email text UNIQUE,
    password_hash text,
    phone_verified_at timestamptz,
    email_verified_at timestamptz,
    registered_at timestamptz,
    language text NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'si', 'ta')),
    theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
    location_label text,
    latitude double precision CHECK (latitude BETWEEN -90 AND 90),
    longitude double precision CHECK (longitude BETWEEN -180 AND 180),
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (phone IS NULL OR phone ~ '^\+947[0-9]{8}$'),
    CHECK (email IS NULL OR email = lower(btrim(email))),
    CHECK (phone_verified_at IS NULL OR phone IS NOT NULL),
    CHECK (email_verified_at IS NULL OR email IS NOT NULL),
    CHECK ((location_label IS NULL AND latitude IS NULL AND longitude IS NULL) OR
        (location_label IS NOT NULL AND latitude IS NOT NULL AND longitude IS NOT NULL)),
    CHECK (registered_at IS NULL OR (
        password_hash IS NOT NULL AND
        (phone_verified_at IS NOT NULL OR email_verified_at IS NOT NULL)
    ))
);

CREATE TABLE businesses (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users(id),
    type text NOT NULL DEFAULT 'SALON' CHECK (type = 'SALON'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PUBLISHED', 'ON_HOLD', 'REJECTED')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE branches (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id uuid NOT NULL REFERENCES businesses(id),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    address text NOT NULL CHECK (length(btrim(address)) BETWEEN 1 AND 300),
    latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    time_zone text NOT NULL DEFAULT 'Asia/Colombo',
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (id, business_id)
);

CREATE INDEX businesses_owner_idx ON businesses (owner_id);
CREATE INDEX branches_business_idx ON branches (business_id);

CREATE TABLE role_assignments (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('SUPER_ADMIN', 'OWNER', 'MANAGER', 'BARBER', 'RECEPTIONIST')),
    business_id uuid REFERENCES businesses(id) ON DELETE CASCADE,
    branch_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (branch_id, business_id) REFERENCES branches(id, business_id) ON DELETE CASCADE,
    UNIQUE NULLS NOT DISTINCT (user_id, role, business_id, branch_id),
    CHECK (
        (role = 'SUPER_ADMIN' AND business_id IS NULL AND branch_id IS NULL) OR
        (role = 'OWNER' AND business_id IS NOT NULL AND branch_id IS NULL) OR
        (role IN ('MANAGER', 'BARBER', 'RECEPTIONIST') AND business_id IS NOT NULL AND branch_id IS NOT NULL)
    )
);

CREATE TABLE auth_identities (
    provider text NOT NULL CHECK (provider IN ('google', 'apple')),
    subject text NOT NULL,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (provider, subject),
    UNIQUE (user_id, provider)
);

CREATE TABLE auth_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_digest bytea UNIQUE,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auth_sessions_user_idx ON auth_sessions (user_id);

CREATE TABLE auth_otps (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    channel text NOT NULL CHECK (channel IN ('phone', 'email')),
    destination text NOT NULL,
    purpose text NOT NULL CHECK (purpose IN ('signup', 'reset')),
    code_digest bytea NOT NULL,
    attempts smallint NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
    delivery_ready boolean NOT NULL DEFAULT false,
    expires_at timestamptz NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT now(),
    verified_at timestamptz,
    proof_digest bytea UNIQUE,
    proof_expires_at timestamptz,
    proof_used_at timestamptz,
    UNIQUE (channel, destination, purpose)
);

CREATE TABLE auth_oauth_challenges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    provider text NOT NULL CHECK (provider IN ('google', 'apple')),
    nonce_digest bytea NOT NULL,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz
);

CREATE INDEX auth_oauth_challenges_expiry_idx ON auth_oauth_challenges (expires_at);

CREATE TABLE auth_oauth_tickets (
    digest bytea PRIMARY KEY,
    provider text NOT NULL CHECK (provider IN ('google', 'apple')),
    subject text NOT NULL,
    verified_email text,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz
);

CREATE INDEX auth_oauth_tickets_expiry_idx ON auth_oauth_tickets (expires_at);

CREATE TABLE auth_rate_limits (
    key text PRIMARY KEY,
    window_started_at timestamptz NOT NULL,
    request_count integer NOT NULL CHECK (request_count > 0)
);
