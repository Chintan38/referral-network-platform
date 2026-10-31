import {
  definePlugin,
  type NotificationChannel,
  type NotificationSendResult,
  type PluginContext,
  type RenderedNotification,
} from '@rnp/plugin-sdk';

const KEY = 'sms-http-gateway';

/**
 * Sends SMS through an HTTP gateway.
 * The gateway receives: POST <endpoint_url>
 *   Authorization: Bearer <api_key>
 *   { "to": "+919800000000", "from": "<sender_id>", "text": "..." }
 * and responds with JSON containing an optional "id".
 */
class HttpSmsChannel implements NotificationChannel {
  readonly key = 'SMS' as const;
  readonly label = 'SMS (HTTP gateway)';

  constructor(private readonly context: PluginContext) {}

  async isConfigured(): Promise<boolean> {
    const endpoint = await this.context.settings.get<string | null>(`${KEY}.endpoint_url`);
    const apiKey = await this.context.settings.get<string | null>(`${KEY}.api_key`);
    return Boolean(endpoint && apiKey);
  }

  async send(message: RenderedNotification): Promise<NotificationSendResult> {
    const phone = message.recipient.phone;
    if (!phone) throw new Error('SMS recipient has no phone number');

    const endpoint = await this.context.settings.get<string | null>(`${KEY}.endpoint_url`);
    const apiKey = await this.context.settings.get<string | null>(`${KEY}.api_key`);
    const senderId = await this.context.settings.get<string>(`${KEY}.sender_id`);
    if (!endpoint || !apiKey) throw new Error('SMS gateway is not configured');

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({ to: phone, from: senderId, text: message.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      throw new Error(`SMS gateway responded with HTTP ${response.status}`);
    }
    const body = (await response.json().catch(() => ({}))) as { id?: unknown };
    this.context.logger.info('SMS sent', { type: message.type });
    return { providerMessageId: typeof body.id === 'string' ? body.id : null };
  }
}

export default definePlugin({
  manifest: {
    key: KEY,
    name: 'SMS HTTP gateway',
    version: '1.0.0',
    description: 'Adds an SMS notification channel backed by a JSON HTTP gateway.',
    kind: 'plugin',
    pluginType: 'notification-channel',
    required: false,
    enabledByDefault: false,
    dependencies: [{ key: 'core', minVersion: '0.1.0' }],
    permissions: [],
    routes: [],
    ui: [],
    settings: [
      {
        key: `${KEY}.endpoint_url`,
        label: 'Gateway endpoint URL',
        type: 'url',
        default: '',
        group: 'Gateway',
      },
      {
        key: `${KEY}.api_key`,
        label: 'Gateway API key',
        type: 'string',
        default: null,
        secret: true,
        group: 'Gateway',
      },
      {
        key: `${KEY}.sender_id`,
        label: 'Sender ID',
        type: 'string',
        default: 'RNPLTF',
        min: 3,
        max: 11,
        group: 'Gateway',
      },
    ],
    migrations: [],
    tables: [],
    events: { emits: [], handles: [] },
    messageTemplates: [],
  },
  register(context) {
    return { notificationChannels: [new HttpSmsChannel(context)] };
  },
});
