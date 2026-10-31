import { Injectable } from '@nestjs/common';
import { EmailIdentityChannel } from './email-identity.channel.js';
import type { IdentityChannel, IdentityChannelKey } from './identity-channel.js';

@Injectable()
export class IdentityChannelRegistry {
  private readonly channels = new Map<IdentityChannelKey, IdentityChannel>();

  constructor(email: EmailIdentityChannel) {
    this.register(email);
  }

  register(channel: IdentityChannel): void {
    if (this.channels.has(channel.key))
      throw new Error(`Identity channel ${channel.key} already registered`);
    this.channels.set(channel.key, channel);
  }

  get(key: IdentityChannelKey): IdentityChannel {
    const channel = this.channels.get(key);
    if (!channel) throw new Error(`Identity channel ${key} is not available`);
    return channel;
  }
}
