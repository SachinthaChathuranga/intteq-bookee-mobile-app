import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Database } from '../../database/database.js';
import { recordNotifications } from '../accounts/notifications.service.js';
import { branchLocalDate, branchOpen, drawerClosed } from './branch-opening.js';
import { bookableBarber, notEndedForToday } from './customer-barbers.js';
import { SalonRealtime } from './realtime.service.js';

const canStartShift = `b.status IN ('PENDING','PUBLISHED') AND br.archived_at IS NULL AND ${branchOpen} AND NOT (${drawerClosed})`;
const needsShift = `${bookableBarber} AND ${notEndedForToday}
  AND NOT EXISTS (SELECT 1 FROM salon_shifts sh WHERE sh.barber_id=s.barber_id AND sh.status IN ('ACTIVE','PAUSED'))`;
const assignmentRemoved = `NOT EXISTS (SELECT 1 FROM role_assignments r JOIN users u ON u.id=r.user_id
  WHERE r.user_id=sh.barber_id AND r.branch_id=sh.branch_id AND r.role='BARBER' AND u.suspended_at IS NULL)`;
const lockedElsewhere = `EXISTS (SELECT 1 FROM salon_work_branch_days w JOIN branches locked_branch ON locked_branch.id=w.branch_id
  WHERE w.user_id=sh.barber_id AND w.branch_id<>sh.branch_id
    AND w.service_date=(now() AT TIME ZONE locked_branch.time_zone)::date)`;
const shiftShouldEnd = `(sh.service_date<>${branchLocalDate}
  OR ${assignmentRemoved}
  OR ${lockedElsewhere}
  OR (NOT (${canStartShift}) AND NOT EXISTS (
    SELECT 1 FROM salon_queue q WHERE q.branch_id=sh.branch_id AND q.service_date=sh.service_date
      AND (q.barber_id=sh.barber_id OR q.barber_id IS NULL) AND q.status IN ('WAITING','CALLED','IN_SERVICE')
  )))`;

@Injectable()
export class AutomaticShifts implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(AutomaticShifts.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(private readonly database: Database, private readonly realtime: SalonRealtime) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.tick(), 30_000);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    try {
      const branches = await this.database.query<{ id: string }>(`SELECT br.id FROM branches br
        JOIN businesses b ON b.id=br.business_id
        WHERE EXISTS (SELECT 1 FROM salon_shifts sh WHERE sh.branch_id=br.id AND sh.status IN ('ACTIVE','PAUSED')
          AND ${shiftShouldEnd})
        OR ((${canStartShift}) AND EXISTS (
          SELECT 1 FROM barber_booking_settings s WHERE s.branch_id=br.id AND ${needsShift}
        )) ORDER BY br.id`);
      for (const { id } of branches.rows) {
        try {
          await this.synchronize(id);
        } catch (error) {
          this.logger.error(`Could not synchronize barber shifts for branch ${id}`, error instanceof Error ? error.message : undefined);
        }
      }
    } catch (error) {
      this.logger.error('Could not synchronize scheduled barber shifts', error instanceof Error ? error.message : undefined);
    } finally {
      this.running = false;
    }
  }

  async synchronize(branchId: string) {
    const pending = await this.database.query(`SELECT 1 FROM branches br JOIN businesses b ON b.id=br.business_id
      WHERE br.id=$1 AND (
        EXISTS (SELECT 1 FROM salon_shifts sh WHERE sh.branch_id=br.id AND sh.status IN ('ACTIVE','PAUSED') AND ${shiftShouldEnd})
        OR ((${canStartShift}) AND EXISTS (SELECT 1 FROM barber_booking_settings s WHERE s.branch_id=br.id AND ${needsShift}))
      ) LIMIT 1`, [branchId]);
    if (!pending.rowCount) return;
    const changed = await this.database.transaction(async (client) => {
      await client.query('SELECT id FROM branches WHERE id=$1 FOR UPDATE', [branchId]);
      return this.synchronizeLocked(client, branchId);
    });
    if (changed) this.realtime.publish({ type: 'shift.changed', branchId });
  }

  async synchronizeLocked(client: PoolClient, branchId: string) {
    const ended = await client.query(`UPDATE salon_shifts sh
      SET status='ENDED', ended_at=GREATEST(sh.started_at, LEAST(now(),
        CASE WHEN sh.service_date<${branchLocalDate} THEN
          (sh.service_date+COALESCE((SELECT h.closes_at FROM branch_hours h WHERE h.branch_id=br.id
            AND h.day_of_week=extract(dow FROM sh.service_date)), time '23:59:59')) AT TIME ZONE br.time_zone
        ELSE now() END))
      FROM branches br JOIN businesses b ON b.id=br.business_id
      WHERE sh.branch_id=$1 AND br.id=sh.branch_id AND sh.status IN ('ACTIVE','PAUSED')
        AND ${shiftShouldEnd}`, [branchId]);
    const started = await client.query<{ id: string; barberId: string }>(`INSERT INTO salon_shifts (branch_id,barber_id,service_date)
      SELECT br.id,s.barber_id,${branchLocalDate} FROM branches br JOIN businesses b ON b.id=br.business_id
      JOIN barber_booking_settings s ON s.branch_id=br.id
      WHERE br.id=$1 AND (${canStartShift}) AND ${needsShift}
      ORDER BY s.barber_id ON CONFLICT (barber_id) WHERE status IN ('ACTIVE','PAUSED') DO NOTHING
      RETURNING id,barber_id AS "barberId"`, [branchId]);
    for (const { id, barberId } of started.rows) {
      const followers = await client.query<{ user_id: string }>('SELECT user_id FROM favourite_barbers WHERE barber_id=$1 AND branch_id=$2',
        [barberId, branchId]);
      await recordNotifications(client, followers.rows.map(({ user_id }) => user_id), 'barber-on-shift', 'shift:'+id, { branchId, barberId });
    }
    return Boolean(ended.rowCount || started.rowCount);
  }
}
