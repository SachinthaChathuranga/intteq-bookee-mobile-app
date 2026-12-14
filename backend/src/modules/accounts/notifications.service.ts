import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type { OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { Database } from '../../database/database.js';

type Language = 'en'|'si'|'ta';
type Kind = 'booking-request'|'booking-approved'|'booking-suggested'|'booking-rejected'|'booking-cancelled'|'booking-reminder'|
  'booking-shifted'|'queue-called'|'queue-up-next'|'queue-reassigned'|'queue-cancel-request'|'barber-on-shift'|'visit-completed';

const text: Record<Kind,Record<Language,string>> = {
  'booking-request': { en:'A new booking is waiting for review.',si:'අලුත් වෙන් කිරීමක් සමාලෝචනයට ඇත.',ta:'புதிய முன்பதிவு பரிசீலனைக்காக உள்ளது.' },
  'booking-approved': { en:'Your appointment is confirmed.',si:'ඔබේ වෙන් කිරීම තහවුරු විය.',ta:'உங்கள் முன்பதிவு உறுதி செய்யப்பட்டது.' },
  'booking-suggested': { en:'The salon suggested a different time for your appointment.',si:'ඔබේ වෙන් කිරීමට සැලෝනය වෙනත් වේලාවක් යෝජනා කළා.',ta:'உங்கள் முன்பதிவுக்கு நிலையம் வேறு நேரத்தைப் பரிந்துரைத்தது.' },
  'booking-rejected': { en:'The salon could not accept your appointment.',si:'ඔබේ වෙන් කිරීම භාරගැනීමට සැලෝනයට නොහැකි විය.',ta:'உங்கள் முன்பதிவை நிலையத்தால் ஏற்க முடியவில்லை.' },
  'booking-cancelled': { en:'An appointment was cancelled.',si:'වෙන් කිරීමක් අවලංගු විය.',ta:'ஒரு முன்பதிவு ரத்து செய்யப்பட்டது.' },
  'booking-reminder': { en:'Your appointment is within the next hour.',si:'ඔබේ වෙන් කිරීම ඉදිරි පැය තුළයි.',ta:'உங்கள் முன்பதிவு அடுத்த ஒரு மணிநேரத்திற்குள் உள்ளது.' },
  'booking-shifted': { en:'The salon adjusted your appointment time.',si:'සැලෝනය ඔබේ වෙන් කිරීමේ වේලාව වෙනස් කළා.',ta:'நிலையம் உங்கள் முன்பதிவு நேரத்தை மாற்றியது.' },
  'queue-called': { en:'You are next. Please make your way to the salon.',si:'ඊළඟ වාරය ඔබේය. කරුණාකර සැලෝනයට පැමිණෙන්න.',ta:'அடுத்த முறை உங்களுடையது. நிலையத்திற்கு வரவும்.' },
  'queue-up-next': { en:'Your turn is coming up.',si:'ඔබේ වාරය ළඟයි.',ta:'உங்கள் முறை நெருங்குகிறது.' },
  'queue-reassigned': { en:'The salon assigned another barber for your visit.',si:'ඔබේ වාරයට වෙනත් ශිල්පියෙකු යොදවා ඇත.',ta:'உங்கள் வருகைக்கு வேறு சிகையலங்கார நிபுணர் நியமிக்கப்பட்டுள்ளார்.' },
  'queue-cancel-request': { en:'Please leave the queue or choose another barber.',si:'පෝලිමෙන් ඉවත් වන්න හෝ වෙනත් ශිල්පියෙකු තෝරන්න.',ta:'வரிசையிலிருந்து வெளியேறவும் அல்லது வேறு நிபுணரைத் தேர்ந்தெடுக்கவும்.' },
  'barber-on-shift': { en:'A barber you saved is now on shift.',si:'ඔබ ප්‍රිය කරන ශිල්පියෙකු දැන් සේවයේ සිටී.',ta:'நீங்கள் சேமித்த நிபுணர் தற்போது பணியில் உள்ளார்.' },
  'visit-completed': { en:'Your visit is complete. You can leave a review.',si:'ඔබේ සේවාව අවසන්. ඔබේ අදහස සටහන් කරන්න.',ta:'உங்கள் சேவை முடிந்தது. நீங்கள் மதிப்புரை அளிக்கலாம்.' },
};

interface Delivery {
  notification_id:string;
  device_id:string;
  token:string;
  kind:Kind;
  language:Language;
  payload:Record<string,unknown>;
}

interface ExpoResult {
  status:'ok'|'error';
  id?:string;
  details?:{ error?:string };
}

export async function recordNotifications(client:PoolClient,userIds:readonly string[],kind:Kind,eventKey:string,payload:Record<string,unknown>) {
  if (!userIds.length) return;
  await client.query(`WITH added AS (
      INSERT INTO app_notifications (user_id,event_key,kind,payload)
      SELECT DISTINCT u.id,$2::text,$3::text,$4::jsonb FROM users u
      WHERE u.id=ANY($1::uuid[]) AND u.registered_at IS NOT NULL AND u.suspended_at IS NULL
      ON CONFLICT (user_id,event_key) DO NOTHING RETURNING id,user_id
    ) INSERT INTO app_push_deliveries (notification_id,device_id)
      SELECT n.id,d.id FROM added n JOIN user_push_devices d ON d.user_id=n.user_id`,
  [userIds,eventKey,kind,payload]);
}

@Injectable()
export class NotificationsService implements OnApplicationBootstrap,OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private timer?: NodeJS.Timeout;
  private running = false;
  private inFlight?: Promise<void>;

  constructor(private readonly database:Database,@Inject(ENVIRONMENT) private readonly env:Environment) {}

  onApplicationBootstrap() {
    if (!this.env.push.enabled) return;
    this.timer = setInterval(() => void this.tick(),15_000);
    this.timer.unref();
  }

  async onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    if (this.inFlight) await this.inFlight.catch(() => {});
  }

  async register(userId:string, token:string, platform:'android'|'ios') {
    return (await this.database.transaction(async (client) => {
      // Delete old deliveries before transferring a device to a different signed-in user.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))',[token]);
      await client.query('DELETE FROM user_push_devices WHERE token=$1 AND user_id<>$2',[token,userId]);
      return client.query(`INSERT INTO user_push_devices (user_id,token,platform) VALUES ($1,$2,$3)
        ON CONFLICT (token) DO UPDATE SET platform=EXCLUDED.platform,updated_at=now() RETURNING id`,[userId,token,platform]);
    })).rows[0];
  }

  async remove(userId:string,id:string) {
    await this.database.query('DELETE FROM user_push_devices WHERE id=$1 AND user_id=$2',[id,userId]);
  }

  async inbox(userId:string) {
    return (await this.database.query(`SELECT id,kind,payload,created_at AS "createdAt",read_at AS "readAt"
      FROM app_notifications WHERE user_id=$1 ORDER BY created_at DESC,id LIMIT 100`,[userId])).rows;
  }

  async markRead(userId:string,id:string) {
    const result = await this.database.query('UPDATE app_notifications SET read_at=COALESCE(read_at,now()) WHERE user_id=$1 AND id=$2',[userId,id]);
    if (!result.rowCount) throw new NotFoundException();
  }

  private async tick() {
    if (this.running) return;
    this.running = true;
    const run = (async () => {
      try {
        await this.scheduleReminders();
        await this.send();
        await this.receipts();
      } catch (error) {
        this.logger.warn(`Push queue could not be processed: ${error instanceof Error ? error.message : 'unknown error'}`);
      } finally {
        this.running = false;
        this.inFlight = undefined;
      }
    })();
    this.inFlight = run;
    await run;
  }

  private async scheduleReminders() {
    await this.database.query(`WITH added AS (
      INSERT INTO app_notifications (user_id,event_key,kind,payload)
      SELECT a.customer_id,'reminder:'||a.id||':'||extract(epoch from a.start_at),
        'booking-reminder',jsonb_build_object('bookingId',a.id,'branchId',a.branch_id)
      FROM appointments a JOIN users u ON u.id=a.customer_id WHERE u.registered_at IS NOT NULL AND u.suspended_at IS NULL
        AND a.status='APPROVED' AND a.start_at > now() AND a.start_at <= now()+interval '1 hour'
      ON CONFLICT (user_id,event_key) DO NOTHING RETURNING id,user_id
    ) INSERT INTO app_push_deliveries (notification_id,device_id)
      SELECT n.id,d.id FROM added n JOIN user_push_devices d ON d.user_id=n.user_id`);
  }

  private async send() {
    await this.database.query(`UPDATE app_push_deliveries p SET finished_at=now(),transport_status='EXPIRED'
      FROM app_notifications n WHERE n.id=p.notification_id AND p.ticket_id IS NULL AND p.finished_at IS NULL
        AND (n.created_at < now()-interval '20 minutes' OR p.attempts >= 6)`);
    const delivery = await this.database.query<Delivery>(`WITH picked AS (
      SELECT notification_id,device_id FROM app_push_deliveries WHERE finished_at IS NULL AND ticket_id IS NULL AND next_attempt_at<=now()
      ORDER BY next_attempt_at LIMIT 50 FOR UPDATE SKIP LOCKED
    ), claimed AS (
      UPDATE app_push_deliveries p SET next_attempt_at=now()+ interval '30 seconds' * least(power(2,p.attempts),16),attempts=p.attempts+1
      FROM picked x WHERE p.notification_id=x.notification_id AND p.device_id=x.device_id
      RETURNING p.notification_id,p.device_id
    ) SELECT x.notification_id,x.device_id,d.token,n.kind,n.payload,u.language
      FROM claimed x JOIN app_notifications n ON n.id=x.notification_id JOIN user_push_devices d ON d.id=x.device_id
      JOIN users u ON u.id=n.user_id WHERE d.user_id=n.user_id AND u.suspended_at IS NULL`);
    if (!delivery.rowCount) return;
    const response = await this.expo<{ data:ExpoResult[] }>('send',delivery.rows.map((row) => ({
      to:row.token,title:this.env.appName,body:text[row.kind]?.[row.language] ?? text[row.kind]?.en ?? this.env.appName,sound:'default',
      data:{ type:row.kind,notificationId:row.notification_id,...row.payload },
    })));
    for (const [index,row] of delivery.rows.entries()) {
      const result = response.data[index];
      if (result?.status === 'ok' && result.id) {
        await this.database.query(`UPDATE app_push_deliveries SET ticket_id=$3,receipt_due_at=now()+interval '15 minutes'
          WHERE notification_id=$1 AND device_id=$2`,[row.notification_id,row.device_id,result.id]);
      } else if (result?.details?.error && result.details.error !== 'MessageRateExceeded') {
        await this.finish(row.notification_id,row.device_id,result);
      }
    }
  }

  private async receipts() {
    const claimed = await this.database.query<{ notification_id:string; device_id:string; ticket_id:string }>(`WITH picked AS (
      SELECT notification_id,device_id FROM app_push_deliveries WHERE finished_at IS NULL AND receipt_due_at<=now()
      ORDER BY receipt_due_at LIMIT 100 FOR UPDATE SKIP LOCKED
    ) UPDATE app_push_deliveries p SET receipt_due_at=now()+interval '15 minutes' FROM picked x
      WHERE p.notification_id=x.notification_id AND p.device_id=x.device_id RETURNING p.notification_id,p.device_id,p.ticket_id`);
    if (!claimed.rowCount) return;
    const response = await this.expo<{ data:Record<string,ExpoResult> }>('getReceipts',{ ids:claimed.rows.map((row) => row.ticket_id) });
    for (const row of claimed.rows) {
      const receipt = response.data[row.ticket_id];
      if (receipt) await this.finish(row.notification_id,row.device_id,receipt);
    }
    await this.database.query(`UPDATE app_push_deliveries p SET finished_at=now(),transport_status='RECEIPT_EXPIRED'
      FROM app_notifications n WHERE n.id=p.notification_id AND p.finished_at IS NULL AND p.ticket_id IS NOT NULL
        AND n.created_at<now()-interval '24 hours'`);
  }

  private async finish(notificationId:string,deviceId:string,result:ExpoResult) {
    const error = result.details?.error;
    if (error === 'DeviceNotRegistered') await this.database.query('DELETE FROM user_push_devices WHERE id=$1',[deviceId]);
    else await this.database.query(`UPDATE app_push_deliveries SET finished_at=now(),transport_status=$3
      WHERE notification_id=$1 AND device_id=$2`,[notificationId,deviceId,error ?? result.status]);
  }

  private async expo<T>(path:'send'|'getReceipts',body:unknown):Promise<T> {
    const token = this.env.push.accessToken;
    const response = await fetch('https://exp.host/--/api/v2/push/'+path,{ method:'POST',
      headers:{ 'Content-Type':'application/json',...(token ? { Authorization:'Bearer '+token } : {}) },
      body:JSON.stringify(body),signal:AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error('Expo delivery unavailable');
    return await response.json() as T;
  }
}
