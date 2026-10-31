# @rnp/plugin-sdk

TypeScript types and helpers shared by the platform core, its built-in modules and external plugins.

## Contents

| Export                                        | Purpose                                                                                                                                                           |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ModuleManifest` and related types            | Describe a module or plugin: version, dependencies, permissions, API routes, UI extensions, settings schema, migrations, owned tables, events, message templates. |
| `defineModule(manifest)`                      | Validates and freezes a manifest. Throws `ManifestValidationError` with the list of problems.                                                                     |
| `definePlugin({ manifest, register })`        | Declares an installable plugin. `register(context)` returns notification channels and event handlers.                                                             |
| `validateManifest`, `validateSettingValue`    | The same validation the core runs at boot and when settings are saved.                                                                                            |
| `EventMap`, `DomainEvent`, `EventName`        | Typed domain events. Extend `EventMap` with declaration merging.                                                                                                  |
| `NotificationChannel`, `RenderedNotification` | Interface for delivery channels (email, in-app, SMS, WhatsApp).                                                                                                   |
| `PluginContext`                               | What the core gives a plugin at runtime: settings reader, event publisher, logger.                                                                                |

## Manifest rules

- `key`: lowercase letters, digits, dashes; 2 to 40 characters; starts with a letter.
- `version` and dependency `minVersion`: `x.y.z`.
- Permission keys are dotted (`ask.moderate`). Code checks permissions, never role names.
  `defaultRoles` lists the system roles (`SUPER_ADMIN`, `ADMIN`, `USER`) that receive the permission
  when it is first created. Later changes made by a Super Admin are never overwritten.
- Routes and UI extensions may only reference permissions declared in the same manifest.
- UI extension ids start with `<key>.`. Navigational slots (`menu`, `adminPage`, `settingsPage`)
  need `href`; component slots (`dashboardWidget`, `profileTab`, `cardSection`) need `component`.
- Setting keys start with one of `settingsPrefixes` (default `[key]`). Secret settings default to
  `null`, are stored encrypted and are never returned by the API. Public settings are readable
  without authentication.
- Message template keys start with `<key>.` and may only use declared `variables`
  (`{{name}}` is HTML-escaped, `{{{name}}}` is inserted raw).
- Plugin tables are prefixed with the plugin key (dashes become underscores).

## Adding events

```ts
declare module '@rnp/plugin-sdk' {
  interface EventMap {
    'ask.matched': { askId: string; matchCount: number };
  }
}
```

## Template

`template/` contains a complete notification-channel plugin (SMS through an HTTP gateway).
See `template/README.md`.
