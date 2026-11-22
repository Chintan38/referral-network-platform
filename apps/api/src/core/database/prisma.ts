import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '../../generated/prisma/client.js';

/**
 * Models with soft deletes. Every table has deleted_at; listing a model here makes reads
 * ignore rows where deleted_at is set unless the query filters on deletedAt explicitly.
 * To include deleted rows pass `deletedAt: undefined`; to find only deleted rows pass
 * `deletedAt: { not: null }`.
 */
const SOFT_DELETE_MODELS = new Set<string>([
  'User',
  'Profile',
  'Role',
  'Permission',
  'RolePermission',
  'UserRole',
  'Setting',
  'SystemModule',
  'Notification',
  'MessageTemplate',
  'Session',
  'Industry',
  'Department',
  'SeniorityLevel',
  'City',
  'Company',
  'CompanyAlias',
  'BusinessGroup',
  'GroupCity',
  'GroupChapter',
  'Membership',
  'UserCompany',
  'BusinessCategory',
  'UserCategory',
  'SocialLink',
  'MemberConnection',
  'Connection',
  'Ask',
  'AskMatch',
  'Introduction',
  'Message',
  'GuestQuery',
  'Testimonial',
  'GroupAnnouncement',
  'Report',
  'PlatformAnnouncement',
  'SupportTicket',
  'SupportMessage',
  'CardTemplate',
  'CardTemplateVersion',
  'UserTheme',
  'Card',
  'CardLead',
  'Appointment',
  'CardOrder',
  'NfcCard',
  'CardAddon',
  'AnalyticsEvent',
  'DailyStat',
  'AnalyticsPreference',
  'Plan',
  'Subscription',
  'Coupon',
  'CouponRedemption',
  'PaymentOrder',
  'Payment',
  'Invoice',
  'NumberSequence',
  'CreditEntry',
  'AdAdvertiser',
  'AdPlacement',
  'Ad',
  'AdDailyStat',
]);

const READ_OPERATIONS = new Set([
  'findFirst',
  'findFirstOrThrow',
  'findMany',
  'findUnique',
  'findUniqueOrThrow',
  'count',
  'aggregate',
  'groupBy',
]);

type WhereArgs = { where?: Record<string, unknown> };

export function createPrismaClient(databaseUrl: string) {
  const adapter = new PrismaPg({ connectionString: databaseUrl });
  const base = new PrismaClient({ adapter });

  return base.$extends({
    name: 'soft-delete',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (model && SOFT_DELETE_MODELS.has(model) && READ_OPERATIONS.has(operation)) {
            const a = (args ?? {}) as WhereArgs;
            const where = a.where ?? {};
            if (!('deletedAt' in where)) {
              a.where = { ...where, deletedAt: null };
            }
            return query(a as typeof args);
          }
          return query(args);
        },
      },
    },
    model: {
      $allModels: {
        /** Marks matching rows as deleted. */
        async softDelete<T>(this: T, where: Prisma.Args<T, 'updateMany'>['where']) {
          const context = Prisma.getExtensionContext(this) as unknown as {
            updateMany: (args: { where: unknown; data: { deletedAt: Date } }) => Promise<{
              count: number;
            }>;
          };
          return context.updateMany({ where, data: { deletedAt: new Date() } });
        },
      },
    },
  });
}

export type Db = ReturnType<typeof createPrismaClient>;
/** Transaction client passed to `db.$transaction(async (tx) => ...)`. */
export type Tx = Parameters<Parameters<Db['$transaction']>[0]>[0];
/** Either the root client or a transaction client. */
export type DbOrTx = Db | Tx;
