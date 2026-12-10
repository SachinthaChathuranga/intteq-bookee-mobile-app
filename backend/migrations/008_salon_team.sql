CREATE TABLE salon_staff (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id uuid NOT NULL REFERENCES users(id),
    user_id uuid NOT NULL REFERENCES users(id),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
    contact text,
    role text NOT NULL CHECK (role IN ('BARBER', 'MANAGER', 'RECEPTIONIST')),
    specialty text NOT NULL DEFAULT '',
    has_smartphone boolean NOT NULL DEFAULT true,
    can_perform_services boolean NOT NULL DEFAULT false,
    commission_type text NOT NULL DEFAULT 'PERCENT' CHECK (commission_type IN ('PERCENT', 'FIXED', 'DAILY', 'PER_SERVICE_PERCENT')),
    commission_value numeric(12,2) NOT NULL DEFAULT 0 CHECK (commission_value >= 0),
    bonus_enabled boolean NOT NULL DEFAULT false,
    assigned_service_ids uuid[] NOT NULL DEFAULT '{}',
    accepted_at timestamptz,
    invited_at timestamptz,
    invite_expires_at timestamptz,
    archived_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK (commission_type NOT IN ('PERCENT', 'PER_SERVICE_PERCENT') OR commission_value <= 100)
);

CREATE UNIQUE INDEX salon_staff_active_user ON salon_staff(owner_id, user_id) WHERE archived_at IS NULL;
CREATE UNIQUE INDEX salon_staff_active_contact ON salon_staff(owner_id, contact)
    WHERE archived_at IS NULL AND contact IS NOT NULL;
CREATE INDEX salon_staff_invites ON salon_staff(contact) WHERE has_smartphone AND accepted_at IS NULL AND archived_at IS NULL;

CREATE TABLE salon_staff_branches (
    staff_id uuid NOT NULL REFERENCES salon_staff(id) ON DELETE CASCADE,
    branch_id uuid NOT NULL REFERENCES branches(id),
    PRIMARY KEY (staff_id, branch_id)
);

CREATE INDEX salon_staff_branches_branch_idx ON salon_staff_branches(branch_id);

INSERT INTO salon_staff (owner_id, user_id, name, role, contact, has_smartphone, can_perform_services, accepted_at, assigned_service_ids)
SELECT b.owner_id, u.id, u.name,
       CASE WHEN bool_or(r.role = 'MANAGER') THEN 'MANAGER' WHEN bool_or(r.role = 'RECEPTIONIST') THEN 'RECEPTIONIST' ELSE 'BARBER' END,
       COALESCE(u.phone,u.email), u.registered_at IS NOT NULL, bool_or(r.role = 'BARBER'), now(),
       ARRAY(SELECT DISTINCT m.service_id FROM barber_services m JOIN services s ON s.id = m.service_id
         JOIN branches br ON br.id = s.branch_id JOIN businesses business ON business.id = br.business_id
         WHERE m.barber_id = u.id AND business.owner_id = b.owner_id)
FROM role_assignments r JOIN businesses b ON b.id = r.business_id JOIN users u ON u.id = r.user_id
WHERE r.role IN ('BARBER','RECEPTIONIST','MANAGER')
GROUP BY b.owner_id,u.id;

INSERT INTO salon_staff_branches (staff_id, branch_id)
SELECT DISTINCT staff.id, r.branch_id FROM role_assignments r JOIN businesses b ON b.id = r.business_id
JOIN salon_staff staff ON staff.user_id = r.user_id AND staff.owner_id = b.owner_id
WHERE r.role IN ('BARBER','RECEPTIONIST','MANAGER');

CREATE TABLE owner_bonus_tiers (
    owner_id uuid NOT NULL REFERENCES users(id),
    minimum numeric(12,2) NOT NULL CHECK (minimum >= 0),
    maximum numeric(12,2) CHECK (maximum > minimum),
    rate numeric(5,2) NOT NULL CHECK (rate BETWEEN 0 AND 100),
    PRIMARY KEY (owner_id, minimum),
    EXCLUDE USING gist (owner_id WITH =, numrange(minimum, maximum, '[)') WITH &&)
);
