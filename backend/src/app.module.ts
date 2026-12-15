import { Controller, Get, Logger, Module, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Database, DatabaseModule } from './database/database.js';
import { AdminAccountDeletionController, SuperAdminGuard } from './modules/accounts/admin-account-deletion.controller.js';
import { AdminAccountController } from './modules/accounts/admin-account.controller.js';
import { AdminAccountService } from './modules/accounts/admin-account.service.js';
import { AccountDeletionService } from './modules/accounts/account-deletion.service.js';
import { MediaController, MobileProfileController } from './modules/accounts/mobile-profile.controller.js';
import { AccountProfileService } from './modules/accounts/mobile-profile.service.js';
import { AuthController, WorkspaceController } from './modules/auth/auth.controller.js';
import { AuthGuard } from './modules/auth/auth.guard.js';
import { AuthService } from './modules/auth/auth.service.js';
import { createProviderKeys, OAuthService, PROVIDER_KEYS } from './modules/auth/oauth.service.js';
import { OtpService } from './modules/auth/otp.service.js';
import { AuthRateLimit } from './modules/auth/rate-limit.js';
import { SessionService } from './modules/auth/session.service.js';
import { AppointmentController } from './modules/salon/appointment.controller.js';
import { BookingService } from './modules/salon/booking.service.js';
import { CustomerCatalogService } from './modules/salon/customer-catalog.service.js';
import { MobileCustomerController } from './modules/salon/mobile-customer.controller.js';
import { OwnerCatalogController } from './modules/salon/owner-catalog.controller.js';
import { OwnerCatalogService } from './modules/salon/owner-catalog.service.js';
import { StaffInvitationController, StaffMembershipController, TeamController } from './modules/salon/team.controller.js';
import { TeamService } from './modules/salon/team.service.js';
import { CustomerQueueController, StaffQueueController } from './modules/salon/queue.controller.js';
import { QueueService } from './modules/salon/queue.service.js';
import { AutomaticShifts } from './modules/salon/automatic-shifts.service.js';
import { SalonRealtime } from './modules/salon/realtime.service.js';
import { SalonRealtimeLifecycle } from './modules/salon/realtime.lifecycle.js';
import { CashierController, OwnerReportsController, PayrollController } from './modules/salon/finance.controller.js';
import { CashierService } from './modules/salon/cashier.service.js';
import { PayrollService } from './modules/salon/payroll.service.js';
import { AdminSalonController } from './modules/salon/admin-salon.controller.js';
import { AdminSalonService } from './modules/salon/admin-salon.service.js';
import { CustomerNotesController, VisitProfileController } from './modules/salon/visit-profile.controller.js';
import { VisitProfileService } from './modules/salon/visit-profile.service.js';
import { NotificationsController } from './modules/accounts/notifications.controller.js';
import { NotificationsService } from './modules/accounts/notifications.service.js';
import { CustomerWebController } from './modules/web/web.controller.js';
import { WebOriginGuard, WebSessionGuard } from './modules/web/web.guard.js';
import { WebProfileService } from './modules/web/web-profile.service.js';
import { NotifyLkSmsService, SmsService } from './services/sms/sms.service.js';
import { MediaStorageService } from './services/storage/media-storage.service.js';

@ApiTags('Health')
@Controller('health')
class HealthController {
  private readonly logger = new Logger(HealthController.name);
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
        `SELECT to_regclass('auth_sessions') IS NOT NULL AND to_regclass('role_assignments') IS NOT NULL
           AND to_regclass('appointments') IS NOT NULL AND to_regclass('account_deletion_review_queue_idx') IS NOT NULL
           AND to_regclass('media_assets') IS NOT NULL
           AND EXISTS (SELECT 1 FROM schema_migrations WHERE name = '023_media_blob_storage.sql') AS ready`,
      );
      if (!result.rows[0]?.ready) throw new Error('Required tables or latest migration are missing');
      return { status: 'ok' };
    } catch (error) {
      this.logger.warn(`Readiness check failed: ${error instanceof Error ? error.message : 'unknown error'}`);
      throw new ServiceUnavailableException('PostgreSQL is unavailable or database migrations are pending');
    }
  }
}

@Module({
  imports: [DatabaseModule],
  controllers: [HealthController, AuthController, WorkspaceController, CustomerWebController, AppointmentController,
    AdminAccountController, AdminAccountDeletionController, MobileProfileController, MediaController, MobileCustomerController, OwnerCatalogController, TeamController, StaffInvitationController, StaffMembershipController, StaffQueueController, CustomerQueueController, CashierController, PayrollController, OwnerReportsController, AdminSalonController, VisitProfileController, CustomerNotesController, NotificationsController],
  providers: [AuthGuard, AuthService, SessionService, OAuthService, OtpService, AuthRateLimit,
    BookingService, CustomerCatalogService, WebProfileService, WebOriginGuard, WebSessionGuard,
    AdminAccountService, AccountDeletionService, SuperAdminGuard, AccountProfileService, OwnerCatalogService, TeamService, QueueService, AutomaticShifts, SalonRealtime, SalonRealtimeLifecycle, CashierService, PayrollService, AdminSalonService, VisitProfileService, NotificationsService,
    { provide: PROVIDER_KEYS, useFactory: createProviderKeys },
    { provide: SmsService, useClass: NotifyLkSmsService },
    MediaStorageService],
})
export class AppModule {}
