import { HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { Database } from '../../database/database.js';
import { digestCredential } from './credentials.js';

@Injectable()
export class AuthRateLimit {
  constructor(
    private readonly database: Database,
    @Inject(ENVIRONMENT) private readonly environment: Environment,
  ) {}

  async hit(key: string, limit: number, windowSeconds: number) {
    const result = await this.database.query(
      `INSERT INTO auth_rate_limits (key, window_started_at, request_count)
       VALUES ($1, now(), 1)
       ON CONFLICT (key) DO UPDATE SET
         window_started_at = CASE WHEN auth_rate_limits.window_started_at <= now() - make_interval(secs => $3)
           THEN now() ELSE auth_rate_limits.window_started_at END,
         request_count = CASE WHEN auth_rate_limits.window_started_at <= now() - make_interval(secs => $3)
           THEN 1 ELSE auth_rate_limits.request_count + 1 END
       WHERE auth_rate_limits.window_started_at <= now() - make_interval(secs => $3)
         OR auth_rate_limits.request_count < $2
       RETURNING key`, [digestCredential(this.environment.auth.codeSecret, 'ratelimit-key', key).toString('hex'), limit, windowSeconds],
    );
    if (!result.rowCount) {
      throw new HttpException({ code: 'AUTH_RATE_LIMITED', message: 'Try again later' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }
}
