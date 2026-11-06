import { definePlugin } from '@rnp/plugin-sdk';

export const HELLO_WORLD_KEY = 'hello-world';

/**
 * The smallest useful plugin. It contributes UI only:
 *  - a "Hello World" menu item that opens /hello,
 *  - a dashboard widget rendered by the web app's widget registry ("hello-world.widget"),
 *  - a public "greeting" setting that a Super Admin can change in Admin > Settings.
 *
 * Disabling the plugin in Admin > Modules hides the menu item and the widget and stops
 * exposing the setting, without deleting its stored value.
 */
export default definePlugin({
  manifest: {
    key: HELLO_WORLD_KEY,
    name: 'Hello World',
    version: '1.0.0',
    description: 'Example plugin: adds a menu item, a page and a dashboard widget.',
    kind: 'plugin',
    pluginType: 'ui-extension',
    required: false,
    enabledByDefault: true,
    dependencies: [{ key: 'core', minVersion: '0.1.0' }],
    permissions: [],
    routes: [],
    ui: [
      {
        id: `${HELLO_WORLD_KEY}.menu`,
        slot: 'menu',
        label: 'Hello World',
        href: '/hello',
        icon: 'smile',
        order: 90,
      },
      {
        id: `${HELLO_WORLD_KEY}.widget`,
        slot: 'dashboardWidget',
        label: 'Hello from a plugin',
        component: `${HELLO_WORLD_KEY}.widget`,
        size: 'sm',
        order: 90,
      },
    ],
    settings: [
      {
        key: `${HELLO_WORLD_KEY}.greeting`,
        label: 'Greeting',
        description: 'Shown by the Hello World widget and page.',
        type: 'string',
        default: 'Hello',
        min: 1,
        max: 60,
        public: true,
        group: 'Hello World',
      },
    ],
    migrations: [],
    tables: [],
    events: { emits: [], handles: [] },
    messageTemplates: [],
  },
  async register(context) {
    const greeting = await context.settings.get<string>(`${HELLO_WORLD_KEY}.greeting`);
    context.logger.info('Hello World plugin ready', { greeting });
    return {};
  },
});
