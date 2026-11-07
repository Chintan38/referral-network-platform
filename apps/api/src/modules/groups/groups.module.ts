import { Module } from '@nestjs/common';
import { ModuleRegistry } from '../../core/index.js';
import { GroupsController } from './groups.controller.js';
import { groupsManifest } from './groups.manifest.js';
import { GroupsService } from './groups.service.js';

@Module({
  controllers: [GroupsController],
  providers: [GroupsService],
})
export class GroupsModule {
  constructor(registry: ModuleRegistry) {
    registry.register(groupsManifest);
  }
}
