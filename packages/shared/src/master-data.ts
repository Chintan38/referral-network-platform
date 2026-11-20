/**
 * Master data: helpers and API response shapes for companies, aliases and lookup lists.
 *
 * Company names are matched on a normalized form so that "L&T", "L & T" and "L and T" are the
 * same text, and legal suffixes ("Ltd", "Pvt Ltd", "Limited") do not affect matching. The API
 * stores this form in company_aliases.normalized and the web app uses it for autocomplete.
 */

const LEGAL_SUFFIXES = new Set([
  'co',
  'company',
  'corp',
  'corporation',
  'inc',
  'limited',
  'llc',
  'llp',
  'ltd',
  'plc',
  'private',
  'pvt',
]);

/** Lower-case, accent-free, "&" spelled "and", punctuation removed, legal suffixes dropped. */
export function normalizeCompanyName(name: string): string {
  const words = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  while (words.length > 1 && LEGAL_SUFFIXES.has(words[words.length - 1]!)) words.pop();
  return words.join(' ');
}

/** URL-safe slug, for example "Larsen & Toubro Ltd" -> "larsen-and-toubro". */
export function slugify(name: string): string {
  return normalizeCompanyName(name).replace(/ /g, '-');
}

export interface LookupItem {
  id: string;
  name: string;
}

export interface SeniorityLevelItem extends LookupItem {
  /** Higher rank = more senior. Matching uses "rank at or above". */
  rank: number;
}

export interface CityItem extends LookupItem {
  state: string;
  country: string;
}

/** GET /v1/master/lookups */
export interface MasterLookups {
  industries: LookupItem[];
  departments: LookupItem[];
  seniorityLevels: SeniorityLevelItem[];
  cities: CityItem[];
  /** General business categories: Schools, Hospitals, Pharmacies, Real Estate... */
  businessCategories: LookupItem[];
}

/** Item of GET /v1/master/companies?q= */
export interface CompanySummary {
  id: string;
  name: string;
  slug: string;
  isVerified: boolean;
  industry: LookupItem | null;
  city: CityItem | null;
  /** The alias that matched the query best. */
  matchedAlias: string;
  /** Trigram similarity of the query and the alias, 0..1. */
  score: number;
}

export interface GroupCityView {
  id: string;
  city: CityItem;
  chapters: LookupItem[];
}

/** Item of GET /v1/master/groups */
export interface BusinessGroupView {
  id: string;
  name: string;
  slug: string;
  website: string | null;
  /** Group logo, shown on the badges of verified members. */
  logoUrl: string | null;
  cities: GroupCityView[];
}

/** Where an uploaded image is served. The API returns these paths; the web app shows them. */
export function fileUrl(fileId: string | null | undefined): string | null {
  return fileId ? `/v1/files/${fileId}` : null;
}

/** Images members may upload: profile photos and logos. */
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const IMAGE_MAX_BYTES = 2 * 1024 * 1024;

/** PDF documents, for example a product catalogue on a digital card. */
export const DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
