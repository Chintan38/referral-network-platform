# @rnp/shared

Code used by both `apps/api` and `apps/web`. It has no runtime dependencies and must stay
framework-free (no NestJS, React or Prisma imports).

| Export                                                      | Purpose                                                                    |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| `OTP_CODE_LENGTH`, `OTP_CODE_PATTERN`, `EMAIL_MAX_LENGTH`   | Sign-in rules enforced by the API and mirrored by the sign-in form.        |
| `normalizeCompanyName`, `slugify`                           | Company name normalization used for alias storage, fuzzy search and slugs. |
| `MasterLookups`, `CompanySummary`, `BusinessGroupView`, ... | Response shapes of the `/v1/master/*` endpoints.                           |

Build it before the apps with `pnpm build:packages` (the root `pnpm build` builds it in order).
