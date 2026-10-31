import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import { CryptoService } from '../../src/core/crypto/crypto.service.js';

const KEY_A = Buffer.alloc(32, 1).toString('base64');
const KEY_B = Buffer.alloc(32, 2).toString('base64');

function service(overrides: Record<string, string> = {}): CryptoService {
  return new CryptoService(
    parseEnv({
      ...process.env,
      APP_ENCRYPTION_KEY: KEY_A,
      APP_ENCRYPTION_KEY_ID: 'a',
      APP_ENCRYPTION_PREVIOUS_KEYS: '',
      ...overrides,
    }),
  );
}

describe('CryptoService', () => {
  it('encrypts and decrypts with authenticated context', () => {
    const crypto = service();
    const encrypted = crypto.encrypt('+91 98250 00000', 'gives.contact_phone');
    expect(encrypted).toMatch(/^v1:a:/);
    expect(encrypted).not.toContain('98250');
    expect(crypto.decrypt(encrypted, 'gives.contact_phone')).toBe('+91 98250 00000');
  });

  it('uses a fresh IV for every encryption', () => {
    const crypto = service();
    expect(crypto.encrypt('same')).not.toBe(crypto.encrypt('same'));
  });

  it('rejects a wrong context or tampered ciphertext', () => {
    const crypto = service();
    const encrypted = crypto.encrypt('secret', 'context-1');
    expect(() => crypto.decrypt(encrypted, 'context-2')).toThrow();
    const parts = encrypted.split(':');
    parts[4] = Buffer.from('tampered').toString('base64url');
    expect(() => crypto.decrypt(parts.join(':'), 'context-1')).toThrow();
    expect(() => crypto.decrypt('plain-text')).toThrow('Unsupported ciphertext format');
  });

  it('decrypts values written with a previous key after rotation', () => {
    const old = service();
    const encrypted = old.encrypt('rotate me');
    const rotated = service({
      APP_ENCRYPTION_KEY: KEY_B,
      APP_ENCRYPTION_KEY_ID: 'b',
      APP_ENCRYPTION_PREVIOUS_KEYS: `a:${KEY_A}`,
    });
    expect(rotated.decrypt(encrypted)).toBe('rotate me');
    expect(rotated.needsReEncryption(encrypted)).toBe(true);
    expect(rotated.needsReEncryption(rotated.encrypt('x'))).toBe(false);
    const withoutOldKey = service({ APP_ENCRYPTION_KEY: KEY_B, APP_ENCRYPTION_KEY_ID: 'b' });
    expect(() => withoutOldKey.decrypt(encrypted)).toThrow('Unknown encryption key id "a"');
  });

  it('generates numeric codes with leading zeros and compares digests in constant time', () => {
    const crypto = service();
    for (let i = 0; i < 200; i += 1) expect(crypto.numericCode(6)).toMatch(/^\d{6}$/);
    const digest = crypto.sha256('abc');
    expect(crypto.safeEqualHex(digest, crypto.sha256('abc'))).toBe(true);
    expect(crypto.safeEqualHex(digest, crypto.sha256('abd'))).toBe(false);
    expect(crypto.safeEqualHex(digest, 'abcd')).toBe(false);
    expect(crypto.hmacSha256('k', 'v')).toMatch(/^[0-9a-f]{64}$/);
  });
});
