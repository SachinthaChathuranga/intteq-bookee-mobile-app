// These predicates use `br` for the branch being checked.
export const branchLocalDate = "(now() AT TIME ZONE br.time_zone)::date";
export const branchManuallyClosed = "(br.manual_open IS FALSE AND br.manual_status_date IS NOT DISTINCT FROM "+branchLocalDate+")";
export const branchOpen = `(CASE WHEN br.manual_status_date=${branchLocalDate} THEN br.manual_open
  ELSE EXISTS (SELECT 1 FROM branch_hours h WHERE h.branch_id=br.id
    AND h.day_of_week=extract(dow FROM now() AT TIME ZONE br.time_zone)
    AND (now() AT TIME ZONE br.time_zone)::time>=h.opens_at
    AND (now() AT TIME ZONE br.time_zone)::time<h.closes_at) END)`;
export const drawerClosed = `EXISTS (SELECT 1 FROM salon_cash_closes c WHERE c.branch_id=br.id
  AND c.service_date=${branchLocalDate} AND c.reopened_at IS NULL)`;
