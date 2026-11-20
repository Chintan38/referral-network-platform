import './admin.events.js';
import { Inject, Module } from '@nestjs/common';
import { PROFILE_DIRECTORY, type ProfileDirectory } from '../../contracts/index.js';
import {
  ModerationRegistry,
  ModuleRegistry,
  PersonalDataRegistry,
  UsersService,
} from '../../core/index.js';
import {
  AdminModerationController,
  AdminStatsController,
  AdminSupportController,
  AnnouncementsController,
  ReportsController,
  SupportController,
} from './admin.controller.js';
import { ADMIN_MODULE_KEY, adminManifest } from './admin.manifest.js';
import { AnnouncementsService } from './announcements.service.js';
import { ReportsService } from './reports.service.js';
import { SupportService } from './support.service.js';

@Module({
  controllers: [
    ReportsController,
    AdminModerationController,
    AnnouncementsController,
    SupportController,
    AdminSupportController,
    AdminStatsController,
  ],
  providers: [ReportsService, SupportService, AnnouncementsService],
})
export class AdminModule {
  constructor(
    registry: ModuleRegistry,
    personalData: PersonalDataRegistry,
    moderation: ModerationRegistry,
    users: UsersService,
    @Inject(PROFILE_DIRECTORY) directory: ProfileDirectory,
    reports: ReportsService,
    support: SupportService,
  ) {
    registry.register(adminManifest);
    personalData.register({
      moduleKey: ADMIN_MODULE_KEY,
      export: async (userId) => ({
        reports: await reports.exportFor(userId),
        supportTickets: await support.exportFor(userId),
      }),
      erase: async (userId) => {
        await reports.eraseFor(userId);
        await support.eraseFor(userId);
      },
    });
    // Members can be reported too; upholding blocks the account.
    moderation.register({
      type: 'MEMBER',
      moduleKey: ADMIN_MODULE_KEY,
      label: 'Member',
      describe: async (userId) => {
        const [profile, people] = await Promise.all([
          users.profiles([userId]).then((m) => m.get(userId)),
          directory.summaries([userId]),
        ]);
        const person = people.get(userId);
        if (!profile || !person) return null;
        return {
          ownerId: userId,
          title: person.name,
          text: [[person.designation, person.companyName].filter(Boolean).join(', '), profile.bio]
            .filter(Boolean)
            .join('\n'),
          href: `/people/${userId}`,
          visible: profile.active,
        };
      },
      takeDown: async (userId, reason, actorUserId) => {
        const profile = (await users.profiles([userId])).get(userId);
        if (!profile?.active) return;
        await users.setStatus(userId, 'BLOCKED', actorUserId, reason);
      },
    });
  }
}
