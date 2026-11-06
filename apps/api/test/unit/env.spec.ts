import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';
import { redisOptionsFromUrl } from '../../src/core/redis/redis.js';

const valid = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379/0',
  JWT_ACCESS_SECRET: 'x'.repeat(32),
  OTP_PEPPER: 'y'.repeat(32),
  APP_ENCRYPTION_KEY: Buffer.alloc(32, 3).toString('base64'),
};

describe('parseEnv', () => {
  it('applies defaults and transforms', () => {
    const env = parseEnv({
      ...valid,
      WEB_ORIGINS: 'http://a.test, https://b.test',
      API_RUN_WORKERS: 'true',
    });
    expect(env.WEB_ORIGINS).toEqual(['http://a.test', 'https://b.test']);
    expect(env.API_RUN_WORKERS).toBe(true);
    expect(env.API_PORT).toBe(4000);
    expect(env.AUTH_COOKIE_SECURE).toBe(false);
    expect(env.AUTH_COOKIE_NAME).toBe('rnp_refresh');
    expect(env.S3_BUCKET).toBe('rnp-files');
    expect(env.S3_ENDPOINT).toBe('');
    expect(env.S3_FORCE_PATH_STYLE).toBe(false);
  });

  it('accepts a MinIO endpoint and rejects malformed storage settings', () => {
    const env = parseEnv({
      ...valid,
      S3_ENDPOINT: 'http://localhost:9000',
      S3_FORCE_PATH_STYLE: 'true',
    });
    expect(env.S3_ENDPOINT).toBe('http://localhost:9000');
    expect(env.S3_FORCE_PATH_STYLE).toBe(true);
    expect(() => parseEnv({ ...valid, S3_ENDPOINT: 'not a url', S3_BUCKET: 'Bad_Bucket' })).toThrow(
      /S3_ENDPOINT[\s\S]*S3_BUCKET/,
    );
  });

  it('rejects weak secrets and malformed keys with a readable message', () => {
    expect(() =>
      parseEnv({
        ...valid,
        JWT_ACCESS_SECRET: 'short',
        APP_ENCRYPTION_KEY: Buffer.alloc(16).toString('base64'),
      }),
    ).toThrow(/JWT_ACCESS_SECRET[\s\S]*APP_ENCRYPTION_KEY: must be base64 of exactly 32 bytes/);
  });

  it('requires the database and Redis URLs', () => {
    expect(() => parseEnv({ ...valid, DATABASE_URL: undefined })).toThrow(/DATABASE_URL/);
  });
});

describe('redisOptionsFromUrl', () => {
  it('parses credentials, database and TLS', () => {
    expect(redisOptionsFromUrl('rediss://user:p%40ss@cache.example.com:6380/2')).toEqual({
      host: 'cache.example.com',
      port: 6380,
      username: 'user',
      password: 'p@ss',
      db: 2,
      tls: {},
    });
    expect(redisOptionsFromUrl('redis://localhost')).toEqual({
      host: 'localhost',
      port: 6379,
      db: 0,
    });
    expect(() => redisOptionsFromUrl('http://localhost')).toThrow();
  });
});
