import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import { EventEmitter } from 'node:events';
import type { PoolClient } from 'pg';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { Database } from '../../database/database.js';
import { digestCredential, makeOpaqueToken } from './credentials.js';

const audience = 'bookee-api';
const accessSeconds = 900;
const refreshSeconds = 30 * 86400;

export interface SignedInUser {
  userId: string;
  sessionId: string;
}

interface SessionRow {
  id: string;
  user_id: string;
}

@Injectable()
export class SessionService {
  private readonly accountEvents = new EventEmitter();

  constructor(private readonly database: Database, @Inject(ENVIRONMENT) private readonly environment: Environment) {}

  async issue(client: PoolClient, userId: string, rememberMe: boolean) {
    await this.lockActiveAccount(client, userId);
    const refreshToken = rememberMe ? makeOpaqueToken() : null;
    const result = await client.query<SessionRow>(
      `INSERT INTO auth_sessions (user_id, refresh_digest, expires_at)
       VALUES ($1, $2, now() + make_interval(secs => $3)) RETURNING id, user_id`,
      [userId, refreshToken ? this.digest(refreshToken) : null, rememberMe ? refreshSeconds : accessSeconds],
    );
    return this.tokenResponse(result.rows[0], refreshToken);
  }

  async refresh(refreshToken: string) {
    const next = makeOpaqueToken();
    return this.database.transaction(async (client) => {
      const result = await client.query<SessionRow>(
        `UPDATE auth_sessions s SET refresh_digest = $2, expires_at = now() + make_interval(secs => $3)
         FROM users u WHERE s.user_id=u.id AND u.registered_at IS NOT NULL AND u.suspended_at IS NULL
           AND s.refresh_digest = $1 AND s.channel = 'APP' AND s.revoked_at IS NULL AND s.expires_at > now()
         RETURNING s.id, s.user_id`,
        [this.digest(refreshToken), this.digest(next), refreshSeconds],
      );
      if (!result.rows[0]) throw new UnauthorizedException('Invalid or expired refresh token');
      return this.tokenResponse(result.rows[0], next);
    });
  }

  async authorize(authorization: string | string[] | undefined): Promise<SignedInUser> {
    if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) throw new UnauthorizedException();
    const { tokenSecret, issuer } = this.environment.auth;
    const claims = await jwtVerify(authorization.slice(7), tokenSecret, {
      algorithms: ['HS256'], issuer, audience, requiredClaims: ['sub', 'exp', 'sid'],
    }).then(({ payload }) => payload).catch(() => null);
    if (!claims?.sub || typeof claims.sid !== 'string') throw new UnauthorizedException();
    const result = await this.database.query(
      `SELECT 1 FROM auth_sessions s JOIN users u ON u.id=s.user_id
       WHERE s.id=$1 AND s.user_id=$2 AND s.channel='APP' AND s.revoked_at IS NULL AND s.expires_at>now()
         AND u.registered_at IS NOT NULL AND u.suspended_at IS NULL`,
      [claims.sid, claims.sub],
    );
    if (!result.rowCount) throw new UnauthorizedException();
    return { userId: claims.sub, sessionId: claims.sid };
  }

  async logout(user: SignedInUser) {
    await this.database.query('UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND id = $2', [user.userId, user.sessionId]);
    this.accountEvents.emit('session-revoked', user.sessionId);
  }

  async issueWeb(client: PoolClient, userId: string, rememberMe: boolean) {
    await this.lockActiveAccount(client, userId);
    const token = makeOpaqueToken();
    const expiresIn = rememberMe ? refreshSeconds : 12 * 3600;
    const result = await client.query(
      `INSERT INTO auth_sessions (user_id, refresh_digest, expires_at, channel)
       SELECT $1, $2, now() + make_interval(secs => $3), 'WEB'
       WHERE NOT EXISTS (SELECT 1 FROM role_assignments WHERE user_id = $1 AND role = 'SUPER_ADMIN')
       RETURNING id`, [userId, this.webDigest(token), expiresIn],
    );
    if (!result.rowCount) throw new ForbiddenException({ code: 'WEB_ACCOUNT_FORBIDDEN', message: 'This account cannot sign in on the website' });
    return { cookieToken: token, maxAge: rememberMe ? expiresIn : undefined, userId };
  }

  async authorizeWeb(token: string | undefined): Promise<SignedInUser> {
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw new UnauthorizedException();
    const result = await this.database.query<SessionRow>(
      `SELECT s.id, s.user_id FROM auth_sessions s JOIN users u ON u.id = s.user_id
       WHERE s.refresh_digest = $1 AND s.channel = 'WEB' AND s.expires_at > now() AND s.revoked_at IS NULL
         AND u.registered_at IS NOT NULL AND u.suspended_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM role_assignments r WHERE r.user_id = s.user_id AND r.role = 'SUPER_ADMIN')`,
      [this.webDigest(token)],
    );
    const session = result.rows[0];
    if (!session) throw new UnauthorizedException();
    return { userId: session.user_id, sessionId: session.id };
  }

  onAccountSuspended(callback: (userId: string) => void) {
    this.accountEvents.on('suspended', callback);
    return () => this.accountEvents.off('suspended', callback);
  }

  onSessionRevoked(callback: (sessionId: string) => void) {
    this.accountEvents.on('session-revoked', callback);
    return () => this.accountEvents.off('session-revoked', callback);
  }

  notifyAccountSuspended(userId: string) {
    this.accountEvents.emit('suspended', userId);
  }

  private async lockActiveAccount(client: PoolClient, userId: string) {
    const account = await client.query(
      'SELECT id FROM users WHERE id=$1 AND registered_at IS NOT NULL AND suspended_at IS NULL FOR UPDATE', [userId],
    );
    if (!account.rowCount) throw new UnauthorizedException();
  }

  private webDigest(token: string) {
    return digestCredential(this.environment.auth.codeSecret, 'web-session', token);
  }

  private digest(token: string) {
    return digestCredential(this.environment.auth.codeSecret, 'session-refresh', token);
  }

  private async tokenResponse(session: SessionRow, refreshToken: string | null) {
    const { issuer, tokenSecret } = this.environment.auth;
    const accessToken = await new SignJWT({ sid: session.id })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(session.user_id)
      .setIssuer(issuer)
      .setAudience(audience)
      .setIssuedAt()
      .setExpirationTime(`${accessSeconds}s`)
      .sign(tokenSecret);
    return { accessToken, refreshToken, expiresIn: accessSeconds, tokenType: 'Bearer' as const };
  }
}
