import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { logLevels } from './bootstrap.js';
import { parseEnv } from './config/env.js';
import { loadDotenv } from './config/load-dotenv.js';

// Background worker process: outbox relay, event consumers, notifications, maintenance jobs.
loadDotenv();
const env = parseEnv();

const app = await NestFactory.createApplicationContext(
  AppModule.forRoot({ http: false, workers: true }),
  {
    logger: logLevels(env.LOG_LEVEL),
  },
);
app.enableShutdownHooks();
new Logger('Worker').log('Worker started');
