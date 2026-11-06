import { Inject, Injectable } from '@nestjs/common';
import type { MasterLookups, PersonSummary, TargetView } from '@rnp/shared';
import {
  MASTER_DATA,
  PROFILE_DIRECTORY,
  type CompanyRef,
  type MasterDataReader,
  type ProfileDirectory,
} from '../../contracts/index.js';

export interface TargetIds {
  companyId: string | null;
  categoryId?: string | null;
  cityId?: string | null;
  departmentId: string | null;
  seniorityLevelId: string | null;
}

/** Names needed to render a batch of rows, loaded once per request. */
export interface ViewContext {
  lookups: MasterLookups;
  companies: Map<string, CompanyRef>;
  people: Map<string, PersonSummary>;
}

/**
 * Turns stored ids into display data through the MASTER_DATA and PROFILE_DIRECTORY contracts.
 * Network code never reads master or profile tables itself.
 */
@Injectable()
export class NetworkViews {
  constructor(
    @Inject(MASTER_DATA) private readonly masterData: MasterDataReader,
    @Inject(PROFILE_DIRECTORY) private readonly directory: ProfileDirectory,
  ) {}

  async context(companyIds: Array<string | null>, userIds: string[] = []): Promise<ViewContext> {
    const [lookups, companies, people] = await Promise.all([
      this.masterData.lookups(),
      this.masterData.companies(companyIds.filter((id): id is string => Boolean(id))),
      this.directory.summaries(userIds),
    ]);
    return { lookups, companies, people };
  }

  target(ctx: ViewContext, ids: TargetIds): TargetView {
    const company = ids.companyId ? ctx.companies.get(ids.companyId) : undefined;
    return {
      company: ids.companyId
        ? company
          ? { id: company.id, name: company.name }
          : { id: ids.companyId, name: 'Unknown company' }
        : null,
      category: ids.categoryId
        ? (ctx.lookups.businessCategories.find((c) => c.id === ids.categoryId) ?? null)
        : null,
      city: ids.cityId ? (ctx.lookups.cities.find((c) => c.id === ids.cityId) ?? null) : null,
      department: ids.departmentId
        ? (ctx.lookups.departments.find((d) => d.id === ids.departmentId) ?? null)
        : null,
      seniorityLevel: ids.seniorityLevelId
        ? (ctx.lookups.seniorityLevels.find((l) => l.id === ids.seniorityLevelId) ?? null)
        : null,
    };
  }

  /** Erased members keep a neutral placeholder so old chats still read sensibly. */
  person(ctx: ViewContext, userId: string): PersonSummary {
    return (
      ctx.people.get(userId) ?? {
        userId,
        name: 'Former member',
        designation: null,
        companyName: null,
        cityName: null,
        photoUrl: null,
      }
    );
  }
}

/**
 * "Purchase and Procurement, Manager or above, at L&T"
 * "Pharmacies, Vadodara" (an ask for a business category in a city)
 */
export function describeTarget(target: TargetView): string {
  const parts: string[] = [];
  if (target.department) parts.push(target.department.name);
  if (target.seniorityLevel) parts.push(`${target.seniorityLevel.name} or above`);
  if (target.company) {
    parts.push(`at ${target.company.name}${target.category ? ` (${target.category.name})` : ''}`);
  } else if (target.category) {
    parts.push(parts.length > 0 ? `in ${target.category.name}` : target.category.name);
  }
  if (target.city) parts.push(target.city.name);
  return parts.join(', ');
}

/** "Asha Mehta (Purchase Manager, Mehta Exports)" */
export function describePerson(person: PersonSummary): string {
  const details = [person.designation, person.companyName].filter(Boolean).join(', ');
  return details ? `${person.name} (${details})` : person.name;
}
