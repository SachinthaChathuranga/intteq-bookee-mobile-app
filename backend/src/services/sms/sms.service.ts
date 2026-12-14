import { Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';

export abstract class SmsService {
  abstract ensureAvailable(): void;
  abstract send(destination: string, message: string): Promise<void>;
}

@Injectable()
export class NotifyLkSmsService implements SmsService {
  private readonly logger = new Logger(NotifyLkSmsService.name);
  constructor(@Inject(ENVIRONMENT) private readonly environment: Environment) {}

  ensureAvailable() {
    if (!this.environment.sms) throw new ServiceUnavailableException('SMS delivery is unavailable');
  }

  async send(destination: string, message: string) {
    const sms = this.environment.sms;
    if (!sms) throw new ServiceUnavailableException('SMS delivery is unavailable');
    const digits = destination.replace(/\D/g, '');
    const to = digits.startsWith('94') ? digits : digits.startsWith('0') ? `94${digits.slice(1)}` : digits;
    if (!/^947\d{8}$/.test(to)) throw new Error('Invalid SMS destination number');
    const body = new URLSearchParams({
      user_id: sms.userId, api_key: sms.apiKey, sender_id: sms.senderId,
      to, message,
    });
    const response = await fetch('https://app.notify.lk/api/v1/send', {
      method: 'POST', body, signal: AbortSignal.timeout(7000),
    });
    let result: { status?: string; message?: string } | null = null;
    try {
      result = await response.json() as { status?: string; message?: string };
    } catch {
      this.logger.warn(`notify.lk returned non-JSON response (HTTP ${response.status})`);
    }
    if (!response.ok || result?.status !== 'success') {
      this.logger.warn(`notify.lk refused delivery (HTTP ${response.status}): ${result?.message ?? 'unknown'}`);
      throw new Error('SMS provider refused delivery');
    }
  }
}
