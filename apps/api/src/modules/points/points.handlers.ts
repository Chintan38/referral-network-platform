import { Inject, Injectable } from '@nestjs/common';
import type { DomainEvent } from '@rnp/plugin-sdk';
import type { Outcome } from '@rnp/shared';
import {
  MASTER_DATA,
  NETWORK_RELATIONS,
  type IntroductionFacts,
  type MasterDataReader,
  type NetworkRelations,
} from '../../contracts/index.js';
import { HandlesEvent, SettingsService, UsersService } from '../../core/index.js';
import { pointsSettings as S } from './points.manifest.js';
import { PointsService } from './points.service.js';

const POSITIVE: Outcome[] = ['INTRO_DONE', 'BUSINESS_CLOSED'];
const REBUILD_PAGE = 500;

/**
 * Turns platform events into ledger entries. Anti-cheat: introduction and business points
 * need both members to confirm; every entry is keyed so a retried event never pays twice.
 */
@Injectable()
export class PointsHandlers {
  constructor(
    private readonly points: PointsService,
    private readonly settings: SettingsService,
    private readonly users: UsersService,
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    @Inject(NETWORK_RELATIONS) private readonly network: NetworkRelations,
  ) {}

  @HandlesEvent('intro.accepted', 'points.intro-accepted')
  async onIntroAccepted(event: DomainEvent<'intro.accepted'>): Promise<void> {
    const { introductionId, holderId, askerId } = event.payload;
    await this.acceptedPoints(
      { id: introductionId, holderId, askerId },
      new Date(event.occurredAt),
    );
  }

  @HandlesEvent('intro.confirmed', 'points.intro-confirmed')
  async onIntroConfirmed(event: DomainEvent<'intro.confirmed'>): Promise<void> {
    const p = event.payload;
    await this.confirmedPoints(
      {
        id: p.introductionId,
        askerId: p.askerId,
        holderId: p.holderId,
        askerOutcome: p.askerOutcome,
        holderOutcome: p.holderOutcome,
        dealValue: p.dealValue,
      },
      new Date(event.occurredAt),
    );
  }

  @HandlesEvent('testimonial.approved', 'points.testimonial-approved')
  async onTestimonialApproved(event: DomainEvent<'testimonial.approved'>): Promise<void> {
    const { testimonialId, subjectId, authorId } = event.payload;
    await this.points.award({
      userId: subjectId,
      rule: 'TESTIMONIAL_RECEIVED',
      points: (await this.points.ruleValues()).TESTIMONIAL_RECEIVED,
      counterpartId: authorId,
      sourceType: 'testimonial',
      sourceId: testimonialId,
      key: `TESTIMONIAL_RECEIVED:${testimonialId}`,
    });
  }

  /** A moderator upheld a report and chose to penalise the member responsible. */
  @HandlesEvent('report.resolved', 'points.report-penalty')
  async onReportResolved(event: DomainEvent<'report.resolved'>): Promise<void> {
    const p = event.payload;
    if (p.outcome !== 'UPHELD' || !p.penalize || !p.ownerId) return;
    await this.points.award({
      userId: p.ownerId,
      rule: 'SPAM_REPORT_UPHELD',
      points: (await this.points.ruleValues()).SPAM_REPORT_UPHELD,
      sourceType: p.targetType.toLowerCase(),
      sourceId: p.targetId,
      // One penalty per piece of content, however many members reported it.
      key: `SPAM_REPORT_UPHELD:${p.targetType}:${p.targetId}`,
      note: p.note,
    });
  }

  /** Name, photo, designation, city and a company earn the profile bonus once. */
  @HandlesEvent('user.profile_updated', 'points.profile-complete')
  async onProfileUpdated(event: DomainEvent<'user.profile_updated'>): Promise<void> {
    const { userId } = event.payload;
    const [profile, companies] = await Promise.all([
      this.users.profiles([userId]).then((m) => m.get(userId)),
      this.masterData.primaryCompanies([userId]),
    ]);
    const complete =
      profile?.fullName &&
      profile.photoFileId &&
      profile.designation &&
      profile.cityId &&
      companies.has(userId);
    if (!complete) return;
    await this.points.award({
      userId,
      rule: 'PROFILE_COMPLETE',
      points: (await this.points.ruleValues()).PROFILE_COMPLETE,
      sourceType: 'profile',
      sourceId: userId,
      key: `PROFILE_COMPLETE:${userId}`,
    });
  }

  /**
   * Adds the entries past introductions should have earned. Safe to repeat: existing keys are
   * skipped. Returns the number of entries added.
   */
  async rebuild(): Promise<number> {
    let added = 0;
    let after: string | null = null;
    for (;;) {
      const page: IntroductionFacts[] = await this.network.introductionsAfter(after, REBUILD_PAGE);
      if (page.length === 0) break;
      for (const intro of page) {
        added += await this.acceptedPoints(intro, intro.createdAt);
        if (intro.askerOutcome && intro.holderOutcome) {
          added += await this.confirmedPoints(
            { ...intro, askerOutcome: intro.askerOutcome, holderOutcome: intro.holderOutcome },
            intro.createdAt,
          );
        }
      }
      after = page[page.length - 1]!.id;
    }
    this.points.logRebuild(added);
    return added;
  }

  private async acceptedPoints(
    intro: { id: string; holderId: string; askerId: string },
    at: Date,
  ): Promise<number> {
    const awarded = await this.points.award({
      userId: intro.holderId,
      rule: 'INTRO_ACCEPTED',
      points: (await this.points.ruleValues()).INTRO_ACCEPTED,
      counterpartId: intro.askerId,
      sourceType: 'introduction',
      sourceId: intro.id,
      key: `INTRO_ACCEPTED:${intro.id}`,
      at,
    });
    return awarded === null ? 0 : 1;
  }

  private async confirmedPoints(
    intro: {
      id: string;
      askerId: string;
      holderId: string;
      askerOutcome: Outcome;
      holderOutcome: Outcome;
      dealValue: number | null;
    },
    at: Date,
  ): Promise<number> {
    // Both members must confirm the introduction happened.
    if (!POSITIVE.includes(intro.askerOutcome) || !POSITIVE.includes(intro.holderOutcome)) {
      return 0;
    }
    const values = await this.points.ruleValues();
    let added = 0;
    const given = await this.points.award({
      userId: intro.holderId,
      rule: 'INTRO_GIVEN',
      points: values.INTRO_GIVEN,
      counterpartId: intro.askerId,
      sourceType: 'introduction',
      sourceId: intro.id,
      key: `INTRO_GIVEN:${intro.id}`,
      at,
    });
    if (given !== null) added += 1;
    if (intro.askerOutcome === 'BUSINESS_CLOSED' && intro.holderOutcome === 'BUSINESS_CLOSED') {
      const perLakh = await this.settings.getNumber(S.businessPerLakh);
      const bonus = perLakh > 0 ? Math.floor((intro.dealValue ?? 0) / 100_000) * perLakh : 0;
      const closed = await this.points.award({
        userId: intro.holderId,
        rule: 'BUSINESS_CLOSED',
        points: values.BUSINESS_CLOSED + bonus,
        counterpartId: intro.askerId,
        sourceType: 'introduction',
        sourceId: intro.id,
        key: `BUSINESS_CLOSED:${intro.id}`,
        at,
      });
      if (closed !== null) added += 1;
    }
    return added;
  }
}
