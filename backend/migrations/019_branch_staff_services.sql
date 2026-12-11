-- Keep existing branch service IDs and group identical legacy offerings under one owner template.
CREATE TEMP TABLE legacy_service_templates ON COMMIT DROP AS
WITH legacy AS (
    SELECT s.*,b.owner_id,
        row_number() OVER (PARTITION BY s.branch_id,s.name,s.description,s.price_lkr,s.duration_minutes,s.category ORDER BY s.id) AS occurrence
    FROM services s JOIN branches br ON br.id=s.branch_id JOIN businesses b ON b.id=br.business_id
    WHERE s.template_id IS NULL
)
SELECT id, owner_id, name, description, price_lkr, duration_minutes, category,
    first_value(id) OVER (PARTITION BY owner_id,name,description,price_lkr,duration_minutes,category,occurrence ORDER BY id) AS template_id
FROM legacy;

INSERT INTO service_templates (id,owner_id,name,description,price_lkr,duration_minutes,category)
SELECT template_id,owner_id,name,description,price_lkr,duration_minutes,category
FROM legacy_service_templates WHERE id=template_id;

UPDATE services s SET template_id=m.template_id FROM legacy_service_templates m WHERE m.id=s.id;

UPDATE salon_staff staff SET assigned_service_ids=ARRAY(
    SELECT DISTINCT COALESCE(s.template_id,selected.id)
    FROM unnest(staff.assigned_service_ids) AS selected(id) LEFT JOIN services s ON s.id=selected.id
) WHERE staff.archived_at IS NULL AND EXISTS (
    SELECT 1 FROM services s WHERE s.id=ANY(staff.assigned_service_ids) AND s.template_id IS DISTINCT FROM s.id
);

-- Existing staff selections can be missing a branch service entirely. Respect explicit branch disables.
INSERT INTO services (branch_id,template_id,name,description,price_lkr,duration_minutes,category)
SELECT DISTINCT r.branch_id,t.id,t.name,t.description,t.price_lkr,t.duration_minutes,t.category
FROM salon_staff staff JOIN salon_staff_branches sb ON sb.staff_id=staff.id
JOIN branches br ON br.id=sb.branch_id AND br.archived_at IS NULL
JOIN role_assignments r ON r.user_id=staff.user_id AND r.branch_id=br.id AND r.role='BARBER'
JOIN service_templates t ON t.id=ANY(staff.assigned_service_ids) AND t.owner_id=staff.owner_id AND t.archived_at IS NULL
WHERE staff.archived_at IS NULL AND (staff.role<>'MANAGER' OR staff.working_branch_id=br.id)
ON CONFLICT (branch_id,template_id) DO NOTHING;

INSERT INTO barber_services (barber_id,service_id)
SELECT r.user_id,s.id FROM salon_staff staff JOIN salon_staff_branches sb ON sb.staff_id=staff.id
JOIN branches br ON br.id=sb.branch_id AND br.archived_at IS NULL
JOIN role_assignments r ON r.user_id=staff.user_id AND r.branch_id=br.id AND r.role='BARBER'
JOIN services s ON s.branch_id=br.id AND s.is_active AND s.template_id=ANY(staff.assigned_service_ids)
WHERE staff.archived_at IS NULL AND (staff.role<>'MANAGER' OR staff.working_branch_id=br.id)
ON CONFLICT DO NOTHING;
