import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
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
  constructor(private readonly database: Database, @Inject(ENVIRONMENT) private readonly environment: Environment) {}

  async issue(client: PoolClient, userId: string, rememberMe: boolean) {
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
        `UPDATE auth_sessions SET refresh_digest = $2, expires_at = now() + make_interval(secs => $3)
         WHERE refresh_digest = $1 AND revoked_at IS NULL AND expires_at > now() RETURNING id, user_id`,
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
      `SELECT 1 FROM auth_sessions WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL AND expires_at > now()`,
      [claims.sid, claims.sub],
    );
    if (!result.rowCount) throw new UnauthorizedException();
    return { userId: claims.sub, sessionId: claims.sid };
  }

  async logout(user: SignedInUser) {
    await this.database.query('UPDATE auth_sessions SET revoked_at = now() WHERE user_id = $1 AND id = $2', [user.userId, user.sessionId]);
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
