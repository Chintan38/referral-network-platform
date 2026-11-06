import type { LookupItem, MasterLookups, SeniorityLevelItem } from '@rnp/shared';

/**
 * Keyword parser for the Magic Ask box. "Purchase manager or above at L&T" becomes
 * { department: Purchase and Procurement, level: Manager, companyText: "l and t" }.
 * The company text is resolved afterwards with fuzzy company search.
 */

/** Phrases that point at a department. The key is matched against the start of master names. */
const DEPARTMENT_PHRASES: Array<[string[], string]> = [
  [
    ['purchase', 'purchasing', 'procurement', 'buying', 'sourcing', 'vendor development'],
    'purchase',
  ],
  [['sales', 'business development', 'bd'], 'sales'],
  [['marketing', 'brand team'], 'marketing'],
  [['finance', 'accounts', 'accounting', 'treasury'], 'finance'],
  [
    ['hr', 'human resources', 'human resource', 'recruitment', 'talent acquisition'],
    'human resources',
  ],
  [['it', 'information technology', 'tech team'], 'information technology'],
  [['legal', 'compliance', 'company secretary'], 'legal'],
  [['operations', 'ops'], 'operations'],
  [['production', 'manufacturing', 'plant'], 'production'],
  [['quality', 'qa', 'qc'], 'quality'],
  [['r and d', 'rnd', 'research', 'research and development'], 'research'],
  [['supply chain', 'logistics', 'scm', 'warehouse'], 'supply chain'],
  [['customer service', 'customer support', 'support'], 'customer service'],
  [['admin', 'administration'], 'administration'],
  [['management', 'leadership'], 'management'],
];

/** Phrases that point at a seniority level, matched against the start of master names. */
const LEVEL_PHRASES: Array<[string[], string]> = [
  [['intern', 'trainee'], 'intern'],
  [['senior executive', 'sr executive'], 'senior executive'],
  [['executive', 'officer', 'associate'], 'executive'],
  [['assistant manager', 'asst manager', 'deputy manager'], 'assistant manager'],
  [['senior manager', 'sr manager'], 'senior manager'],
  [['general manager', 'gm', 'agm', 'dgm', 'head', 'hod'], 'general manager'],
  [['manager', 'team lead'], 'manager'],
  [['director', 'vp', 'vice president', 'avp', 'svp', 'evp'], 'director'],
  [
    [
      'ceo',
      'cfo',
      'cto',
      'coo',
      'cmo',
      'cio',
      'cxo',
      'md',
      'managing director',
      'chief',
      'president',
    ],
    'cxo',
  ],
  [['owner', 'founder', 'co founder', 'cofounder', 'promoter', 'proprietor'], 'owner'],
];

/** Words that carry no company information. "and" is kept: it is part of names like "L and T". */
const FILLER = [
  'or above',
  'and above',
  'or higher',
  'and higher',
  'level',
  'above',
  'plus',
  'department',
  'dept',
  'team',
  'someone',
  'somebody',
  'person',
  'people',
  'contact',
  'contacts',
  'introduction',
  'intro',
  'introduce',
  'need',
  'want',
  'looking',
  'for',
  'find',
  'reach',
  'connect',
  'with',
  'me',
  'my',
  'an',
  'a',
  'the',
  'at',
  'in',
  'of',
  'from',
  'to',
];

export interface ParsedQuery {
  department: LookupItem | null;
  seniorityLevel: SeniorityLevelItem | null;
  /** What is left after removing department, level and filler words. */
  companyText: string;
}

/** Lower case, "&" as "and", punctuation removed, single spaces. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function flatten(table: Array<[string[], string]>): Array<[string, string]> {
  return table.flatMap(([phrases, key]) =>
    phrases.map((phrase) => [phrase, key] as [string, string]),
  );
}

const DEPARTMENT_LIST = flatten(DEPARTMENT_PHRASES);
const LEVEL_LIST = flatten(LEVEL_PHRASES);
const FILLER_LIST = [...FILLER].sort((a, b) => b.length - a.length);

function removePhrase(text: string, phrase: string): string | null {
  const padded = ` ${text} `;
  const needle = ` ${phrase} `;
  if (!padded.includes(needle)) return null;
  return padded.replace(needle, ' ').trim().replace(/\s+/g, ' ');
}

function findByKey<T extends LookupItem>(items: T[], key: string): T | null {
  return items.find((item) => normalizeText(item.name).startsWith(key)) ?? null;
}

/**
 * Finds the longest phrase in the text that names an item: either the item's full master name
 * or a known phrase. Longest first, so "general manager" wins over "manager".
 */
function extract<T extends LookupItem>(
  text: string,
  items: T[],
  phrases: Array<[string, string]>,
): { item: T | null; rest: string } {
  const candidates: Array<[string, T]> = [];
  for (const item of items) candidates.push([normalizeText(item.name), item]);
  for (const [phrase, key] of phrases) {
    const item = findByKey(items, key);
    if (item) candidates.push([phrase, item]);
  }
  candidates.sort((a, b) => b[0].length - a[0].length);
  for (const [phrase, item] of candidates) {
    const rest = removePhrase(text, phrase);
    if (rest !== null) return { item, rest };
  }
  return { item: null, rest: text };
}

export function parseMagicQuery(query: string, lookups: MasterLookups): ParsedQuery {
  let text = normalizeText(query);
  const department = extract(text, lookups.departments, DEPARTMENT_LIST);
  text = department.rest;
  const level = extract(text, lookups.seniorityLevels, LEVEL_LIST);
  text = level.rest;
  for (const filler of FILLER_LIST) {
    for (let rest = removePhrase(text, filler); rest !== null; rest = removePhrase(text, filler)) {
      text = rest;
    }
  }
  return { department: department.item, seniorityLevel: level.item, companyText: text };
}
