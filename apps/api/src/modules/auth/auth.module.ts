import { Module } from '@nestjs/common';
import { ModuleRegistry } from '../../core/index.js';
import { AuthController } from './auth.controller.js';
import { AuthHandlers } from './auth.handlers.js';
import { authManifest } from './auth.manifest.js';
import { AuthService } from './auth.service.js';
import { EmailIdentityChannel } from './identity/email-identity.channel.js';
import { IdentityChannelRegistry } from './identity/identity-channel.registry.js';
import { OtpService } from './otp.service.js';
import { SessionService } from './session.service.js';

@Module({
  controllers: [AuthController],
  providers: [
    AuthService,
    OtpService,
    SessionService,
    EmailIdentityChannel,
    IdentityChannelRegistry,
    AuthHandlers,
  ],
})
export class AuthModule {
  constructor(registry: ModuleRegistry) {
    registry.register(authManifest);
  }
}
