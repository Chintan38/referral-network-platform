import 'reflect-metadata';
import { loadDotenv } from '../src/config/load-dotenv.js';

// Tests always use the dedicated test database and Redis database.
loadDotenv();
process.env.NODE_ENV = 'test';
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
if (process.env.TEST_REDIS_URL) process.env.REDIS_URL = process.env.TEST_REDIS_URL;
process.env.DATABASE_URL ??= 'postgresql://rnp:rnp@localhost:5432/rnp_test?schema=public';
process.env.REDIS_URL ??= 'redis://localhost:6379/1';
process.env.QUEUE_PREFIX = 'rnp-test';
process.env.WEB_ORIGINS = 'http://localhost:3000';
process.env.JWT_ACCESS_SECRET ??= 'test-access-secret-0123456789abcdef0123456789';
process.env.OTP_PEPPER ??= 'test-otp-pepper-0123456789abcdef0123456789abcd';
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');
process.env.APP_ENCRYPTION_KEY_ID ??= 'k1';
process.env.AUTH_COOKIE_SECURE = 'false';
process.env.LOG_LEVEL = 'error';
