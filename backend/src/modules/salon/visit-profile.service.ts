import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { QueryResultRow } from 'pg';
import { Database } from '../../database/database.js';
import { assignedBarber, barberLiveStatus } from './customer-barbers.js';
import { historyPage } from './customer-history.js';
import type { CustomerHistoryQuery } from './customer-history.js';

@Injectable()
export class VisitProfileService {
  constructor(private readonly database:Database) {}

  async history(userId:string) {
    return this.historyRows(userId,200);
  }

  async pagedHistory(userId:string, query:CustomerHistoryQuery) {
    return historyPage(await this.historyRows(userId,query.limit+1,query.cursor),query.limit);
  }

  async unrated(userId:string) {
    const { rows } = await this.database.query(`SELECT p.id,p.appointment_id AS "appointmentId",
      p.queue_entry_id AS "queueEntryId",br.id AS "branchId",br.name AS "branchName",b.name AS "salonName",
      COALESCE(staff.name,u.name) AS "barberName",p.completed_at AS "completedAt"
      FROM salon_visit_payments p JOIN branches br ON br.id=p.branch_id JOIN businesses b ON b.id=br.business_id
      JOIN users u ON u.id=p.barber_id LEFT JOIN salon_staff staff ON staff.id=p.staff_id
      WHERE p.customer_id=$1 AND p.barber_id<>$1
        AND NOT EXISTS (SELECT 1 FROM salon_reviews r WHERE r.payment_id=p.id)
      ORDER BY p.completed_at DESC,p.id LIMIT 50`,[userId]);
    return rows;
  }

  private async historyRows(userId:string, limit:number, cursor?:string) {
    let before: string | null = null;
    if (cursor) {
      const row = (await this.database.query<{ time:string }>(
        'SELECT completed_at::text AS time FROM salon_visit_payments WHERE id=$1 AND customer_id=$2', [cursor,userId],
      )).rows[0];
      if (!row) throw new BadRequestException({ code:'INVALID_HISTORY_CURSOR' });
      before = row.time;
    }
    return (await this.database.query<QueryResultRow & { id:string }>(`SELECT p.id, p.appointment_id AS "appointmentId",p.queue_entry_id AS "queueEntryId",
      p.branch_id AS "branchId",br.name AS "branchName",b.name AS "salonName",p.barber_id AS "barberId",COALESCE(staff.name,u.name) AS "barberName",
      p.service_date::text AS date,p.amount_lkr::float AS "amountLkr",p.tip_lkr::float AS "tipLkr",p.completed_at AS "completedAt",
      review.stars,review.comment,ARRAY(
        SELECT name FROM salon_queue_services WHERE entry_id=p.queue_entry_id
        UNION ALL SELECT service_name FROM appointment_services WHERE appointment_id=p.appointment_id AND p.queue_entry_id IS NULL
       ) AS services
      FROM salon_visit_payments p JOIN branches br ON br.id=p.branch_id JOIN businesses b ON b.id=br.business_id
      JOIN users u ON u.id=p.barber_id LEFT JOIN salon_staff staff ON staff.id=p.staff_id
      LEFT JOIN salon_reviews review ON review.payment_id=p.id
      WHERE p.customer_id=$1 AND ($3::timestamptz IS NULL OR p.completed_at<$3 OR (p.completed_at=$3 AND p.id>$4::uuid))
      ORDER BY p.completed_at DESC,p.id LIMIT $2`, [userId,limit,before,cursor ?? null])).rows;
  }

  async barber(branchId:string,barberId:string) {
    const member = (await this.database.query(`SELECT u.id,COALESCE(staff.name,u.name) AS name,'/api/v1/media/' || u.avatar_id AS "avatarUrl",
      s.has_app AS "hasApp",COALESCE(staff.specialty,'') AS specialty,br.name AS "branchName",b.name AS "salonName",${barberLiveStatus},
      EXISTS (SELECT 1 FROM salon_shifts sh WHERE sh.barber_id=u.id AND sh.branch_id=br.id
        AND sh.service_date=(now() AT TIME ZONE br.time_zone)::date AND sh.status='ACTIVE') AS "onShift"
      FROM barber_booking_settings s JOIN users u ON u.id=s.barber_id JOIN branches br ON br.id=s.branch_id
      JOIN businesses b ON b.id=br.business_id LEFT JOIN salon_staff staff ON staff.user_id=u.id
        AND staff.owner_id=b.owner_id AND staff.archived_at IS NULL
      WHERE s.branch_id=$1 AND s.barber_id=$2 AND ${assignedBarber} AND b.status='PUBLISHED' AND br.archived_at IS NULL`,
    [branchId,barberId])).rows[0];
    if (!member) throw new NotFoundException({ code:'BARBER_UNAVAILABLE' });
    const [rating,reviews] = await Promise.all([
      this.database.query('SELECT avg(stars)::float AS rating,count(*)::int AS count FROM salon_reviews WHERE barber_id=$1',[barberId]),
      this.database.query(`SELECT r.id,r.stars,r.comment,r.created_at AS "createdAt",u.name AS "customerName"
        FROM salon_reviews r JOIN users u ON u.id=r.customer_id WHERE r.barber_id=$1
        ORDER BY r.created_at DESC,r.id LIMIT 20`,[barberId]),
    ]);
    return { ...member,...rating.rows[0],reviews:reviews.rows };
  }

  async review(userId:string,paymentId:string,stars:number,comment:string) {
    const result = await this.database.query(`INSERT INTO salon_reviews (payment_id,customer_id,barber_id,branch_id,stars,comment)
      SELECT p.id,p.customer_id,p.barber_id,p.branch_id,$3,$4 FROM salon_visit_payments p
      WHERE p.id=$1 AND p.customer_id=$2 AND p.barber_id<>$2
      ON CONFLICT (payment_id) DO UPDATE SET stars=EXCLUDED.stars,comment=EXCLUDED.comment,updated_at=now()
      RETURNING id,stars,comment,created_at AS "createdAt",updated_at AS "updatedAt"`,[paymentId,userId,stars,comment.trim()]);
    if (!result.rows[0]) throw new NotFoundException({ code:'VISIT_UNAVAILABLE' });
    return result.rows[0];
  }

  async note(barberId:string,customerId:string) {
    await this.checkVisit(barberId,customerId);
    return (await this.database.query(`SELECT note,updated_at AS "updatedAt" FROM salon_customer_notes WHERE barber_id=$1 AND customer_id=$2`,
      [barberId,customerId])).rows[0] ?? { note:null };
  }

  async setNote(barberId:string,customerId:string,note:string) {
    await this.checkVisit(barberId,customerId);
    return (await this.database.query(`INSERT INTO salon_customer_notes (barber_id,customer_id,note) VALUES ($1,$2,$3)
      ON CONFLICT (barber_id,customer_id) DO UPDATE SET note=EXCLUDED.note,updated_at=now()
      RETURNING note,updated_at AS "updatedAt"`,[barberId,customerId,note.trim()])).rows[0];
  }

  private async checkVisit(barberId:string,customerId:string) {
    const allowed = await this.database.query(
      `SELECT 1 FROM role_assignments r WHERE r.user_id = $1 AND r.role IN ('OWNER','MANAGER','RECEPTIONIST','BARBER')
       AND EXISTS (
         SELECT 1 FROM salon_visit_payments WHERE barber_id=$1 AND customer_id=$2
         UNION ALL SELECT 1 FROM salon_queue WHERE barber_id=$1 AND customer_id=$2 AND status IN ('WAITING','CALLED','IN_SERVICE')
         UNION ALL SELECT 1 FROM appointments WHERE barber_id=$1 AND customer_id=$2 AND status IN ('PENDING','SUGGESTED','APPROVED')
       ) LIMIT 1`, [barberId,customerId],
    );
    if (!allowed.rowCount) throw new ForbiddenException({ code:'CUSTOMER_NOTES_UNAVAILABLE' });
  }
}
