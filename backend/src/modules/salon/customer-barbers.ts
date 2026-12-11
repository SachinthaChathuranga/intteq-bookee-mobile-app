// These predicates use `s` for the branch's barber_booking_settings row.
export const assignedBarber = `s.accepts_appointments AND EXISTS (
  SELECT 1 FROM users account WHERE account.id=s.barber_id AND account.suspended_at IS NULL
) AND EXISTS (
  SELECT 1 FROM role_assignments r WHERE r.branch_id=s.branch_id AND r.user_id=s.barber_id AND r.role='BARBER'
)`;

export const bookableBarber = `${assignedBarber} AND EXISTS (
  SELECT 1 FROM barber_services coverage JOIN services svc ON svc.id=coverage.service_id
  WHERE coverage.barber_id=s.barber_id AND svc.branch_id=s.branch_id AND svc.is_active
) AND NOT EXISTS (
  SELECT 1 FROM salon_work_branch_days w JOIN branches locked_branch ON locked_branch.id=w.branch_id
  WHERE w.user_id=s.barber_id AND w.branch_id<>s.branch_id AND w.service_date=(now() AT TIME ZONE locked_branch.time_zone)::date
)`;

// Live status uses `br` for the same branch. An off-shift barber can still take timed requests.
export const barberLiveStatus = `CASE WHEN NOT (${bookableBarber}) THEN 'UNAVAILABLE'
  WHEN EXISTS (SELECT 1 FROM salon_queue q WHERE q.barber_id=s.barber_id AND q.branch_id=s.branch_id
    AND q.service_date=(now() AT TIME ZONE br.time_zone)::date AND q.status IN ('CALLED','IN_SERVICE')) THEN 'SERVING'
  WHEN EXISTS (SELECT 1 FROM salon_shifts sh WHERE sh.barber_id=s.barber_id AND sh.branch_id=s.branch_id
    AND sh.service_date=(now() AT TIME ZONE br.time_zone)::date AND sh.status='ACTIVE') THEN CASE
      WHEN NOT br.online_bookings_paused
        AND (br.manual_open IS DISTINCT FROM false OR br.manual_status_date <> (now() AT TIME ZONE br.time_zone)::date)
        AND EXISTS (SELECT 1 FROM branch_hours h WHERE h.branch_id=br.id AND h.day_of_week=extract(dow FROM now() AT TIME ZONE br.time_zone)
          AND (now() AT TIME ZONE br.time_zone)::time>=h.opens_at AND (now() AT TIME ZONE br.time_zone)::time<h.closes_at)
        AND NOT EXISTS (SELECT 1 FROM salon_cash_closes c WHERE c.branch_id=br.id
          AND c.service_date=(now() AT TIME ZONE br.time_zone)::date AND c.reopened_at IS NULL) THEN 'AVAILABLE'
      ELSE 'ON_SHIFT' END
  WHEN EXISTS (SELECT 1 FROM salon_shifts sh WHERE sh.barber_id=s.barber_id AND sh.branch_id=s.branch_id
    AND sh.service_date=(now() AT TIME ZONE br.time_zone)::date AND sh.status='PAUSED') THEN 'PAUSED'
  ELSE 'OFF_SHIFT' END AS "liveStatus"`;
