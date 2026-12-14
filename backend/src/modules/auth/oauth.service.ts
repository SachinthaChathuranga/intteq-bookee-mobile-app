import { ConflictException, Inject, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { JWTPayload, JWTVerifyGetKey } from 'jose';
import type { PoolClient } from 'pg';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { Database } from '../../database/database.js';
import { digestCredential, makeOpaqueToken, normalizeContact } from './credentials.js';
import type { AuthProvider, OAuthExchangeInput } from './inputs.js';
import { AuthRateLimit } from './rate-limit.js';
import { SessionService } from './session.service.js';

const issuers = {
  google: ['https://accounts.google.com', 'accounts.google.com'],
  apple: 'https://appleid.apple.com',
};

export const PROVIDER_KEYS = Symbol('ProviderKeys');
type ProviderKeys = Record<AuthProvider, JWTVerifyGetKey>;
export function createProviderKeys(): ProviderKeys {
  return {
    google: createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), { timeoutDuration: 5000 }),
    apple: createRemoteJWKSet(new URL('https://appleid.apple.com/auth/keys'), { timeoutDuration: 5000 }),
  };
}

interface VerifiedIdentity {
  provider: AuthProvider;
  subject: string;
  verified_email: string | null;
}

@Injectable()
export class OAuthService {
  constructor(
    private readonly database: Database,
    private readonly sessions: SessionService,
    private readonly rateLimit: AuthRateLimit,
    @Inject(ENVIRONMENT) private readonly environment: Environment,
    @Inject(PROVIDER_KEYS) private readonly providerKeys: ProviderKeys,
  ) {}

  async challenge(provider: AuthProvider, clientIp: string) {
    this.audiences(provider);
    await this.rateLimit.hit(`oauth:challenge:${clientIp}`, 30, 600);
    const nonce = makeOpaqueToken();
    const result = await this.database.query<{ id: string }>(
      `INSERT INTO auth_oauth_challenges (provider, nonce_digest, expires_at)
       VALUES ($1, $2, now() + interval '10 minutes') RETURNING id`,
      [provider, this.digest('oauth-nonce', nonce)],
    );
    return { challengeId: result.rows[0].id, nonce, expiresIn: 600 };
  }

  async exchange(input: OAuthExchangeInput, clientIp: string) {
    const audiences = this.audiences(input.provider);
    await this.rateLimit.hit(`oauth:exchange:${clientIp}`, 30, 600);
    const found = await this.database.query<{ nonce_digest: Buffer }>(
      `SELECT nonce_digest FROM auth_oauth_challenges
       WHERE id = $1 AND provider = $2 AND consumed_at IS NULL AND expires_at > now()`,
      [input.challengeId, input.provider],
    );
    const challenge = found.rows[0];
    if (!challenge) throw new UnauthorizedException('Invalid or expired sign-in challenge');
    const claims = await jwtVerify(input.idToken, this.providerKeys[input.provider], {
      algorithms: ['RS256'], issuer: issuers[input.provider], audience: audiences,
      requiredClaims: ['sub', 'iat', 'exp', 'nonce'], maxTokenAge: '15 minutes', clockTolerance: 5,
    }).then(({ payload }) => payload).catch(() => null);
    if (!claims?.sub || claims.sub.length > 255 || typeof claims.nonce !== 'string' ||
      !timingSafeEqual(challenge.nonce_digest, this.digest('oauth-nonce', claims.nonce))) {
      throw new UnauthorizedException('Invalid provider identity token');
    }
    const subject = claims.sub;

    return this.database.transaction(async (client) => {
      const accepted = await client.query(
        `UPDATE auth_oauth_challenges SET consumed_at = now()
         WHERE id = $1 AND consumed_at IS NULL AND expires_at > now() RETURNING id`, [input.challengeId],
      );
      if (!accepted.rowCount) throw new UnauthorizedException('Invalid or expired sign-in challenge');
      const linked = await client.query<{ user_id: string }>(
        `SELECT i.user_id FROM auth_identities i JOIN users u ON u.id = i.user_id
         WHERE i.provider = $1 AND i.subject = $2 AND u.registered_at IS NOT NULL`,
        [input.provider, subject],
      );
      if (linked.rows[0]) {
        return { status: 'SIGNED_IN' as const, ...(await this.sessions.issue(client, linked.rows[0].user_id, Boolean(input.rememberMe))) };
      }

      const verifiedEmail = this.verifiedEmail(input.provider, claims);
      const existing = verifiedEmail ? await client.query(
        'SELECT 1 FROM users WHERE email = $1 AND registered_at IS NOT NULL', [verifiedEmail],
      ) : null;
      const ticket = makeOpaqueToken();
      await client.query(
        `INSERT INTO auth_oauth_tickets (digest, provider, subject, verified_email, expires_at)
         VALUES ($1, $2, $3, $4, now() + interval '15 minutes')`,
        [this.digest('oauth-ticket', ticket), input.provider, subject, verifiedEmail],
      );
      return {
        status: existing?.rowCount ? 'LINK_REQUIRED' as const : 'ONBOARDING_REQUIRED' as const,
        oauthTicket: ticket, verifiedEmail, expiresIn: 900,
      };
    });
  }

  async consumeTicket(client: PoolClient, ticket: string): Promise<VerifiedIdentity> {
    const result = await client.query<VerifiedIdentity>(
      `UPDATE auth_oauth_tickets SET consumed_at = now()
       WHERE digest = $1 AND consumed_at IS NULL AND expires_at > now()
       RETURNING provider, subject, verified_email`,
      [this.digest('oauth-ticket', ticket)],
    );
    if (!result.rows[0]) throw new UnauthorizedException('Invalid or expired provider ticket');
    return result.rows[0];
  }

  async attach(client: PoolClient, userId: string, identity: VerifiedIdentity) {
    const result = await client.query(
      `INSERT INTO auth_identities (provider, subject, user_id) VALUES ($1, $2, $3)
       ON CONFLICT DO NOTHING RETURNING user_id`, [identity.provider, identity.subject, userId],
    );
    if (!result.rowCount) throw new ConflictException('This provider identity or sign-in method is already linked');
  }

  private audiences(provider: AuthProvider) {
    const list = provider === 'google' ? this.environment.auth.googleAudiences : this.environment.auth.appleAudiences;
    if (!list.length) throw new ServiceUnavailableException('This sign-in provider is not configured');
    return list;
  }

  private verifiedEmail(provider: AuthProvider, claims: JWTPayload) {
    if (typeof claims.email !== 'string' || (claims.email_verified !== true && claims.email_verified !== 'true')) return null;
    const email = normalizeContact('email', claims.email);
    if (!email) return null;
    // Google is authoritative for Gmail and verified Workspace domains. Other mailboxes require their own OTP.
    if (provider === 'google' && !email.endsWith('@gmail.com') && !email.endsWith('@googlemail.com') && !claims.hd) return null;
    return email;
  }

  private digest(purpose: string, value: string) {
    return digestCredential(this.environment.auth.codeSecret, purpose, value);
  }
}
