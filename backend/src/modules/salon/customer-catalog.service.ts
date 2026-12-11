import { Injectable, NotFoundException } from '@nestjs/common';
import { Database } from '../../database/database.js';
import { assignedBarber, barberLiveStatus, bookableBarber, notEndedForToday } from './customer-barbers.js';
import { drawerClosed } from './branch-opening.js';
import { AutomaticShifts } from './automatic-shifts.service.js';

const cardColumns = `br.id, b.name, br.name AS "branchName", br.public_area AS area, COALESCE('/api/v1/media/' || br.cover_media_id, br.cover_url) AS "coverUrl"`;
const mobileColumns = `, br.business_id AS "businessId", br.latitude, br.longitude, br.description, br.audience,
  br.time_zone AS "timeZone",br.manual_status_date::text AS "manualStatusDate",br.manual_open AS "manualOpen",
  br.online_bookings_paused AS "onlineBookingsPaused",${drawerClosed} AS "cashierClosed",
  (SELECT count(*)::int FROM services svc WHERE svc.branch_id=br.id AND svc.is_active) AS "serviceCount",
  (SELECT count(*)::int FROM barber_booking_settings s WHERE s.branch_id=br.id AND ${bookableBarber}) AS "barberCount",
  (SELECT avg(stars)::float FROM salon_reviews r WHERE r.branch_id=br.id) AS rating,
  CASE WHEN br.manual_status_date=(now() AT TIME ZONE br.time_zone)::date THEN br.manual_open
    ELSE EXISTS (SELECT 1 FROM branch_hours h WHERE h.branch_id=br.id AND h.day_of_week=extract(dow FROM now() AT TIME ZONE br.time_zone))
  END AS "isOpenToday",
  CASE WHEN br.manual_status_date=(now() AT TIME ZONE br.time_zone)::date THEN br.manual_open
    ELSE EXISTS (SELECT 1 FROM branch_hours h WHERE h.branch_id=br.id AND h.day_of_week=extract(dow FROM now() AT TIME ZONE br.time_zone)
      AND (now() AT TIME ZONE br.time_zone)::time>=h.opens_at AND (now() AT TIME ZONE br.time_zone)::time<h.closes_at)
  END AS "isOpenNow"`;
const barberMobileColumns = `s.has_app AS "hasApp",'/api/v1/media/' || u.avatar_id AS "avatarUrl",COALESCE(staff.specialty,'') AS specialty,
  ${barberLiveStatus},
  (${bookableBarber} AND ${notEndedForToday}) AS "acceptsAppointments",
  EXISTS (SELECT 1 FROM salon_shifts sh WHERE sh.barber_id=u.id AND sh.branch_id=br.id
    AND sh.service_date=(now() AT TIME ZONE br.time_zone)::date AND sh.status='ACTIVE') AS "onShift",
  (SELECT avg(stars)::float FROM salon_reviews r WHERE r.barber_id=u.id) AS rating,
  ARRAY(SELECT m.service_id FROM barber_services m JOIN services svc ON svc.id=m.service_id
    WHERE m.barber_id=u.id AND svc.branch_id=br.id AND svc.is_active ORDER BY m.service_id) AS "serviceIds"`;

@Injectable()
export class CustomerCatalogService {
  constructor(private readonly database: Database, private readonly automaticShifts: AutomaticShifts) {}

  async directory(mobile = false) {
    const result = await this.database.query(
      `SELECT ${cardColumns}${mobile ? mobileColumns : ''} FROM branches br JOIN businesses b ON b.id = br.business_id
       WHERE b.status = 'PUBLISHED' AND br.archived_at IS NULL ORDER BY b.name, br.name, br.id`,
    );
    return result.rows;
  }

  async detail(branchId: string, mobile = false) {
    const info = await this.database.query(
      `SELECT ${cardColumns}${mobile ? mobileColumns : ',br.time_zone AS "timeZone"'}, br.address, br.public_phone AS "publicPhone"
       FROM branches br JOIN businesses b ON b.id = br.business_id WHERE br.id = $1 AND b.status = 'PUBLISHED' AND br.archived_at IS NULL`,
      [branchId],
    );
    if (!info.rows[0]) throw new NotFoundException({ code: 'SALON_UNAVAILABLE' });
    if (mobile) await this.automaticShifts.synchronize(branchId);
    const [services, barbers, hours] = await Promise.all([
      this.database.query(
        `SELECT id, name, description, category, duration_minutes AS "durationMinutes", price_lkr::float AS "priceLkr"
         FROM services WHERE branch_id = $1 AND is_active ORDER BY name, id`, [branchId],
      ),
      this.database.query(
        `SELECT u.id,${mobile ? 'COALESCE(staff.name,u.name) AS name, '+barberMobileColumns : 'u.name'}
         FROM barber_booking_settings s JOIN users u ON u.id = s.barber_id
         JOIN branches br ON br.id=s.branch_id
         ${mobile ? `JOIN businesses b ON b.id=br.business_id
           LEFT JOIN salon_staff staff ON staff.owner_id=b.owner_id AND staff.user_id=u.id AND staff.archived_at IS NULL` : ''}
         WHERE s.branch_id = $1 AND ${bookableBarber} ${mobile ? '' : 'AND '+notEndedForToday} ORDER BY name, u.id`, [branchId],
      ),
      this.database.query(
        `SELECT day_of_week AS day, to_char(opens_at, 'HH24:MI') AS opens, to_char(closes_at, 'HH24:MI') AS closes
         FROM branch_hours WHERE branch_id = $1 ORDER BY day_of_week`, [branchId],
      ),
    ]);
    const branch = { ...info.rows[0], services: services.rows, barbers: barbers.rows, hours: hours.rows };
    if (!mobile) return branch;
    const [otherBranches, gallery] = await Promise.all([
      this.database.query(`SELECT id, name AS "branchName", public_area AS area, latitude, longitude
        FROM branches WHERE business_id = $1 AND id <> $2 AND archived_at IS NULL ORDER BY name, id`, [info.rows[0].businessId, branchId]),
      this.database.query(`SELECT id, title, '/api/v1/media/' || media_id AS url FROM branch_gallery
        WHERE branch_id = $1 ORDER BY created_at, id`, [branchId]),
    ]);
    return { ...branch, otherBranches: otherBranches.rows, gallery: gallery.rows };
  }

  async favourites(userId: string,mobile = false) {
    const [branches, barbers] = await Promise.all([
      this.database.query(
        `SELECT ${cardColumns}${mobile ? mobileColumns : ''} FROM favourite_branches f JOIN branches br ON br.id = f.branch_id
         JOIN businesses b ON b.id = br.business_id WHERE f.user_id = $1 AND b.status = 'PUBLISHED' AND br.archived_at IS NULL ORDER BY b.name`,
        [userId],
      ),
      this.database.query(
        `SELECT u.id,${mobile ? 'COALESCE(staff.name,u.name) AS name' : 'u.name'},br.id AS "branchId",br.name AS "branchName",b.name AS "salonName"
           ${mobile ? ', '+barberMobileColumns : ''}
         FROM favourite_barbers f JOIN users u ON u.id = f.barber_id
         JOIN branches br ON br.id = f.branch_id JOIN businesses b ON b.id = br.business_id
         JOIN barber_booking_settings s ON s.branch_id=br.id AND s.barber_id=u.id
         ${mobile ? `
           LEFT JOIN salon_staff staff ON staff.owner_id=b.owner_id AND staff.user_id=u.id AND staff.archived_at IS NULL` : ''}
         WHERE f.user_id = $1 AND b.status = 'PUBLISHED' AND br.archived_at IS NULL AND ${assignedBarber}
         ORDER BY name, br.id, u.id`, [userId],
      ),
    ]);
    return { branches: branches.rows, barbers: barbers.rows };
  }

  async favouriteBranch(userId: string, branchId: string, saved: boolean) {
    if (!saved) {
      await this.database.query('DELETE FROM favourite_branches WHERE user_id = $1 AND branch_id = $2', [userId, branchId]);
      return;
    }
    await this.database.query(
      `INSERT INTO favourite_branches (user_id, branch_id)
       SELECT $1, br.id FROM branches br JOIN businesses b ON b.id = br.business_id
       WHERE br.id = $2 AND b.status = 'PUBLISHED' AND br.archived_at IS NULL ON CONFLICT DO NOTHING`, [userId, branchId],
    );
  }

  async favouriteBarber(userId: string, branchId: string, barberId: string, saved: boolean) {
    if (!saved) {
      await this.database.query('DELETE FROM favourite_barbers WHERE user_id = $1 AND branch_id = $2 AND barber_id = $3', [userId, branchId, barberId]);
      return;
    }
    const result = await this.database.query(
      `INSERT INTO favourite_barbers (user_id, branch_id, barber_id)
       SELECT $1, s.branch_id, s.barber_id FROM barber_booking_settings s
       JOIN branches br ON br.id = s.branch_id JOIN businesses b ON b.id = br.business_id
       WHERE s.branch_id = $2 AND s.barber_id = $3 AND b.status = 'PUBLISHED' AND br.archived_at IS NULL AND ${assignedBarber}
       ON CONFLICT (user_id,branch_id,barber_id) DO UPDATE SET barber_id=EXCLUDED.barber_id`,
      [userId, branchId, barberId],
    );
    if (!result.rowCount) throw new NotFoundException({ code: 'BARBER_UNAVAILABLE' });
  }
}
