/** Dependency-injection tokens shared by the core and modules. */
export const ENV = Symbol('ENV');
export const PRISMA = Symbol('PRISMA');
export const REDIS = Symbol('REDIS');
export const RUNTIME = Symbol('RUNTIME');

/** What this process runs: the HTTP API, the background workers, or both. */
export interface Runtime {
  http: boolean;
  workers: boolean;
}

/** scope_id used for platform-wide role grants. */
export const GLOBAL_SCOPE_ID = '00000000-0000-0000-0000-000000000000';
export const GLOBAL_SCOPE_TYPE = 'GLOBAL';
