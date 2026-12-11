CREATE TABLE salon_work_branch_days (
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    service_date date NOT NULL,
    branch_id uuid NOT NULL REFERENCES branches(id),
    PRIMARY KEY (user_id, service_date)
);

INSERT INTO salon_work_branch_days (user_id, service_date, branch_id)
SELECT DISTINCT ON (barber_id, service_date) barber_id, service_date, branch_id
FROM (
    SELECT barber_id, service_date, branch_id, started_at AS worked_at
    FROM salon_queue WHERE barber_id IS NOT NULL AND started_at IS NOT NULL
    UNION ALL
    SELECT barber_id, service_date, branch_id, completed_at
    FROM salon_visit_payments
) work
ORDER BY barber_id, service_date, worked_at, branch_id;

ALTER TABLE salon_staff ADD COLUMN working_branch_id uuid REFERENCES branches(id);

UPDATE salon_staff s SET working_branch_id = (
    SELECT br.id FROM salon_staff_branches sb JOIN branches br ON br.id = sb.branch_id
    LEFT JOIN salon_work_branch_days w ON w.user_id = s.user_id AND w.branch_id = br.id
        AND w.service_date = (now() AT TIME ZONE br.time_zone)::date
    WHERE sb.staff_id = s.id AND br.archived_at IS NULL
    ORDER BY (w.branch_id IS NOT NULL) DESC, br.id LIMIT 1
)
WHERE s.role = 'MANAGER' AND s.archived_at IS NULL;

DELETE FROM role_assignments r USING salon_staff s, salon_staff_branches sb
WHERE s.role = 'MANAGER' AND s.archived_at IS NULL AND s.id = sb.staff_id
    AND r.user_id = s.user_id AND r.role = 'BARBER' AND r.branch_id = sb.branch_id
    AND r.branch_id IS DISTINCT FROM s.working_branch_id;
