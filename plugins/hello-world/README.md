# @rnp/plugin-hello-world

Example plugin for the Referral Network Platform. It shows the minimum a plugin needs to
contribute UI:

| Part               | Where                                                                       |
| ------------------ | --------------------------------------------------------------------------- |
| Manifest and hooks | `src/index.ts` (`definePlugin` from `@rnp/plugin-sdk`)                      |
| Loaded by the API  | `apps/api/src/plugins/index.ts` (`INSTALLED_PLUGINS`)                       |
| Dashboard widget   | `apps/web/src/components/widgets/hello-world.tsx`, key `hello-world.widget` |
| Page               | `apps/web/src/app/(app)/hello/page.tsx`                                     |

Turn it off in **Admin > Modules**: the menu item and the widget disappear for every user.
Change the greeting in **Admin > Settings > Hello World**.

## Write your own

1. Copy this folder to `plugins/<your-key>` and rename the package and `key`.
2. Add the package to `apps/api/package.json` and to `INSTALLED_PLUGINS`.
3. Register any widget components in `apps/web/src/components/widgets/registry.tsx`.
4. `pnpm install && pnpm build:packages`.

See `packages/plugin-sdk/README.md` for the manifest rules.
