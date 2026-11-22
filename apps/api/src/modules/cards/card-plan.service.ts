import { HttpStatus, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { FREE_MY_THEMES, PRO_MY_THEMES, type CardPlanView } from '@rnp/shared';
import { PLAN_ENTITLEMENTS, type PlanEntitlements } from '../../contracts/index.js';
import { ApiError, AuthorizationService, SettingsService } from '../../core/index.js';
import { cardsPermissions } from './cards.manifest.js';

export const CARDS_PRO_FEATURE = 'cards.pro';

/**
 * Who has the Pro card features (premium themes, full editing, custom CSS, more My Themes).
 * Pro comes from a paid plan once payments exist (PLAN_ENTITLEMENTS), from the cards.pro
 * permission (granted through a role), or for everyone when the setting is on.
 */
@Injectable()
export class CardPlanService {
  constructor(
    private readonly authz: AuthorizationService,
    private readonly settings: SettingsService,
    private readonly moduleRef: ModuleRef,
  ) {}

  private entitlements(): PlanEntitlements | null {
    try {
      return this.moduleRef.get<PlanEntitlements>(PLAN_ENTITLEMENTS, { strict: false });
    } catch {
      return null;
    }
  }

  async isPro(userId: string): Promise<boolean> {
    if (await this.settings.getBoolean('cards.pro_for_everyone')) return true;
    if (await this.authz.can(userId, cardsPermissions.pro)) return true;
    return (await this.entitlements()?.has(userId, CARDS_PRO_FEATURE)) ?? false;
  }

  /** Saved themes come from the member's plan when plans exist, otherwise from Pro or free. */
  async planFor(userId: string): Promise<CardPlanView> {
    const pro = await this.isPro(userId);
    const limits = await this.entitlements()?.limitsOf(userId);
    const fallback = pro ? PRO_MY_THEMES : FREE_MY_THEMES;
    // Pro from a role or the "for everyone" setting is never held back by the free plan.
    const fromPlan = limits?.myThemes ?? fallback;
    return { pro, maxMyThemes: pro ? Math.max(fromPlan, PRO_MY_THEMES) : fromPlan };
  }

  /** Throws 403 PLAN_REQUIRED with the features that need Pro. */
  async requirePro(userId: string, features: string[]): Promise<void> {
    if (features.length === 0 || (await this.isPro(userId))) return;
    throw new ApiError(
      HttpStatus.FORBIDDEN,
      'PLAN_REQUIRED',
      `These need the Pro plan: ${features.join(', ')}`,
      { features },
    );
  }
}
