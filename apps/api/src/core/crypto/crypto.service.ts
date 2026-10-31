import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Env } from '../../config/env.js';
import { ENV } from '../tokens.js';

const FORMAT_VERSION = 'v1';
const IV_BYTES = 12;

/**
 * Field-level encryption (AES-256-GCM), hashing and random token helpers.
 *
 * Ciphertext format: v1:<keyId>:<iv b64url>:<tag b64url>:<ciphertext b64url>
 * The key id makes key rotation possible: new values use APP_ENCRYPTION_KEY, old values stay
 * readable while their key is listed in APP_ENCRYPTION_PREVIOUS_KEYS.
 */
@Injectable()
export class CryptoService {
  private readonly currentKeyId: string;
  private readonly keys = new Map<string, Buffer>();

  constructor(@Inject(ENV) private readonly env: Env) {
    this.currentKeyId = env.APP_ENCRYPTION_KEY_ID;
    this.keys.set(env.APP_ENCRYPTION_KEY_ID, Buffer.from(env.APP_ENCRYPTION_KEY, 'base64'));
    for (const entry of env.APP_ENCRYPTION_PREVIOUS_KEYS.split(',').map((s) => s.trim())) {
      if (!entry) continue;
      const separator = entry.indexOf(':');
      if (separator <= 0)
        throw new Error('APP_ENCRYPTION_PREVIOUS_KEYS entries must be id:base64key');
      const id = entry.slice(0, separator);
      const key = Buffer.from(entry.slice(separator + 1), 'base64');
      if (key.length !== 32) throw new Error(`Previous encryption key "${id}" must be 32 bytes`);
      if (!this.keys.has(id)) this.keys.set(id, key);
    }
  }

  /** Encrypts a UTF-8 string. `context` is bound as additional authenticated data. */
  encrypt(plaintext: string, context = ''): string {
    const key = this.keys.get(this.currentKeyId) as Buffer;
    const iv = randomBytes(IV_BYTES);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    cipher.setAAD(Buffer.from(context, 'utf8'));
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return [
      FORMAT_VERSION,
      this.currentKeyId,
      iv.toString('base64url'),
      tag.toString('base64url'),
      ciphertext.toString('base64url'),
    ].join(':');
  }

  /** Decrypts a value produced by encrypt(). Throws when tampered or the key is unknown. */
  decrypt(payload: string, context = ''): string {
    const parts = payload.split(':');
    if (parts.length !== 5 || parts[0] !== FORMAT_VERSION) {
      throw new Error('Unsupported ciphertext format');
    }
    const [, keyId, ivPart, tagPart, dataPart] = parts as [string, string, string, string, string];
    const key = this.keys.get(keyId);
    if (!key) throw new Error(`Unknown encryption key id "${keyId}"`);
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivPart, 'base64url'));
    decipher.setAAD(Buffer.from(context, 'utf8'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(dataPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  }

  /** True when the value was encrypted with an older key and should be re-encrypted. */
  needsReEncryption(payload: string): boolean {
    return payload.split(':')[1] !== this.currentKeyId;
  }

  sha256(value: string): string {
    return createHash('sha256').update(value, 'utf8').digest('hex');
  }

  hmacSha256(secret: string, value: string): string {
    return createHmac('sha256', secret).update(value, 'utf8').digest('hex');
  }

  /** Constant-time comparison of two hex digests. */
  safeEqualHex(a: string, b: string): boolean {
    const ba = Buffer.from(a, 'hex');
    const bb = Buffer.from(b, 'hex');
    return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
  }

  randomToken(bytes = 32): string {
    return randomBytes(bytes).toString('base64url');
  }

  /** Uniformly random numeric code with leading zeros, for example "042917". */
  numericCode(length: number): string {
    return randomInt(0, 10 ** length)
      .toString()
      .padStart(length, '0');
  }
}
