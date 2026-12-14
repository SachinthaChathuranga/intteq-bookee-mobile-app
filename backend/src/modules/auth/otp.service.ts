import { BadRequestException, HttpException, HttpStatus, Inject, Injectable, Logger, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import type { OnModuleDestroy } from '@nestjs/common';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import nodemailer from 'nodemailer';
import type { PoolClient } from 'pg';
import { ENVIRONMENT } from '../../config/environment.js';
import type { Environment } from '../../config/environment.js';
import { Database } from '../../database/database.js';
import { SmsService } from '../../services/sms/sms.service.js';
import { digestCredential, makeOpaqueToken, makeVerificationCode, normalizeContact } from './credentials.js';
import type { ContactChannel } from './credentials.js';
import type { OtpPurpose, OtpVerifyInput } from './inputs.js';
import { AuthRateLimit } from './rate-limit.js';

type Proof = { channel: ContactChannel; destination: string };
type VerificationPurpose = OtpPurpose | 'contact_change';

@Injectable()
export class OtpService implements OnModuleDestroy {
  private readonly logger = new Logger(OtpService.name);
  private readonly emailTransport: ReturnType<typeof nodemailer.createTransport> | null;

  constructor(
    private readonly database: Database,
    private readonly rateLimit: AuthRateLimit,
    @Inject(SmsService) private readonly sms: SmsService,
    @Inject(ENVIRONMENT) private readonly environment: Environment,
  ) {
    const smtp = environment.smtp;
    this.emailTransport = smtp ? nodemailer.createTransport({
      host: smtp.host, port: smtp.port, secure: smtp.secure,
      requireTLS: environment.nodeEnv === 'production' && !smtp.secure,
      auth: smtp.user ? { user: smtp.user, pass: smtp.password } : undefined,
      connectionTimeout: 5000, greetingTimeout: 5000, socketTimeout: 10000,
    }) : null;
  }

  onModuleDestroy() {
    this.emailTransport?.close();
  }

  async request(input: Proof & { purpose: VerificationPurpose }, clientIp: string, requestedBy?: string) {
    const { channel, purpose } = input;
    const destination = normalizeContact(channel, input.destination);
    if (!destination) throw new BadRequestException('Enter a valid contact');
    if (channel === 'phone') this.sms.ensureAvailable();
    else if (!this.emailTransport) throw new ServiceUnavailableException('Email delivery is unavailable');
    const contactKey = digestCredential(this.environment.auth.codeSecret, 'ratelimit-contact', destination).toString('hex');
    await this.rateLimit.hit(`otp:ip:${clientIp}`, 20, 600);
    await this.rateLimit.hit(`otp:target:${contactKey}`, 5, 600);

    const id = randomUUID();
    const code = makeVerificationCode();
    const hash = this.codeDigest(id, code);
    const conflictTarget = requestedBy
      ? '(channel, destination, purpose, requested_by) WHERE requested_by IS NOT NULL'
      : '(channel, destination, purpose) WHERE requested_by IS NULL';
    const result = await this.database.query<{ id: string }>(
      `INSERT INTO auth_otps (id, channel, destination, purpose, code_digest, expires_at, requested_by)
       VALUES ($1, $2, $3, $4, $5, now() + interval '5 minutes', $6)
       ON CONFLICT ${conflictTarget} DO UPDATE SET
         id = EXCLUDED.id, code_digest = EXCLUDED.code_digest, expires_at = EXCLUDED.expires_at, requested_by = EXCLUDED.requested_by,
         attempts = 0, delivery_ready = false, sent_at = now(), verified_at = NULL,
         proof_digest = NULL, proof_expires_at = NULL, proof_used_at = NULL
       WHERE auth_otps.sent_at < now() - interval '60 seconds'
         AND (auth_otps.proof_expires_at IS NULL OR auth_otps.proof_expires_at <= now() OR auth_otps.proof_used_at IS NOT NULL)
       RETURNING id`, [id, channel, destination, purpose, hash, requestedBy ?? null],
    );
    if (!result.rowCount) {
      throw new HttpException({ code: 'OTP_ALREADY_ISSUED', message: 'Use the outstanding code or request a new one later' }, HttpStatus.TOO_MANY_REQUESTS);
    }

    try {
      if (purpose !== 'reset' || await this.hasRegisteredContact(channel, destination)) {
        await this.deliver(channel, destination, code);
      }
      await this.database.query('UPDATE auth_otps SET delivery_ready = true WHERE id = $1', [id]);
    } catch (error) {
      this.logger.warn(`OTP delivery failed (${channel}/${purpose}): ${error instanceof Error ? error.message : 'unknown error'}`);
      await this.database.query('DELETE FROM auth_otps WHERE id = $1 AND delivery_ready = false', [id]);
      throw new ServiceUnavailableException('Could not deliver a verification code');
    }
    return { challengeId: id, expiresIn: 300, resendAfter: 60 };
  }

  async verify(input: OtpVerifyInput, clientIp: string, requestedBy?: string) {
    await this.rateLimit.hit(`otp:verify:${clientIp}`, 40, 600);
    const proof = makeOpaqueToken();
    const verified = await this.database.transaction(async (client) => {
      const result = await client.query<{ code_digest: Buffer }>(
        `SELECT code_digest FROM auth_otps
         WHERE id = $1 AND requested_by IS NOT DISTINCT FROM $2::uuid
           AND delivery_ready AND expires_at > now() AND verified_at IS NULL AND attempts < 5
         FOR UPDATE`, [input.challengeId, requestedBy ?? null],
      );
      const row = result.rows[0];
      if (!row) return false;
      if (!timingSafeEqual(row.code_digest, this.codeDigest(input.challengeId, input.code))) {
        await client.query('UPDATE auth_otps SET attempts = attempts + 1 WHERE id = $1', [input.challengeId]);
        return false;
      }
      await client.query(
        `UPDATE auth_otps SET verified_at = now(), proof_digest = $2, proof_expires_at = now() + interval '10 minutes'
         WHERE id = $1`, [input.challengeId, this.proofDigest(proof)],
      );
      return true;
    });
    if (!verified) throw new UnauthorizedException('Invalid or expired verification code');
    return { proof, expiresIn: 600 };
  }

  async consume(client: PoolClient, proof: string, purpose: VerificationPurpose, channel?: ContactChannel, requestedBy?: string): Promise<Proof> {
    const result = await client.query<Proof>(
      `UPDATE auth_otps SET proof_used_at = now()
       WHERE proof_digest = $1 AND purpose = $2 AND ($3::text IS NULL OR channel = $3)
         AND requested_by IS NOT DISTINCT FROM $4::uuid AND proof_used_at IS NULL AND proof_expires_at > now()
       RETURNING channel, destination`, [this.proofDigest(proof), purpose, channel ?? null, requestedBy ?? null],
    );
    if (!result.rows[0]) throw new UnauthorizedException('Invalid or expired verification proof');
    return result.rows[0];
  }

  private codeDigest(id: string, code: string) {
    return digestCredential(this.environment.auth.codeSecret, `otp-code:${id}`, code);
  }

  private proofDigest(proof: string) {
    return digestCredential(this.environment.auth.codeSecret, 'otp-proof', proof);
  }

  private async hasRegisteredContact(channel: ContactChannel, destination: string) {
    const column = channel === 'phone' ? 'phone' : 'email';
    const result = await this.database.query(
      `SELECT id FROM users WHERE ${column} = $1 AND ${column}_verified_at IS NOT NULL
         AND registered_at IS NOT NULL AND suspended_at IS NULL`,
      [destination],
    );
    return Boolean(result.rowCount);
  }

  private async deliver(channel: ContactChannel, destination: string, code: string) {
    const message = `Your ${this.environment.appName} verification code is ${code}. It expires in 5 minutes.`;
    if (channel === 'phone') {
      await this.sms.send(destination, message);
      return;
    }
    if (!this.emailTransport || !this.environment.smtp) throw new ServiceUnavailableException('Email delivery is unavailable');
    await this.emailTransport.sendMail({
      from: this.environment.smtp.from, to: destination, subject: `${this.environment.appName} verification code`, text: message,
    });
  }
}
