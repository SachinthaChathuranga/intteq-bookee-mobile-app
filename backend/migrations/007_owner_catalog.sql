ALTER TABLE branches
    ADD COLUMN description text NOT NULL DEFAULT '',
    ADD COLUMN audience text NOT NULL DEFAULT 'BOTH' CHECK (audience IN ('MENS', 'LADIES', 'BOTH')),
    ADD COLUMN archived_at timestamptz,
    ADD COLUMN online_bookings_paused boolean NOT NULL DEFAULT false,
    ADD COLUMN manual_status_date date,
    ADD COLUMN manual_open boolean,
    ADD COLUMN cover_media_id uuid REFERENCES media_assets(id) ON DELETE SET NULL,
    ADD CONSTRAINT branches_manual_status_check CHECK ((manual_status_date IS NULL) = (manual_open IS NULL));

CREATE TABLE branch_gallery (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    branch_id uuid NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
    media_id uuid NOT NULL UNIQUE REFERENCES media_assets(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (length(title) <= 120),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX branch_gallery_branch_idx ON branch_gallery (branch_id, created_at, id);

CREATE TABLE service_templates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users(id),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    description text,
    price_lkr integer NOT NULL CHECK (price_lkr >= 0),
    duration_minutes smallint NOT NULL CHECK (duration_minutes BETWEEN 5 AND 480),
    category text NOT NULL CHECK (category IN ('STANDARD', 'SPECIAL', 'PACKAGE')),
    archived_at timestamptz
);

ALTER TABLE services ADD COLUMN template_id uuid REFERENCES service_templates(id), ADD UNIQUE (branch_id, template_id);
