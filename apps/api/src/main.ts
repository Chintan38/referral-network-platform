import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp, logLevels } from './bootstrap.js';
import { parseEnv } from './config/env.js';
import { loadDotenv } from './config/load-dotenv.js';

loadDotenv();
const env = parseEnv();

const app = await NestFactory.create<NestExpressApplication>(
  AppModule.forRoot({ http: true, workers: env.API_RUN_WORKERS }),
  { logger: logLevels(env.LOG_LEVEL), rawBody: true },
);
configureApp(app, env);
app.enableShutdownHooks();
await app.listen(env.API_PORT, '0.0.0.0');
new Logger('Main').log(`API listening on port ${env.API_PORT} (docs at /v1/docs)`);
