ALTER TABLE salon_workdays ADD COLUMN bonus_updated_at timestamptz;

WITH staff_bonus AS (
    SELECT s.id, s.bonus_enabled, COALESCE((SELECT jsonb_agg(
        jsonb_build_object('min',t.minimum,'max',t.maximum,'rate',t.rate) ORDER BY t.minimum
    ) FROM owner_bonus_tiers t WHERE t.owner_id=s.owner_id),'[]'::jsonb) AS tiers
    FROM salon_staff s WHERE s.archived_at IS NULL
)
UPDATE salon_workdays w SET bonus_enabled=s.bonus_enabled, bonus_tiers=s.tiers, bonus_updated_at=now()
FROM staff_bonus s, branches br
WHERE s.id=w.staff_id AND br.id=w.branch_id AND w.service_date=(now() AT TIME ZONE br.time_zone)::date
    AND (w.bonus_enabled OR s.bonus_enabled)
    AND (w.bonus_enabled,w.bonus_tiers) IS DISTINCT FROM (s.bonus_enabled,s.tiers);
