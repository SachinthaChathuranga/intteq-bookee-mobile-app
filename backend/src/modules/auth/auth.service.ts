import {
  BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, UnauthorizedException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { Database } from '../../database/database.js';
import { digestCredential, hashPassword, isValidPassword, normalizeContact, verifyPassword } from './credentials.js';
import type { BusinessInput, ResetPasswordInput, SignInInput, SignupInput } from './inputs.js';
import { OAuthService } from './oauth.service.js';
import { OtpService } from './otp.service.js';
import { AuthRateLimit } from './rate-limit.js';
import { SessionService } from './session.service.js';

interface AccountRow {
  id: string;
  password_hash: string;
}

interface ProfileRow {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  language: string;
  theme: string;
  avatarUrl: string | null;
  location_label: string | null;
  latitude: number | null;
  longitude: number | null;
}

interface WorkspaceRow {
  role: 'OWNER' | 'MANAGER' | 'BARBER' | 'RECEPTIONIST' | 'SUPER_ADMIN';
  businessId: string | null;
  branchId: string | null;
  businessName: string | null;
  businessStatus: 'PENDING' | 'PUBLISHED' | 'ON_HOLD' | 'REJECTED' | null;
  branchName: string | null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly database: Database,
    private readonly otp: OtpService,
    private readonly oauth: OAuthService,
    private readonly sessions: SessionService,
    private readonly rateLimit: AuthRateLimit,
    @Inject(ENVIRONMENT) private readonly environment: Environment,
  ) {}

  async signIn(input: SignInInput, clientIp: string) {
    return this.withVerifiedPassword(input, clientIp, (client, userId) => this.sessions.issue(client, userId, Boolean(input.rememberMe)));
  }

  async signInWeb(input: SignInInput, clientIp: string) {
    return this.withVerifiedPassword(input, clientIp, (client, userId) => this.sessions.issueWeb(client, userId, Boolean(input.rememberMe)));
  }

  async signInAdmin(input: SignInInput, clientIp: string) {
    return this.withVerifiedPassword(input, clientIp, async (client, userId) => {
      const role = await client.query("SELECT 1 FROM role_assignments WHERE user_id = $1 AND role = 'SUPER_ADMIN'", [userId]);
      if (!role.rowCount) throw new ForbiddenException();
      return this.sessions.issue(client, userId, false);
    });
  }

  private async withVerifiedPassword<T>(input: SignInInput, clientIp: string, onVerified: (client: PoolClient, id: string) => Promise<T>) {
    const phone = normalizeContact('phone', input.identifier);
    const email = normalizeContact('email', input.identifier);
    if (!phone && !email) throw new UnauthorizedException('Invalid sign-in credentials');
    const contactKey = digestCredential(this.environment.auth.codeSecret, 'ratelimit-contact', (phone ?? email)!).toString('hex');
    await this.rateLimit.hit(`password:ip:${clientIp}`, 30, 600);
    await this.rateLimit.hit(`password:target:${contactKey}`, 10, 600);
    const users = await this.database.query<AccountRow>(
      `SELECT id, password_hash FROM users WHERE registered_at IS NOT NULL
       AND ((phone = $1 AND phone_verified_at IS NOT NULL) OR (email = $2 AND email_verified_at IS NOT NULL))`, [phone, email],
    );
    const user = users.rows[0];
    if (!await verifyPassword(input.password, user?.password_hash) || !user) {
      throw new UnauthorizedException('Invalid sign-in credentials');
    }
    return this.database.transaction(async (client) => {
      // A password reset between verification and session creation invalidates this attempt.
      const current = await client.query('SELECT id FROM users WHERE id = $1 AND password_hash = $2 FOR UPDATE', [user.id, user.password_hash]);
      if (!current.rowCount) throw new UnauthorizedException('Invalid sign-in credentials');
      return onVerified(client, user.id);
    });
  }

  async signUp(input: SignupInput, clientIp: string) {
    return this.register(input, clientIp, (client, userId) => this.sessions.issue(client, userId, Boolean(input.rememberMe)));
  }

  async signUpWeb(input: SignupInput, clientIp: string) {
    if (input.role !== 'CUSTOMER') throw new ForbiddenException('Website signup creates a customer account');
    return this.register(input, clientIp, (client, userId) => this.sessions.issueWeb(client, userId, Boolean(input.rememberMe)));
  }

  private async register<T>(input: SignupInput, clientIp: string, issue: (client: PoolClient, userId: string) => Promise<T>) {
    if (!isValidPassword(input.password)) throw new BadRequestException('Enter a valid password');
    if (!input.phoneProof && !input.emailProof && !input.oauthTicket) throw new BadRequestException('A verified contact is required');
    if (input.role === 'OWNER' && !input.phoneProof) {
      throw new BadRequestException('Owner signup requires a verified phone and business details');
    }
    if (input.role === 'CUSTOMER' && (!input.location || input.business)) {
      throw new BadRequestException('Customer signup requires a location');
    }
    await this.rateLimit.hit(`signup:${clientIp}`, 15, 600);
    const password = await hashPassword(input.password);

    return this.database.transaction(async (client) => {
      const phone = input.phoneProof ? (await this.otp.consume(client, input.phoneProof, 'signup', 'phone')).destination : null;
      const identity = input.oauthTicket ? await this.oauth.consumeTicket(client, input.oauthTicket) : null;
      const email = input.emailProof ? (await this.otp.consume(client, input.emailProof, 'signup', 'email')).destination
        : identity?.verified_email ?? null;
      if (!phone && !email) throw new BadRequestException('A verified contact is required');

      const existing = phone ? await client.query<{ id: string; registered_at: Date | null }>(
        'SELECT id, registered_at FROM users WHERE phone = $1 FOR UPDATE', [phone],
      ) : email ? await client.query<{ id: string; registered_at: Date | null }>(
        'SELECT id, registered_at FROM users WHERE email = $1 FOR UPDATE', [email],
      ) : null;
      const walkIn = existing?.rows[0];
      if (walkIn?.registered_at) throw new ConflictException('Sign in to your existing account');
      if (input.role === 'OWNER' && walkIn && input.business) {
        const assigned = await client.query("SELECT 1 FROM role_assignments WHERE user_id = $1 AND role = 'OWNER' LIMIT 1",[walkIn.id]);
        if (assigned.rowCount) throw new ConflictException({ code:'OWNER_ALREADY_PROVISIONED' });
      }
      const existingLocation = input.role === 'OWNER' && walkIn && !input.business
        ? (await client.query<{ label: string; latitude: number; longitude: number }>(
          `SELECT br.address AS label,br.latitude,br.longitude FROM branches br JOIN businesses b ON b.id=br.business_id
           JOIN role_assignments r ON r.business_id=b.id AND r.role='OWNER' AND r.user_id=$1
           WHERE b.owner_id=$1 AND br.archived_at IS NULL ORDER BY br.created_at,br.id LIMIT 1`,[walkIn.id],
        )).rows[0] : undefined;
      const location = input.role === 'OWNER' ? input.business?.branches[0] ?? existingLocation : input.location;
      if (!location) throw new BadRequestException('A location or a provisioned business is required');
      const result = await (walkIn ? client.query<{ id: string }>(
        `UPDATE users SET name = $1, phone = COALESCE($2, phone), email = COALESCE($3, email), password_hash = $4,
           location_label = $5, latitude = $6, longitude = $7,
           phone_verified_at = CASE WHEN $2::text IS NOT NULL THEN now() ELSE phone_verified_at END,
           email_verified_at = CASE WHEN $3::text IS NOT NULL THEN now() ELSE email_verified_at END, registered_at = now()
         WHERE id = $8 AND registered_at IS NULL RETURNING id`,
        [input.name.trim(), phone, email, password, location.label.trim(), location.latitude, location.longitude, walkIn.id],
      ) : client.query<{ id: string }>(
        `INSERT INTO users (name, phone, email, password_hash, location_label, latitude, longitude,
           phone_verified_at, email_verified_at, registered_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7,
           CASE WHEN $2::text IS NOT NULL THEN now() ELSE NULL END,
           CASE WHEN $3::text IS NOT NULL THEN now() ELSE NULL END, now())
         ON CONFLICT DO NOTHING RETURNING id`,
        [input.name.trim(), phone, email, password, location.label.trim(), location.latitude, location.longitude],
      )).catch((error: unknown) => {
        if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23505') {
          throw new ConflictException('Sign in to your existing account');
        }
        throw error;
      });
      const userId = result.rows[0]?.id;
      if (!userId) throw new ConflictException('Sign in to your existing account');
      if (identity) await this.oauth.attach(client, userId, identity);
      if (input.role === 'OWNER' && input.business) await this.createBusiness(client, userId, input.business);
      return issue(client, userId);
    });
  }

  async linkIdentity(userId: string, ticket: string) {
    await this.database.transaction(async (client) => {
      const identity = await this.oauth.consumeTicket(client, ticket);
      await this.oauth.attach(client, userId, identity);
    });
  }

  async resetPassword(input: ResetPasswordInput, clientIp: string) {
    if (!isValidPassword(input.password)) throw new BadRequestException('Enter a valid password');
    await this.rateLimit.hit(`password:reset:${clientIp}`, 10, 600);
    const password = await hashPassword(input.password);
    const resetUserId = await this.database.transaction(async (client) => {
      const proof = await this.otp.consume(client, input.proof, 'reset');
      const column = proof.channel === 'phone' ? 'phone' : 'email';
      const result = await client.query<{ id: string }>(
        `UPDATE users SET password_hash = $2 WHERE ${column} = $1 AND ${column}_verified_at IS NOT NULL
          AND registered_at IS NOT NULL AND suspended_at IS NULL RETURNING id`, [proof.destination, password],
      );
      if (result.rows[0]) {
        await client.query('UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [result.rows[0].id]);
      }
      return result.rows[0]?.id;
    });
    if (resetUserId) this.sessions.notifyAccountSuspended(resetUserId);
  }

  async profile(userId: string) {
    const result = await this.database.query<ProfileRow>(
      `SELECT id, name, phone, email, language, theme, '/api/v1/media/' || avatar_id AS "avatarUrl", location_label, latitude, longitude
       FROM users WHERE id = $1 AND registered_at IS NOT NULL`,
      [userId],
    );
    const user = result.rows[0];
    if (!user) throw new UnauthorizedException();
    const resultWorkspaces = await this.database.query<WorkspaceRow>(
      `SELECT r.role, r.business_id AS "businessId", r.branch_id AS "branchId",
         b.name AS "businessName", b.status AS "businessStatus", br.name AS "branchName"
       FROM role_assignments r LEFT JOIN businesses b ON b.id = r.business_id
       LEFT JOIN branches br ON br.id = r.branch_id
       WHERE r.user_id = $1 AND br.archived_at IS NULL ORDER BY r.role, b.name, br.name`, [userId],
    );
    const workspaces = resultWorkspaces.rows;
    const roles = [...new Set(['CUSTOMER' as const, ...workspaces.map((workspace) => workspace.role)])];
    const { location_label, latitude, longitude, ...profile } = user;
    return {
      ...profile, roles, workspaces,
      location: location_label !== null ? { label: location_label, latitude, longitude } : null,
    };
  }

  async branchWorkspace(userId: string, branchId: string) {
    const result = await this.database.query(
      `SELECT br.id, br.business_id AS "businessId", br.name, br.address, br.latitude, br.longitude
       FROM branches br
       WHERE br.id = $1 AND br.archived_at IS NULL AND EXISTS (
         SELECT 1 FROM role_assignments r WHERE r.user_id = $2 AND (
           r.role = 'SUPER_ADMIN'
           OR (r.role = 'OWNER' AND r.business_id = br.business_id)
           OR (r.branch_id = br.id AND r.business_id = br.business_id)
         )
       )`, [branchId, userId],
    );
    if (!result.rows[0]) throw new ForbiddenException('This branch workspace is unavailable');
    return result.rows[0];
  }

  async createBusiness(client: PoolClient, userId: string, business: BusinessInput, status: 'PENDING' | 'PUBLISHED' = 'PENDING') {
    const result = await client.query<{ id: string }>(
      'INSERT INTO businesses (owner_id, name, status) VALUES ($1, $2, $3) RETURNING id', [userId, business.name.trim(), status],
    );
    const id = result.rows[0].id;
    await client.query("INSERT INTO role_assignments (user_id, role, business_id) VALUES ($1, 'OWNER', $2)", [userId, id]);
    for (const branch of business.branches) {
      await client.query(
        'INSERT INTO branches (business_id, name, address, public_area, latitude, longitude) VALUES ($1, $2, $3, $3, $4, $5)',
        [id, branch.name.trim(), branch.label.trim(), branch.latitude, branch.longitude],
      );
    }
    return id;
  }
}
