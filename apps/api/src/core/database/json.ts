import { Prisma } from '../../generated/prisma/client.js';

/** Stores SQL NULL in a JSON column (a plain null means the JSON value null to Prisma). */
export const DB_NULL = Prisma.DbNull;
