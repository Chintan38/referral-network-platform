/**
 * A way to prove control of an identifier with a one-time code.
 * This version ships EMAIL. A PHONE channel (SMS or WhatsApp OTP) can be added by implementing
 * this interface and registering it in IdentityChannelRegistry; otp_codes already stores the
 * channel per code.
 */
export type IdentityChannelKey = 'EMAIL' | 'PHONE';

export interface IdentityChannel {
  readonly key: IdentityChannelKey;
  /** Canonical form used for storage and lookups (for example lower-case email). */
  normalize(identifier: string): string;
  isValid(identifier: string): boolean;
  /** Sends the code. Must not reveal whether an account exists. */
  deliverCode(identifier: string, code: string, ttlMinutes: number, locale?: string): Promise<void>;
}
