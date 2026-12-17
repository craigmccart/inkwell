import type { IssueDto, IssueType } from '../messaging/protocol';
import type { Settings } from '../settings/schema';
import { fnvHash } from './hash';

interface TextRange {
  start: number;
  end: number;
}

const PROTECTED_PATTERNS = [
  /(?:https?:\/\/|www\.)[^\s<>"']+/giu,
  /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu,
  /`[^`\r\n]*`/g,
  /\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+(?:\([^\r\n)]*\))?/g,
] as const;

function protectedRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  for (const pattern of PROTECTED_PATTERNS) {
    pattern.lastIndex = 0;
    for (;;) {
      const match = pattern.exec(text);
      if (!match) break;
      ranges.push({ start: match.index, end: match.index + match[0].length });
      if (match[0].length === 0) pattern.lastIndex++;
    }
  }
  return ranges;
}

function overlapsProtected(start: number, end: number, ranges: TextRange[]): boolean {
  return ranges.some((range) => start < range.end && range.start < end);
}

function matchCase(original: string, replacement: string): string {
  const first = original[0];
  if (first && first === first.toLocaleUpperCase('en')) {
    return replacement[0]!.toLocaleUpperCase('en') + replacement.slice(1);
  }
  return replacement;
}

function makeIssue(
  type: IssueType,
  original: string,
  replacement: string,
  start: number,
  explanation: string,
): IssueDto {
  return {
    id: fnvHash(`${type}:${original}:${start}:${replacement}`),
    type,
    start,
    end: start + original.length,
    original,
    replacement: matchCase(original, replacement),
    explanation,
  };
}

/**
 * A deliberately small rule set for mistakes that can be corrected without
 * guessing at the writer's meaning. Context-heavy grammar stays with the LLM.
 */
export function findLocalRuleIssues(text: string, settings: Settings): IssueDto[] {
  const protectedText = protectedRanges(text);
  const issues: IssueDto[] = [];
  const add = (issue: IssueDto): void => {
    if (overlapsProtected(issue.start, issue.end, protectedText)) return;
    if (issues.some((current) => current.start < issue.end && issue.start < current.end)) return;
    issues.push(issue);
  };

  if (settings.categories.grammar) {
    // Require adjacent words on one line. Repetition such as "had had" may be intentional.
    for (const match of text.matchAll(/\b(the|a|an|and|to|in|for|is|has|was|with|on|of|from|that’s|are)[ \t]+\1\b/giu)) {
      add(makeIssue('grammar', match[0], match[1]!, match.index, 'Remove the repeated word.'));
    }
    const agreement: Record<string, string> = {
      'they was':'were', 'we was':'were', 'you was':'were', 'i is':'am',
      'they is':'are', 'we is':'are', 'you is':'are', 'he are':'is', 'she are':'is', 'it are':'is',
      'he have':'has', 'she have':'has', 'it have':'has', 'they has':'have', 'we has':'have', 'i has':'have',
      'he do':'does', 'she do':'does', 'it do':'does', 'they does':'do', 'we does':'do',
    };
    for (const match of text.matchAll(/\b(I|you|he|she|it|we|they) (is|are|was|have|has|do|does)\b/gi)) {
      const replacement = agreement[match[0].toLowerCase()];
      if (!replacement || /\b(?:if|that|should|insist|suggest|require|let|did|would|could|can|will|does|do|must) $/i.test(text.slice(0,match.index))) continue;
      add(makeIssue('grammar', match[2]!, replacement, match.index + match[1]!.length + 1, 'Match the verb to its subject.'));
    }
    // Restrict article rules to ordinary words with predictable pronunciation.
    for (const match of text.matchAll(/\b(a|an) ([a-z]{3,})\b/gi)) {
      const word = match[2]!;
      if (word !== word.toLowerCase() || /^(?:uni|use|usu|user|euro|ewe|one|once|hon|hour|heir|herb|hist|ubiq|ut[ie]|uk|url|ui|ufo)/.test(word)) continue;
      const article = /^[aeiou]/.test(word) ? 'an' : 'a';
      if (article !== match[1]!.toLowerCase()) add(makeIssue('grammar',match[1]!,article,match.index,'Choose the article by the next sound.'));
    }
    for (const m of text.matchAll(/\b(your)(?= (?:going to|doing (?:well|great)|absolutely right|late for|very (?:kind|welcome))\b)/gi)) {
      add(makeIssue('grammar', m[0], "you're", m.index, 'Use the contraction for “you are”.'));
    }
    for (const m of text.matchAll(/\bwether(?= (?:or not|the|we|you|they|she|he|it|this|that)\b)/gi)) {
      add(makeIssue('grammar', m[0], 'whether', m.index, 'Use “whether” to introduce a question or choice.'));
    }
    // Only unambiguous first-person constructions; leave Roman numerals and
    // code identifiers alone. This also covers lowercase contractions.
    for (const match of text.matchAll(/\bi(?=['’](?:m|ve|ll|d)\b|\s+(?:am|was|wasn't|have|had|will|would|can|could|should|must|might|do|did|don't|didn't|think|know|want|need|feel|hope|like|love|went|saw|said|read|wrote|write|found|sent|received|plan|agree|ask|asked|tried|forgot|work|worked|wish)\b)/gu)) {
      add(makeIssue('grammar', 'i', 'I', match.index, 'Capitalise the personal pronoun “I”.'));
    }
    for (const match of text.matchAll(/\btheir(?=\s+(?:is|are|was|were|seems?|appears?)\b)/giu)) {
      add(makeIssue('grammar', match[0], 'there', match.index, 'Use “there” in this construction.'));
    }
    for (const match of text.matchAll(/\byour(?=\s+welcome(?:[!.,?]|$|\s+(?:to|here|anytime|back)\b))/giu)) {
      add(makeIssue('grammar', match[0], "you're", match.index, 'Use the contraction for “you are”.'));
    }
    for (const match of text.matchAll(/\b(?:could|should|would|might|must)\s+(of)\b(?!\s+(?:course|necessity|its|their|his|her|my|our|your)\b)/giu)) {
      const original = match[1]!;
      const start = match.index + match[0].lastIndexOf(original);
      add(makeIssue('grammar', original, 'have', start, 'Use “have” after a modal verb.'));
    }
  }

  if (settings.categories.punctuation) {
    for (const match of text.matchAll(/[,]{2,}|[!?] [!?](?=\s|$)/g)) {
      if (match[0][0] === match[0].at(-1)) add(makeIssue('punctuation', match[0], match[0][0]!, match.index, 'Remove the repeated punctuation.'));
    }
    for (const match of text.matchAll(/[ \t]+[,.;:!?]/g)) {
      add(makeIssue(
        'punctuation',
        match[0],
        match[0].trimStart(),
        match.index,
        'Remove the space before the punctuation mark.',
      ));
    }
  }

  return issues.sort((left, right) => left.start - right.start || left.end - right.end);
}
