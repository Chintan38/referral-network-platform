import { Inject, Injectable, Logger } from '@nestjs/common';
import { Queue, Worker, type Job, type JobsOptions } from 'bullmq';
import type { Env } from '../../config/env.js';
import { redisOptionsFromUrl } from '../redis/redis.js';
import { ENV } from '../tokens.js';

export const QUEUES = {
  events: 'events',
  notifications: 'notifications',
  maintenance: 'maintenance',
  matching: 'matching',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export type JobProcessor<T = unknown> = (job: Job<T>) => Promise<unknown>;

const CONCURRENCY: Record<QueueName, number> = {
  events: 10,
  notifications: 5,
  maintenance: 1,
  matching: 5,
};

interface Scheduler {
  queue: QueueName;
  id: string;
  everyMs: number;
  jobName: string;
}

/**
 * Thin wrapper around BullMQ. Modules register named job processors and recurring schedules
 * during module init; workers start only in processes that run workers (worker.ts, or the
 * API when API_RUN_WORKERS=true).
 */
@Injectable()
export class QueueService {
  private readonly logger = new Logger(QueueService.name);
  private readonly queues = new Map<QueueName, Queue>();
  private readonly processors = new Map<QueueName, Map<string, JobProcessor>>();
  private readonly schedulers: Scheduler[] = [];
  private readonly workers: Worker[] = [];

  constructor(@Inject(ENV) private readonly env: Env) {}

  private connection() {
    return { ...redisOptionsFromUrl(this.env.REDIS_URL), maxRetriesPerRequest: null };
  }

  queue(name: QueueName): Queue {
    let queue = this.queues.get(name);
    if (!queue) {
      queue = new Queue(name, { connection: this.connection(), prefix: this.env.QUEUE_PREFIX });
      this.queues.set(name, queue);
    }
    return queue;
  }

  registerProcessor<T>(queue: QueueName, jobName: string, processor: JobProcessor<T>): void {
    const map = this.processors.get(queue) ?? new Map<string, JobProcessor>();
    if (map.has(jobName)) throw new Error(`Processor ${queue}/${jobName} is already registered`);
    map.set(jobName, processor as JobProcessor);
    this.processors.set(queue, map);
  }

  registerScheduler(queue: QueueName, id: string, everyMs: number, jobName: string): void {
    this.schedulers.push({ queue, id, everyMs, jobName });
  }

  async add<T extends object>(
    queue: QueueName,
    jobName: string,
    data: T,
    options: JobsOptions = {},
  ): Promise<void> {
    await this.queue(queue).add(jobName, data, {
      removeOnComplete: { age: 24 * 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600 },
      ...options,
    });
  }

  async startWorkers(): Promise<void> {
    for (const [queueName, map] of this.processors) {
      const worker = new Worker(
        queueName,
        async (job) => {
          const processor = map.get(job.name);
          if (!processor) throw new Error(`No processor for ${queueName}/${job.name}`);
          return processor(job);
        },
        {
          connection: this.connection(),
          prefix: this.env.QUEUE_PREFIX,
          concurrency: CONCURRENCY[queueName],
        },
      );
      worker.on('failed', (job, error) => {
        this.logger.warn(
          `${queueName}/${job?.name} failed (attempt ${job?.attemptsMade}): ${error.message}`,
        );
      });
      worker.on('error', (error) =>
        this.logger.error(`${queueName} worker error: ${error.message}`),
      );
      this.workers.push(worker);
    }
    for (const s of this.schedulers) {
      await this.queue(s.queue).upsertJobScheduler(
        s.id,
        { every: s.everyMs },
        { name: s.jobName, data: {}, opts: { removeOnComplete: true, removeOnFail: 100 } },
      );
    }
    this.logger.log(`Started ${this.workers.length} queue workers`);
  }

  get workersRunning(): boolean {
    return this.workers.length > 0;
  }

  /** Stops workers (waiting for running jobs) and closes queue connections. */
  async close(): Promise<void> {
    await Promise.all(this.workers.splice(0).map((worker) => worker.close()));
    await Promise.all([...this.queues.values()].map((queue) => queue.close()));
    this.queues.clear();
  }
}
