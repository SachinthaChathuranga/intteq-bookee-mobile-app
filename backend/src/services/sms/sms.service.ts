import { Inject, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';

export abstract class SmsService {
  abstract ensureAvailable(): void;
  abstract send(destination: string, message: string): Promise<void>;
}

@Injectable()
export class NotifyLkSmsService implements SmsService {
  constructor(@Inject(ENVIRONMENT) private readonly environment: Environment) {}

  ensureAvailable() {
    if (!this.environment.sms) throw new ServiceUnavailableException('SMS delivery is unavailable');
  }

  async send(destination: string, message: string) {
    const sms = this.environment.sms;
    if (!sms) throw new ServiceUnavailableException('SMS delivery is unavailable');
    const body = new URLSearchParams({
      user_id: sms.userId, api_key: sms.apiKey, sender_id: sms.senderId,
      to: destination.slice(1), message,
    });
    const response = await fetch('https://app.notify.lk/api/v1/send', {
      method: 'POST', body, signal: AbortSignal.timeout(7000),
    });
    const result = await response.json() as { status?: string };
    if (!response.ok || result.status !== 'success') throw new Error('SMS provider refused delivery');
  }
}
