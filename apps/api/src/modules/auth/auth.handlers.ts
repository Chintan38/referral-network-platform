import { Injectable, Logger } from '@nestjs/common';
import type { DomainEvent } from '@rnp/plugin-sdk';
import type { Job } from 'bullmq';
import {
  HandlesEvent,
  PersonalDataRegistry,
  QUEUES,
  QueueService,
  UsersService,
} from '../../core/index.js';
import { AUTH_MODULE_KEY } from './auth.manifest.js';
import { OtpService } from './otp.service.js';
import { SessionService } from './session.service.js';

const CLEANUP_JOB = 'auth.cleanup';
/** Sign-in codes are kept for 24 hours for abuse investigation, then deleted. */
export const OTP_RETENTION_HOURS = 24;
/** Expired sessions (IP and device data) are deleted 30 days after expiry. */
export const SESSION_RETENTION_DAYS = 30;

@Injectable()
export class AuthHandlers {
  private readonly logger = new Logger(AuthHandlers.name);

  constructor(
    private readonly sessions: SessionService,
    private readonly otp: OtpService,
    queues: QueueService,
    personalData: PersonalDataRegistry,
    users: UsersService,
  ) {
    queues.registerProcessor(QUEUES.maintenance, CLEANUP_JOB, (job: Job) => this.cleanup(job));
    queues.registerScheduler(QUEUES.maintenance, 'auth-cleanup-hourly', 3600_000, CLEANUP_JOB);
    personalData.register({
      moduleKey: AUTH_MODULE_KEY,
      export: async (userId) => ({ sessions: await this.sessions.exportForUser(userId) }),
      erase: async (userId) => {
        await this.sessions.deleteAllForUser(userId);
        const email = await users.emailOf(userId);
        if (email) await this.otp.deleteForEmail(email);
      },
    });
  }

  /** A blocked user is signed out everywhere. */
  @HandlesEvent('user.status_changed', 'auth.revoke-sessions-on-block')
  async onStatusChanged(event: DomainEvent<'user.status_changed'>): Promise<void> {
    if (event.payload.to !== 'BLOCKED') return;
    await this.sessions.revokeAllForUser(event.payload.userId, 'USER_BLOCKED');
  }

  async cleanup(_job?: Job): Promise<{ otpCodes: number; sessions: number }> {
    const otpCodes = await this.otp.purgeOlderThan(OTP_RETENTION_HOURS);
    const sessions = await this.sessions.purgeExpired(SESSION_RETENTION_DAYS);
    if (otpCodes || sessions) this.logger.log(`Purged ${otpCodes} codes and ${sessions} sessions`);
    return { otpCodes, sessions };
  }
}
