import { Controller, Get, Module, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Database, DatabaseModule } from './database/database.js';
import { AuthController, WorkspaceController } from './modules/auth/auth.controller.js';
import { AuthGuard } from './modules/auth/auth.guard.js';
import { AuthService } from './modules/auth/auth.service.js';
import { createProviderKeys, OAuthService, PROVIDER_KEYS } from './modules/auth/oauth.service.js';
import { OtpService } from './modules/auth/otp.service.js';
import { AuthRateLimit } from './modules/auth/rate-limit.js';
import { SessionService } from './modules/auth/session.service.js';
import { NotifyLkSmsService, SmsService } from './services/sms/sms.service.js';

@ApiTags('Health')
@Controller('health')
class HealthController {
  constructor(private readonly database: Database) {}

  @Get('live')
  @ApiOperation({ summary: 'Check whether the API is running' })
  liveness() {
    return { status: 'ok' };
  }

  @Get()
  @ApiOperation({ summary: 'Check API and PostgreSQL readiness' })
  async readiness() {
    try {
      const result = await this.database.query<{ ready: boolean }>(
        "SELECT to_regclass('auth_sessions') IS NOT NULL AND to_regclass('role_assignments') IS NOT NULL AS ready",
      );
      if (!result.rows[0]?.ready) throw new Error('Foundation tables are missing');
      return { status: 'ok' };
    } catch {
      throw new ServiceUnavailableException('PostgreSQL is unavailable or the foundation migration is pending');
    }
  }
}

@Module({
  imports: [DatabaseModule],
  controllers: [HealthController, AuthController, WorkspaceController],
  providers: [AuthGuard, AuthService, SessionService, OAuthService, OtpService, AuthRateLimit,
    { provide: PROVIDER_KEYS, useFactory: createProviderKeys },
    { provide: SmsService, useClass: NotifyLkSmsService }],
})
export class AppModule {}
