import enUsAff from '../../node_modules/dictionary-en/index.aff?raw';
import enUsDic from '../../node_modules/dictionary-en/index.dic?raw';
import enAuAff from '../../node_modules/dictionary-en-au/index.aff?raw';
import enAuDic from '../../node_modules/dictionary-en-au/index.dic?raw';
import enCaAff from '../../node_modules/dictionary-en-ca/index.aff?raw';
import enCaDic from '../../node_modules/dictionary-en-ca/index.dic?raw';
import enGbAff from '../../node_modules/dictionary-en-gb/index.aff?raw';
import enGbDic from '../../node_modules/dictionary-en-gb/index.dic?raw';
// nspell is browser-compatible but does not publish TypeScript declarations.
// @ts-expect-error -- the small interface below is the API surface we use.
import nspell from 'nspell';
import type { IssueDto } from '../messaging/protocol';
import type { Settings } from '../settings/schema';
import { fnvHash } from './hash';
import { isProtected, protectedRanges } from './protectedText';

interface SpellChecker {
  correct(word: string): boolean;
  suggest(word: string): string[];
}

type Dialect = Settings['dialect'];

const MAX_LOCAL_ISSUES = 100;
const WORD = /[\p{L}]+(?:['\u2019-][\p{L}]+)*/gu;

const COMMON_MISSPELLINGS: Readonly<Record<string, string>> = {
  accomodate: 'accommodate',
  adress: 'address',
  arent: "aren't",
  couldnt: "couldn't",
  didnt: "didn't",
  doesnt: "doesn't",
  dont: "don't",
  hadnt: "hadn't",
  hasnt: "hasn't",
  havent: "haven't",
  heres: "here's",
  isnt: "isn't",
  mustnt: "mustn't",
  shouldnt: "shouldn't",
  thats: "that's",
  theres: "there's",
  theyll: "they'll",
  theyre: "they're",
  theyve: "they've",
  wasnt: "wasn't",
  werent: "weren't",
  whats: "what's",
  whos: "who's",
  wouldnt: "wouldn't",
  youll: "you'll",
  youre: "you're",
  youve: "you've",
  becuase: 'because',
  buisness: 'business',
  carpark: 'car park',
  embarrased: 'embarrassed',
  freind: 'friend',
  messsage: 'message',
  neccessary: 'necessary',
  peice: 'piece',
  restaraunt: 'restaurant',
  restraunt: 'restaurant',
  resturant: 'restaurant',
  restaraunts: 'restaurants',
  restraunts: 'restaurants',
  resturants: 'restaurants',
  respose: 'response',
  responce: 'response',
  seperately: 'separately',
  tomorow: 'tomorrow',
  wendesday: 'Wednesday',
  acheive: 'achieve',
  recomend: 'recommend',
  comming: 'coming',
  untill: 'until',
  enviroment: 'environment',
  sucessful: 'successful',
  writting: 'writing',
  recieved: 'received',
  thier: 'their',
  wich: 'which',
  rember: 'remember',
  windw: 'window',
  alot: 'a lot',
  beleive: 'believe',
  definately: 'definitely',
  occured: 'occurred',
  recieve: 'receive',
  seperate: 'separate',
  teh: 'the',
  tommorow: 'tomorrow',
  wierd: 'weird',
};

// The bundled general dictionaries miss common software vocabulary. Prefer
// silence over turning a hostname into a hostage or a repo into a redo.
const TECHNICAL_TERMS = new Set([
  'appsec', 'async', 'auth', 'backend', 'backends', 'changelog', 'changelogs',
  'codebase', 'codebases', 'codegen', 'config', 'configs', 'devops', 'devsecops',
  'devs', 'ecommerce', 'frontend', 'frontends', 'hostname', 'hostnames', 'hotfix', 'hotfixes', 'linter',
  'linters', 'mitigations', 'navbar', 'navbars', 'repo', 'repos', 'rollout', 'rollouts',
]);

function lookup(table: Readonly<Record<string, string>>, word: string): string | undefined {
  // Text such as "constructor" must never retrieve an inherited property.
  return Object.hasOwn(table, word) ? table[word] : undefined;
}

const BRITISH_FORMS: Readonly<Record<string, string>> = {
  color: 'colour',
  colors: 'colours',
  colored: 'coloured',
  coloring: 'colouring',
  center: 'centre',
  centers: 'centres',
  centered: 'centred',
  organize: 'organise',
  organizes: 'organises',
  organized: 'organised',
  organizing: 'organising',
  recognize: 'recognise',
  recognizes: 'recognises',
  recognized: 'recognised',
  recognizing: 'recognising',
};

const AMERICAN_FORMS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(BRITISH_FORMS).map(([american, british]) => [british, american]),
);

const CANADIAN_FORMS: Readonly<Record<string, string>> = {
  color: 'colour',
  colors: 'colours',
  colored: 'coloured',
  coloring: 'colouring',
  center: 'centre',
  centers: 'centres',
  centered: 'centred',
  organise: 'organize',
  organises: 'organizes',
  organised: 'organized',
  organising: 'organizing',
  recognise: 'recognize',
  recognises: 'recognizes',
  recognised: 'recognized',
  recognising: 'recognizing',
};

const REGIONAL_FORMS: Readonly<Record<Dialect, Readonly<Record<string, string>>>> = {
  'en-US': AMERICAN_FORMS,
  'en-GB': BRITISH_FORMS,
  'en-CA': CANADIAN_FORMS,
  'en-AU': BRITISH_FORMS,
  // No maintained en-IN package is available, so Indian English uses the
  // British dictionary and spelling baseline documented in the prompt.
  'en-IN': BRITISH_FORMS,
};

const DIALECT_LABELS: Readonly<Record<Dialect, string>> = {
  'en-GB': 'British English',
  'en-US': 'American English',
  'en-CA': 'Canadian English',
  'en-AU': 'Australian English',
  'en-IN': 'Indian English',
};

const DICTIONARIES: Readonly<Record<Dialect, { aff: string; dic: string }>> = {
  'en-US': { aff: enUsAff, dic: enUsDic },
  'en-GB': { aff: enGbAff, dic: enGbDic },
  'en-CA': { aff: enCaAff, dic: enCaDic },
  'en-AU': { aff: enAuAff, dic: enAuDic },
  'en-IN': { aff: enGbAff, dic: enGbDic },
};

const SPELLERS = new Map<Dialect, SpellChecker>();

function getSpeller(dialect: Dialect): SpellChecker {
  const cached = SPELLERS.get(dialect);
  if (cached) return cached;
  const dictionary = DICTIONARIES[dialect];
  const checker = nspell(dictionary.aff, dictionary.dic) as SpellChecker;
  SPELLERS.set(dialect, checker);
  return checker;
}

function isMixedCase(word: string): boolean {
  const lower = word.toLocaleLowerCase('en');
  const title = lower[0]?.toLocaleUpperCase('en') + lower.slice(1);
  const upper = word.toLocaleUpperCase('en');
  return word !== lower && word !== title && word !== upper;
}

function isTitleCase(word: string): boolean {
  const lower = word.toLocaleLowerCase('en');
  return word === lower[0]?.toLocaleUpperCase('en') + lower.slice(1);
}

function matchCase(original: string, replacement: string): string {
  if (!isTitleCase(original)) return replacement;
  const first = replacement[0];
  return first ? first.toLocaleUpperCase('en') + replacement.slice(1) : replacement;
}

function editDistance(left: string, right: string): number {
  const previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let row = 1; row <= left.length; row++) {
    let diagonal = previous[0]!;
    previous[0] = row;
    for (let column = 1; column <= right.length; column++) {
      const above = previous[column]!;
      previous[column] = Math.min(
        previous[column]! + 1,
        previous[column - 1]! + 1,
        diagonal + (left[row - 1] === right[column - 1] ? 0 : 1),
      );
      diagonal = above;
    }
  }
  return previous[right.length]!;
}

function bestSuggestion(checker: SpellChecker, word: string): string | null {
  const suggestions = checker.suggest(word);
  // A case-only suggestion usually means the token is a known proper noun.
  if (suggestions.some((suggestion) => suggestion.toLocaleLowerCase('en') === word)) return null;
  const maxDistance = word.length >= 9 ? 3 : 2;
  // The dictionary can list a different word before the obvious missing
  // letter. Prefer close spellings with the same initial and preserve its
  // ranking for ties. Avoid turning ordinary text into an acronym or name.
  let best: string | null = null;
  let score = Infinity;
  for (const suggestion of suggestions) {
    if (!/^[a-z]+(?:['-][a-z]+)*$/.test(suggestion) || Math.abs(word.length - suggestion.length) > maxDistance) continue;
    const distance = editDistance(word, suggestion);
    if (distance > maxDistance) continue;
    const cost = distance + (word[0] === suggestion[0] ? 0 : 0.5);
    if (cost < score) {
      best = suggestion;
      score = cost;
    }
  }
  return best;
}

function makeIssue(
  original: string,
  replacement: string,
  start: number,
  occurrence: number,
  explanation: string,
): IssueDto {
  return {
    id: fnvHash(`spelling:${original}:${occurrence}:${replacement}`),
    type: 'spelling',
    start,
    end: start + original.length,
    original,
    replacement: matchCase(original, replacement),
    explanation,
  };
}

/**
 * Runs a deterministic, offline spelling pass over one checker chunk. The
 * dictionaries are imported as text assets so the background worker never
 * depends on Node's filesystem APIs.
 */
export function findLocalSpellingIssues(text: string, settings: Settings, protectedText = protectedRanges(text)): IssueDto[] {
  if (!settings.categories.spelling || text.trim() === '') return [];

  const checker = getSpeller(settings.dialect);
  const personal = new Set((settings.personalDictionary ?? []).map(normalisePersonalWord));
  const occurrences = new Map<string, number>();
  const regional = REGIONAL_FORMS[settings.dialect];
  const issues: IssueDto[] = [];

  WORD.lastIndex = 0;
  for (;;) {
    const match = WORD.exec(text);
    if (!match) break;
    const original = match[0];
    const start = match.index;
    const end = start + original.length;
    if (isProtected(start, end, protectedText)) continue;
    if (original.length > 64 || original.includes('-') || /[^\x00-\x7F\u2019]/.test(original)) continue;
    if (original.length > 1 && original === original.toLocaleUpperCase('en')) continue;
    if (isMixedCase(original)) continue;

    const normalized = original.replaceAll('\u2019', "'").toLocaleLowerCase('en');
    if (personal.has(normalized) || TECHNICAL_TERMS.has(normalized)) continue;
    // Leave this homophone to the clause rule. A wether is also a sheep.
    if (normalized === 'wether') continue;

    const dialectForm = lookup(regional, normalized);
    let replacement = lookup(COMMON_MISSPELLINGS, normalized) ?? dialectForm;
    let explanation = 'Possible spelling mistake.';
    if (dialectForm) {
      explanation = `Use the ${DIALECT_LABELS[settings.dialect]} spelling.`;
    }

    if (!replacement) {
      // Capitalised unknown words are overwhelmingly names, products or places.
      if (isTitleCase(original) || normalized.length < 4 || checker.correct(normalized)) continue;
      // An extra trailing keystroke can look like a plural to the dictionary.
      // A singular verb immediately afterwards gives us stronger evidence.
      const stem = normalized.slice(0, -1);
      replacement = /^(?: +)(?:is|has|was|does)\b/i.test(text.slice(end)) && checker.correct(stem)
        ? stem
        : bestSuggestion(checker, normalized) ?? undefined;
    }
    if (!replacement || replacement === normalized) continue;

    const occurrence = (occurrences.get(normalized) ?? 0) + 1;
    occurrences.set(normalized, occurrence);
    issues.push(makeIssue(original, replacement, start, occurrence, explanation));
    if (issues.length >= MAX_LOCAL_ISSUES) break;
  }

  return issues;
}

function overlaps(left: IssueDto, right: IssueDto): boolean {
  return left.start < right.end && right.start < left.end;
}

function normalisePersonalWord(word: string): string {
  return word.replaceAll('\u2019', "'").toLocaleLowerCase('en');
}

/** A model does not get to override the user's explicit dictionary choice. */
export function filterPersonalDictionaryIssues(
  issues: IssueDto[],
  settings: Settings,
): IssueDto[] {
  const personal = new Set((settings.personalDictionary ?? []).map(normalisePersonalWord));
  if (personal.size === 0) return issues;
  return issues.filter(
    (issue) => issue.type !== 'spelling' || !personal.has(normalisePersonalWord(issue.original)),
  );
}

/** Deterministic local spelling takes precedence over uncertain model output. */
export function mergeLocalSpellingIssues(
  localIssues: IssueDto[],
  modelIssues: IssueDto[],
): IssueDto[] {
  const merged = [
    ...localIssues,
    ...modelIssues.filter(
      (modelIssue) => !localIssues.some((localIssue) => overlaps(localIssue, modelIssue)),
    ),
  ];
  return merged.sort((left, right) => left.start - right.start || left.end - right.end);
}

function preservedWords(value: string) {
  // Compare whole words. A phrase such as "is willing" cannot stand in
  // for "will". Expand contractions before testing for lost negation.
  return value.replaceAll('’', "'")
    .replace(/\bwon'?t\b/g, 'will not')
    .replace(/\b(?:can'?t|cannot)\b/g, 'can not')
    .replace(/\b(could|would|should|must|might|does|did|do|is|was|were|are|has|had|have)n'?t\b/g, '$1 not')
    .match(/\b(?:should|could|would|must|might|will|shall|can|may|not|never)\b/g)?.join(' ') ?? '';
}

// British English permits either singular or plural agreement with many
// collective nouns. Check the surrounding text even if the model quoted
// just the verb or, at the other extreme, a whole sentence.
const COLLECTIVE_AGREEMENT = /\b(team|jury|committee|family|government|council|board|staff|group|crew|audience|band|club|management|company|cast|union|class) (is|are|has|have|was|were)\b/gi;
const COUNTERPART = new Map([
  ['is', 'are'], ['are', 'is'], ['has', 'have'], ['have', 'has'], ['was', 'were'], ['were', 'was'],
]);

function changesCollectiveAgreement(before: string, source: string, target: string): boolean {
  const prefix = before.slice(-32).toLowerCase();
  for (const match of (prefix + source).matchAll(COLLECTIVE_AGREEMENT)) {
    if (match.index + match[0].length <= prefix.length) continue;
    if ((prefix + target).includes(match[1] + ' ' + COUNTERPART.get(match[2]!))) return true;
  }
  return false;
}

/** A proofreader must not turn an obligation into a fact, rename a place,
 * negate a claim or silently substitute a synonym for a valid word. More
 * extensive changes belong in the explicitly requested rewrite tools. */
function changesMeaning(text: string, issue: IssueDto, settings: Settings): boolean {
  const { start, original, replacement } = issue;
  const before = text.slice(0, start);
  const source = original.toLowerCase();
  const target = replacement.toLowerCase();
  if (source === target) return false;
  if (settings.dialect !== 'en-US' && changesCollectiveAgreement(before, source, target)) return true;

  // Don't change a name embedded in a sentence. Allow the model to fix
  // grammar around it if the actual name survives the replacement.
  const retained = new Set(replacement.match(/\b[A-Z][a-z]{2,}\b/g));
  for (const word of original.matchAll(/\b[A-Z][a-z]{2,}\b/g)) {
    const prefix = text.slice(0, start + word.index);
    if (prefix.trim() && !/[.!?\n]\s*$/.test(prefix) && !retained.has(word[0])) return true;
  }
  if (preservedWords(source) !== preservedWords(target)) return true;
  const pronouns = /\b(?:i|you|he|she|we|they)\b/g;
  const subjects = source.match(pronouns);
  if (subjects && subjects.join(' ') !== target.match(pronouns)?.join(' ')) return true;
  if (/\b(?:suggest|recommend|require|request|insist|demand|ask)(?:s|ed)? (?:that )?(?:he|she|it) $/i.test(before)
      && /^(?:have|be|do)\b/i.test(source) && /^(?:has|is|does)\b/i.test(target)) return true;

  if (settings.strictness !== 'standard') return false;
  // Dropping a qualifier can change the terms of a request. Removing a
  // repeated word is handled separately by the deterministic checker.
  if (source.startsWith(target + ' ') && source.slice(target.length).trim().includes(' ')) return true;
  // A possessive determiner says nothing about how many things are owned.
  // Leave the number alone when it is the only proposed change.
  if (source === target + 's' || target === source + 's') {
    if (/\b(?:their|my|our|your|his|her|its) [a-z]+$/i.test(before + source)) return true;
  }
  // Distant substitutions of a correctly spelt noun, for example
  // "company" to "firm", are unlikely to be proofreading corrections.
  if (/^[a-z]{5,48}$/.test(source) && /^[a-z]{3,48}$/.test(target)
      && editDistance(source, target) > Math.max(3, Math.floor(source.length / 3))
      && getSpeller(settings.dialect).correct(source)) return true;
  return false;
}

/** A model can quote just one token inside a URL or invent neighbouring
 * words. Check the proposed edit against the entire original passage. */
export function filterContextualIssues(text: string, issues: IssueDto[], local: IssueDto[], settings: Settings) {
  const protectedText = protectedRanges(text);
  for (const m of text.matchAll(/\b(?:could|should|would|might|must) of course\b|\b(?:had had|that that)\b|\byour welcome (?!(?:to|back|here|anytime)\b)\w+/gi)) {
    protectedText.push({start:m.index,end:m.index + m[0].length});
  }
  for (const fix of local) {
    // Re-evaluate the following word after its article, determiner or
    // auxiliary has been fixed. "didnt mean" must not become "didn't meant".
    if (/^(?:a|an|their|your|its|[a-z]+n['’]t)$/i.test(fix.replacement)) {
      const next = text.slice(fix.end).match(/^\s+\w+/);
      if (next) protectedText.push({start:fix.end, end:fix.end+next[0].length});
    }
  }
  return filterPersonalDictionaryIssues(issues,settings).filter(issue => {
    const { start, end, original, replacement } = issue;
    if (isProtected(start,end,protectedText)) return false;
    if (changesMeaning(text, issue, settings)) return false;
    // The model's first occurrence of "i" may be inside an earlier word.
    // Never apply a quoted word to part of a different word.
    if (/^[\p{L}\p{N}]/u.test(original) && /[\p{L}\p{N}_]$/u.test(text.slice(0,start))) return false;
    if (/[\p{L}\p{N}]$/u.test(original) && /^[\p{L}\p{N}_]/u.test(text.slice(end))) return false;
    const lower = replacement.toLowerCase();
    if (lookup(REGIONAL_FORMS[settings.dialect], lower) === original.toLowerCase()) return false;
    if (issue.type === 'spelling' && TECHNICAL_TERMS.has(original.toLowerCase())) return false;
    if (settings.strictness === 'standard') {
      const before = text.slice(0,start).trimEnd().split(/\s+/).pop();
      const after = text.slice(end).trimStart().split(/\s+/)[0];
      if (before && lower.startsWith(before.toLowerCase()+' ') && !original.toLowerCase().startsWith(before.toLowerCase()+' ')) return false;
      if (after && lower.endsWith(' '+after.toLowerCase()) && !original.toLowerCase().endsWith(' '+after.toLowerCase())) return false;
      // A full-sentence change of tense needs a writer's judgement.
      if (original.split(/\s+/).length >= 4 && /\b(have|has|had) \w+/i.test(replacement) && !/\b(have|has|had)\b/i.test(original)) return false;
    }
    return true;
  });
}
