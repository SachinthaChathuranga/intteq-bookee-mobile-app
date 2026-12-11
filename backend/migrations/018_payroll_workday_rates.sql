ALTER TABLE salon_workdays ADD COLUMN rate_updated_at timestamptz;

UPDATE salon_workdays w
SET commission_type = s.commission_type, commission_value = s.commission_value, rate_updated_at = now()
FROM salon_staff s, branches br
WHERE s.id = w.staff_id AND br.id = w.branch_id AND s.archived_at IS NULL
    AND w.service_date = (now() AT TIME ZONE br.time_zone)::date
    AND (w.commission_type, w.commission_value) IS DISTINCT FROM (s.commission_type, s.commission_value);

INSERT INTO salon_workdays (staff_id,branch_id,service_date,recorded_by,commission_type,commission_value,bonus_enabled,bonus_tiers)
SELECT s.id, attendance.branch_id, attendance.service_date, s.user_id, s.commission_type, s.commission_value, s.bonus_enabled,
    COALESCE((SELECT jsonb_agg(jsonb_build_object('min',t.minimum,'max',t.maximum,'rate',t.rate) ORDER BY t.minimum)
        FROM owner_bonus_tiers t WHERE t.owner_id=s.owner_id),'[]'::jsonb)
FROM (
    SELECT barber_id,branch_id,service_date FROM salon_shifts
    UNION SELECT barber_id,branch_id,service_date FROM salon_queue WHERE started_at IS NOT NULL
) attendance
JOIN branches br ON br.id=attendance.branch_id
JOIN businesses b ON b.id=br.business_id
JOIN salon_staff s ON s.user_id=attendance.barber_id AND s.owner_id=b.owner_id AND s.archived_at IS NULL
WHERE attendance.service_date=(now() AT TIME ZONE br.time_zone)::date
ON CONFLICT DO NOTHING;
