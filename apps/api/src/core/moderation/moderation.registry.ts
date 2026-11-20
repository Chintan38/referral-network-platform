import { Injectable } from '@nestjs/common';

/** What a moderator sees of reported or recent content. Never contact details of a Give. */
export interface ModerationItem {
  /** The member responsible for the content (the one penalised when a report is upheld). */
  ownerId: string | null;
  title: string;
  text: string;
  /** Page in the web app where the content appears, when there is one. */
  href: string | null;
  /** False once it was taken down. */
  visible: boolean;
}

/**
 * A kind of content members can report and moderators can take down, for example an ask or a
 * testimonial. The module that owns the content registers it at startup, so the moderation
 * tools never read other modules' tables.
 */
export interface ModerationTarget {
  /** Stable type key, for example ASK. */
  type: string;
  moduleKey: string;
  label: string;
  describe(id: string): Promise<ModerationItem | null>;
  /** Hides or closes the content. Must be idempotent. */
  takeDown(id: string, reason: string, actorUserId: string): Promise<void>;
  /** Newest ids for the proactive review queue; omitted for content reviewed only on report. */
  recent?(limit: number): Promise<string[]>;
}

@Injectable()
export class ModerationRegistry {
  private readonly targets = new Map<string, ModerationTarget>();

  register(target: ModerationTarget): void {
    if (this.targets.has(target.type)) {
      throw new Error(`Moderation target "${target.type}" is already registered`);
    }
    this.targets.set(target.type, target);
  }

  get(type: string): ModerationTarget | undefined {
    return this.targets.get(type);
  }

  all(): ModerationTarget[] {
    return [...this.targets.values()];
  }
}
