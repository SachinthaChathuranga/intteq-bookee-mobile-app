import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { Database } from '../../database/database.js';
import { AuthService } from '../auth/auth.service.js';
import { normalizeContact } from '../auth/credentials.js';
import type { BusinessInput } from '../auth/inputs.js';

type Status = 'PENDING'|'PUBLISHED'|'ON_HOLD'|'REJECTED';
type Action = 'accept'|'hold'|'resume'|'reject';
interface Business { id:string; name:string; status:Status; held_from_status:'PENDING'|'PUBLISHED'|null }

@Injectable()
export class AdminSalonService {
  constructor(private readonly database:Database,private readonly auth:AuthService) {}

  async list(status?:Status) {
    return (await this.database.query(`SELECT b.id,b.name,b.status,b.held_from_status AS "heldFromStatus",b.created_at AS "createdAt",
      json_build_object('id',u.id,'name',u.name,'phone',u.phone) AS owner,
      COALESCE((SELECT json_agg(json_build_object('id',br.id,'name',br.name,'address',br.address,'latitude',br.latitude,'longitude',br.longitude)
         ORDER BY br.name,br.id) FROM branches br WHERE br.business_id=b.id AND br.archived_at IS NULL),'[]') AS branches
      FROM businesses b JOIN users u ON u.id=b.owner_id WHERE ($1::text IS NULL OR b.status=$1)
      ORDER BY b.created_at DESC,b.id`,[status ?? null])).rows;
  }

  async create(actorId:string,ownerName:string,ownerPhone:string,input:BusinessInput) {
    const phone = normalizeContact('phone',ownerPhone);
    if (!phone) throw new BadRequestException({ code:'INVALID_OWNER_PHONE' });
    return this.database.transaction(async (client) => {
      const owner = (await client.query<{ id:string; suspended_at:Date|null }>(`INSERT INTO users (name,phone) VALUES ($1,$2)
        ON CONFLICT (phone) DO UPDATE SET name = CASE WHEN users.registered_at IS NULL THEN EXCLUDED.name ELSE users.name END
        RETURNING id, suspended_at`,[ownerName.trim(),phone])).rows[0];
      if (owner.suspended_at) throw new ConflictException({ code:'ACCOUNT_UNAVAILABLE' });
      const id = await this.auth.createBusiness(client,owner.id,input,'PUBLISHED');
      const business = await this.lock(client,id);
      await this.log(client,actorId,id,'create',null,business);
      return business;
    });
  }

  async decision(actorId:string,id:string,action:Action) {
    return this.database.transaction(async (client) => {
      const before = await this.lock(client,id);
      const state = before.status;
      const next = action === 'accept' && (state === 'PENDING' || before.held_from_status === 'PENDING') ? 'PUBLISHED'
        : action === 'reject' && (state === 'PENDING' || before.held_from_status === 'PENDING') ? 'REJECTED'
        : action === 'hold' && (state === 'PENDING' || state === 'PUBLISHED') ? 'ON_HOLD'
        : action === 'resume' && state === 'ON_HOLD' ? before.held_from_status : null;
      if (!next) throw new ConflictException({ code:'SALON_STATUS_CHANGE_UNAVAILABLE' });
      await client.query('SELECT id FROM branches WHERE business_id=$1 ORDER BY id FOR UPDATE',[id]);
      const updated = (await client.query<Business>(`UPDATE businesses SET status=$2,held_from_status=$3
        WHERE id=$1 RETURNING id,name,status,held_from_status`,[id,next,next === 'ON_HOLD' ? state : null])).rows[0];
      await this.log(client,actorId,id,action,before,updated);
      return updated;
    });
  }

  async rename(actorId:string,id:string,name:string) {
    return this.database.transaction(async (client) => {
      const before = await this.lock(client,id);
      const updated = (await client.query<Business>('UPDATE businesses SET name=$2 WHERE id=$1 RETURNING id,name,status,held_from_status',
        [id,name.trim()])).rows[0];
      await this.log(client,actorId,id,'rename',before,updated);
      return updated;
    });
  }

  private async lock(client:PoolClient,id:string) {
    const row = (await client.query<Business>('SELECT id,name,status,held_from_status FROM businesses WHERE id=$1 FOR UPDATE',[id])).rows[0];
    if (!row) throw new NotFoundException({ code:'SALON_UNAVAILABLE' });
    return row;
  }

  private async log(client:PoolClient,actorId:string,id:string,action:Action|'create'|'rename', before:Business|null, after:Business) {
    await client.query(`INSERT INTO salon_publication_events (business_id,actor_id,action,previous_status,new_status,previous_name,new_name)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`,[id,actorId,action,before?.status ?? null,after.status,before?.name ?? null,after.name]);
  }
}
