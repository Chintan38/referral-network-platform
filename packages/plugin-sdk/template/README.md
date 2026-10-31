# Plugin template: SMS HTTP gateway

A complete notification-channel plugin. Copy this folder to start a new plugin.

## Files

- `package.json` - plugin package. `@rnp/plugin-sdk` is a peer dependency.
- `src/index.ts` - default export created with `definePlugin()`: the manifest plus `register()`.
- `tsconfig.build.json` - compiles to `dist/`.

## Steps to create a new plugin

1. Copy this folder and rename the package (`rnp-plugin-<key>`).
2. Change `KEY` in `src/index.ts`. Keys use lowercase letters, digits and dashes.
3. Set `pluginType` to one of: `payment-provider`, `notification-channel`, `crm-connector`,
   `card-theme-pack`, `analytics-widget`, `ai-feature`, `import-export`.
4. Declare settings. Every key starts with `<key>.`. Secrets default to `null`, are stored
   encrypted and are never returned by the API. The admin settings page is generated from this list.
5. If the plugin needs tables, prefix every table name with `<key with dashes replaced by underscores>_`
   and list them in `tables`.
6. Return the channels and event handlers from `register()`. Event handlers must be idempotent:
   the core retries failed handlers with exponential backoff.
7. Build: `pnpm build`.
