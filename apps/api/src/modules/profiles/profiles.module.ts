import { Global, Module } from '@nestjs/common';
import { PROFILE_DIRECTORY } from '../../contracts/index.js';
import { ModuleRegistry, PersonalDataRegistry } from '../../core/index.js';
import { MemberConnectionsService } from './member-connections.service.js';
import { ProfilesController, PublicBrowseController } from './profiles.controller.js';
import { PROFILES_MODULE_KEY, profilesManifest } from './profiles.manifest.js';
import { ProfilesService } from './profiles.service.js';

/** Global so other modules can inject the PROFILE_DIRECTORY contract. */
@Global()
@Module({
  controllers: [ProfilesController, PublicBrowseController],
  providers: [
    ProfilesService,
    MemberConnectionsService,
    { provide: PROFILE_DIRECTORY, useExisting: ProfilesService },
  ],
  exports: [PROFILE_DIRECTORY],
})
export class ProfilesModule {
  constructor(
    registry: ModuleRegistry,
    personalData: PersonalDataRegistry,
    profiles: ProfilesService,
    memberConnections: MemberConnectionsService,
  ) {
    registry.register(profilesManifest);
    personalData.register({
      moduleKey: PROFILES_MODULE_KEY,
      export: async (userId) => ({
        socialLinks: await profiles.links(userId),
        memberConnections: await memberConnections.list(userId),
      }),
      erase: async (userId) => {
        await profiles.eraseFor(userId);
        await memberConnections.eraseFor(userId);
      },
    });
  }
}
