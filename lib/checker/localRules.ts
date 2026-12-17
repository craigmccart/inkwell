import type { IssueDto, IssueType } from '../messaging/protocol';
import type { Settings } from '../settings/schema';
import { fnvHash } from './hash';
import { isProtected, protectedRanges } from './protectedText';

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

/** Use a sound only where the spelling is a good guide. Leave initialisms,
 * named entities and words with competing pronunciations to the writer. */
function articleBefore(word: string): 'a' | 'an' | undefined {
  if (/^European/.test(word)) return 'a';
  if (word !== word.toLowerCase() || /^(?:herb|hist|uk|url|ui|ufo|homage)/.test(word)) return;
  if (/^(?:honest|honou?r|hour|heir)/.test(word)) return 'an';
  if (/^(?:one(?:s|self)?$|once$|euro|ewe|unit|unif|union|univ|uniq|unic|use|usu|ubiq|util)/.test(word)) return 'a';
  if (/^uni/.test(word)) return;
  return /^[aeiou]/.test(word) ? 'an' : 'a';
}

function startsClause(prefix: string): boolean {
  return /(?:^|[.!?,:;\n])[\t “"‘']*$/.test(prefix);
}

const PAST_PARTICIPLES = new Map([
  ['went', 'gone'], ['saw', 'seen'], ['ate', 'eaten'], ['took', 'taken'],
  ['wrote', 'written'], ['spoke', 'spoken'], ['broke', 'broken'], ['chose', 'chosen'],
  ['forgot', 'forgotten'], ['drove', 'driven'], ['gave', 'given'], ['knew', 'known'],
  ['began', 'begun'], ['did', 'done'], ['ran', 'run'], ['fell', 'fallen'],
]);

// Restrict subject agreement to clear clause openings. Collective nouns in
// British English and measures ("two hours is enough") can take either form.
const PLURAL_SUBJECT = /\b(?:(?:(?:the|these|those|my|our|your|his|her|their) )?(?:children|men|women|people|feet|teeth|mice|geese|students|visitors|customers|users|friends|colleagues|results|reports|figures|tickets|emails|messages)|(?:(?:the|my|our|your|his|her|their) )?(?:(?:last|next|first) )?(?:two|three|four|five|several|many|both) [a-z]+s) (has|was|is|does)\b/gi;
const MEASURES = /\b(?:seconds|minutes|hours|days|weeks|months|years|decades|metres|meters|miles|kilometres|kilometers|yards|inches|litres|liters|grams|kilograms|stones|pounds|dollars|euros|cents|points|degrees|times|thirds|quarters|halves)\b/i;
const SIMPLE_SUBJECT = /\b(he|she|it|they|we|you|I|nobody|(?:my|our|the|his|her|their|your) (?:(?:older|younger|eldest|youngest|little|best) )?(?:sister|brother|daughter|son|mother|father|mum|dad|friend|neighbour|neighbor|manager|colleague|customer|teacher|student|visitor)) ([a-z]+)\b/gi;
const BASE_VERBS = new Set([
  'agree', 'believe', 'come', 'enjoy', 'feel', 'find', 'get', 'give', 'go', 'help',
  'hope', 'know', 'learn', 'leave', 'like', 'live', 'look', 'love', 'make', 'need',
  'play', 'prefer', 'read', 'remember', 'run', 'say', 'seem', 'send', 'take', 'think',
  'understand', 'use', 'visit', 'walk', 'want', 'work', 'write',
]);
const SINGULAR_VERBS = new Map([...BASE_VERBS].map(verb => [verb === 'go' ? 'goes' : verb + 's', verb]));

function findVerbIssues(text: string, add: (issue: IssueDto) => void) {
  // Only match a complete subject and auxiliary. "What have I seen?" and
  // "I have a saw" are both perfectly ordinary English.
  for (const match of text.matchAll(/\b(?:(?:I|you|we|they|he|she|it|[A-Z][a-z]+) (?:have|has|had)|(?:I|[Yy]ou|[Ww]e|[Tt]hey|[Hh]e|[Ss]he)['’](?:ve|d)) (?:already |just |never )?([a-z]+)\b/g)) {
    const original = match[1]!;
    const replacement = PAST_PARTICIPLES.get(original);
    if (!replacement) continue;
    add(makeIssue('grammar', original, replacement, match.index + match[0].length - original.length,
      'Use the past participle after “have”, “has” or “had”.'));
  }
  for (const match of text.matchAll(/\b(?:I|you|he|she|we|they) (seen|done)(?= (?:a|an|the|him|her|them|it|my|your|that|this)\b)/gi)) {
    if (!startsClause(text.slice(0, match.index))) continue;
    const original = match[1]!;
    add(makeIssue('grammar', original, original.toLowerCase() === 'seen' ? 'saw' : 'did',
      match.index + match[0].length - original.length, 'Use the simple past here.'));
  }
  for (const match of text.matchAll(PLURAL_SUBJECT)) {
    if (!startsClause(text.slice(0, match.index)) || MEASURES.test(match[0])) continue;
    const original = match[1]!;
    const replacement = ({ has: 'have', was: 'were', is: 'are', does: 'do' } as Record<string, string>)[original.toLowerCase()]!;
    add(makeIssue('grammar', original, replacement, match.index + match[0].length - original.length,
      'Match the verb to the plural subject.'));
  }
  for (const match of text.matchAll(/\bone of (?:the|my|our|your|their|his|her|these|those) [a-z]+s (are|were|have)\b/gi)) {
    if (!startsClause(text.slice(0, match.index))) continue;
    const original = match[1]!;
    const replacement = original.toLowerCase() === 'are' ? 'is' : original.toLowerCase() === 'were' ? 'was' : 'has';
    add(makeIssue('grammar', original, replacement, match.index + match[0].length - original.length,
      'The subject “one” takes a singular verb.'));
  }
  for (const match of text.matchAll(SIMPLE_SUBJECT)) {
    if (!startsClause(text.slice(0, match.index))) continue;
    const subject = match[1]!;
    const verb = match[2]!.toLowerCase();
    const plural = /^(?:they|we|you|I)$/i.test(subject);
    // "Read" is also past tense.
    if (!plural && (verb === 'read' || !BASE_VERBS.has(verb))) continue;
    const replacement = plural ? SINGULAR_VERBS.get(verb) : verb === 'go' ? 'goes' : verb + 's';
    if (!replacement) continue;
    add(makeIssue('grammar', match[2]!, replacement, match.index + subject.length + 1,
      'Match the present-tense verb to its subject.'));
  }
}

function findConfusedWords(text: string, add: (issue: IssueDto) => void) {
  for (const match of text.matchAll(/\b(?:over|down|right|up|back|out) (their)(?=[.!?,]|$)/gi)) {
    add(makeIssue('grammar', match[1]!, 'there', match.index + match[0].length - 5,
      'Use “there” for a place.'));
  }
  for (const match of text.matchAll(/\b(?:in|on|with|from|at|to|by|near|outside|inside) (there)(?= (?:house|home|flat|car|van|bag|kitchen|office|garden|room|desk|table|shop|school|account|address|phone|computer|laptop|website|parents|friends)\b)/gi)) {
    add(makeIssue('grammar', match[1]!, 'their', match.index + match[0].length - 5,
      'Use “their” to show that something belongs to them.'));
  }
  for (const match of text.matchAll(/\byour?['’]?re(?= (?:homework|keys|colleague|manager|account|report|email|message|order|parcel|ticket|invitation|details|address|phone|password|booking|appointment|application|suggestion|response|idea|question|help)\b)/gi)) {
    add(makeIssue('grammar', match[0], 'your', match.index, 'Use “your” for something that belongs to you.'));
  }
  for (const match of text.matchAll(/\bit['’]s(?= (?:tail|paws|fur|wings|beak|leaves|roof|lid|engine|wheels|logo|name|owner|contents|settings)\b)/gi)) {
    if (!/\b(?:wagged|wagging|tucked|licked|raised|lost|changed|updated|moved|opened|closed|spread|flapped|checked|under|on|in|of|with|from) $/i.test(text.slice(0, match.index))) continue;
    add(makeIssue('grammar', match[0], 'its', match.index, 'The possessive “its” has no apostrophe.'));
  }
  for (const match of text.matchAll(/\b(?:more|less|fewer|better|worse|faster|slower|older|younger|longer|shorter|higher|lower|bigger|smaller|cheaper|easier|harder|later|earlier) (then)(?= (?:the|a|an|my|our|your|this|that|before|expected|usual|(?:I|you|we|they|he|she) (?:thought|expected|hoped|imagined))\b)/gi)) {
    add(makeIssue('grammar', match[1]!, 'than', match.index + match[0].length - 4,
      'Use “than” to make a comparison.'));
  }
  for (const match of text.matchAll(/\b(?:have|has|had) (?:no|an|any|little) (affect)(?= on\b)/gi)) {
    add(makeIssue('grammar', match[1]!, 'effect', match.index + match[0].length - 6,
      'Use the noun “effect” for a result or consequence.'));
  }
  for (const match of text.matchAll(/\b(?:know|remember|decide|check|wonder|wondering|sure|ask|confirm) (weather)(?= (?:or not|to|I|we|they|you|he|she|it)\b)/gi)) {
    add(makeIssue('grammar', match[1]!, 'whether', match.index + match[0].length - 7,
      'Use “whether” to introduce an alternative or a question.'));
  }
  for (const match of text.matchAll(/\b(?:think|hope|sure|know|believe|guess) (your)(?= right (?:about|that|on|this)\b| right[.!?,])/gi)) {
    add(makeIssue('grammar', match[1]!, "you're", match.index + match[0].length - 4, 'Use the contraction for “you are”.'));
  }
  for (const match of text.matchAll(/\b(?:will|could|can|might|may|would|to) (loose)(?= (?:access|money|weight|interest|time|control|track|sight|patience|contact|confidence|support|data)\b)/gi)) {
    add(makeIssue('grammar', match[1]!, 'lose', match.index + match[0].length - 5,
      'Use the verb “lose” when something may be lost.'));
  }
}

/**
 * A deliberately small rule set for mistakes that can be corrected without
 * guessing at the writer's meaning. Context-heavy grammar stays with the LLM.
 */
export function findLocalRuleIssues(text: string, settings: Settings, protectedText = protectedRanges(text)): IssueDto[] {
  const issues: IssueDto[] = [];
  const add = (issue: IssueDto): void => {
    if (isProtected(issue.start, issue.end, protectedText)) return;
    if (issues.some((current) => current.start < issue.end && issue.start < current.end)) return;
    issues.push(issue);
  };

  if (settings.categories.grammar) {
    findVerbIssues(text, add);
    findConfusedWords(text, add);
    // Only infer a missing article for an ordinary countable occupation.
    // Titles such as chair, lead or president often need no article.
    for (const m of text.matchAll(/\b(?:work(?:s|ed|ing)? as|I am|I'm|I’m|she is|he is) (engineer|architect|accountant|developer|designer|doctor|nurse|teacher|mechanic|electrician|analyst|journalist|solicitor|student)(?=[.!,?]|$| (?:at|in|for|from|with|who|and|by)\b)/gi)) {
      const original = m[1]!;
      const article = articleBefore(original);
      if (article) add(makeIssue('grammar', original, article + ' ' + original, m.index + m[0].length - original.length,
        'Use an article before a singular job or occupation.'));
    }
    for (const m of text.matchAll(/\b(can|could|will|would|do|does|did) \1(?= (?:you|we|they|I|he|she|it)\b)/gi)) {
      add(makeIssue('grammar', m[0], m[1]!, m.index, 'Remove the repeated word.'));
    }
    // Require adjacent words on one line. Repetition such as "had had" may be intentional.
    for (const match of text.matchAll(/\b(the|a|an|and|to|in|for|is|has|was|with|on|of|from|that’s|are)[ \t]+\1\b/giu)) {
      // "What we are are volunteers" and "what it is is unclear".
      if (/^(?:is|are)$/i.test(match[1]!) && /\bwhat\b[^.!?\n]*$/i.test(text.slice(0, match.index))) continue;
      add(makeIssue('grammar', match[0], match[1]!, match.index, 'Remove the repeated word.'));
    }
    const agreement: Record<string, string> = {
      'they was':'were', 'we was':'were', 'you was':'were', 'i is':'am',
      'they is':'are', 'we is':'are', 'you is':'are', 'he are':'is', 'she are':'is', 'it are':'is',
      'he have':'has', 'she have':'has', 'it have':'has', 'they has':'have', 'we has':'have', 'i has':'have',
      'he do':'does', 'she do':'does', 'it do':'does', 'they does':'do', 'we does':'do',
      'this are':'is', 'these is':'are', 'those is':'are', 'these was':'were', 'those was':'were',
    };
    for (const match of text.matchAll(/\b(I|you|he|she|it|we|they|this|these|those) (is|are|was|have|has|do|does)\b/gi)) {
      const replacement = agreement[match[0].toLowerCase()];
      const before = text.slice(0, match.index);
      if (!replacement || /\b(?:if|that|should|insist|suggest|require|let|did|would|could|can|will|does|do|must|and|or|nor) $/i.test(before)) continue;
      if (/^(?:this|these|those)$/i.test(match[1]!) && !startsClause(before)) continue;
      add(makeIssue('grammar', match[2]!, replacement, match.index + match[1]!.length + 1, 'Match the verb to its subject.'));
    }
    for (const match of text.matchAll(/\b(he|she|it|they|we|you|I) (don['’]?t|doesn['’]?t|cant|wont)\b/gi)) {
      const verb = match[2]!;
      const single = /^(he|she|it)$/i.test(match[1]!);
      const apostrophe = verb.includes('’') ? '’' : "'";
      const replacement = /^(cant|wont)$/i.test(verb)
        ? verb.slice(0, -1) + "'t"
        : (single ? 'doesn' : 'don') + apostrophe + 't';
      if (verb.toLowerCase() === replacement.toLowerCase()) continue;
      if (/\b(?:and|or|nor) $/i.test(text.slice(0, match.index))) continue;
      add(makeIssue('grammar', verb, replacement, match.index + match[1]!.length + 1, 'Use the contracted verb that matches the subject.'));
    }
    for (const match of text.matchAll(/\bthere (is|was)(?= (?:two|three|four|five|six|seven|eight|nine|ten|many|several|multiple|both) [a-z]+s\b)/gi)) {
      const original = match[1]!;
      add(makeIssue('grammar', original, original.toLowerCase() === 'is' ? 'are' : 'were', match.index + 6, 'Use a plural verb for more than one thing.'));
    }
    // Restrict article rules to ordinary words with predictable pronunciation.
    for (const match of text.matchAll(/\b(a|an) ([a-z]{3,})\b/gi)) {
      const word = match[2]!;
      const article = articleBefore(word);
      if (article && article !== match[1]!.toLowerCase()) add(makeIssue('grammar',match[1]!,article,match.index,'Choose the article by the next sound.'));
    }
    for (const m of text.matchAll(/\b(your)(?= (?:going to|doing (?:well|great)|absolutely right|late for|very (?:kind|welcome))\b)/gi)) {
      add(makeIssue('grammar', m[0], "you're", m.index, 'Use the contraction for “you are”.'));
    }
    for (const m of text.matchAll(/\bwether(?= (?:or not|the|we|you|they|she|he|it|this|that)\b)/gi)) {
      add(makeIssue('grammar', m[0], 'whether', m.index, 'Use “whether” to introduce a question or choice.'));
    }
    // Only unambiguous first-person constructions; leave Roman numerals and
    // code identifiers alone. This also covers lowercase contractions.
    for (const match of text.matchAll(/\bi(?=['’](?:m|ve|ll|d)\b|\s+(?:am|was|wasn't|have|had|will|would|can|could|should|must|might|do|did|(?:do|did|ca|wo|have|had|would|could|should)n['’]?t|think|know|want|need|feel|hope|like|love|went|saw|said|read|wrote|write|found|sent|received|plan|agree|ask|asked|tried|forgot|work|worked|wish|missed|made|met|bought|thought|spoke|called|posted|noticed|got|understand|believe)\b)/gu)) {
      add(makeIssue('grammar', 'i', 'I', match.index, 'Capitalise the personal pronoun “I”.'));
    }
    for (const match of text.matchAll(/\b(?:Im|im)(?= (?:a|an|not|so|sorry|happy|very|really|going|trying|looking|working|glad|sure|afraid|ready|here|fine|late|still|just)\b)/g)) {
      add(makeIssue('grammar', match[0], "I'm", match.index, 'Use the contraction for “I am”.'));
    }
    for (const match of text.matchAll(/\bits(?= (?:a|an|the|been|going to|time to|important to|nice to|good to|great to)\b)/gi)) {
      if (startsClause(text.slice(0, match.index))) {
        add(makeIssue('grammar', match[0], "it's", match.index, 'Use “it’s” for “it is” or “it has”.'));
      }
    }
    for (const match of text.matchAll(/\btheir(?= (?:going to|coming to|already here|doing well|not sure)\b)/gi)) {
      if (startsClause(text.slice(0, match.index))) {
        add(makeIssue('grammar', match[0], "they're", match.index, 'Use the contraction for “they are”.'));
      }
    }
    for (const match of text.matchAll(/\btheir(?=\s+(?:is|are|was|were|seems?|appears?)\b)/giu)) {
      add(makeIssue('grammar', match[0], 'there', match.index, 'Use “there” in this construction.'));
    }
    for (const match of text.matchAll(/\byour(?= (?:welcome(?:[!.,?]|$| (?:to|here|anytime|back)\b)|well(?:[!.,?]|$| and\b)|the best(?:[!.,?]|$)))/giu)) {
      const prefix = text.slice(0, match.index);
      if (!startsClause(prefix) && !/\b(?:hope|think|believe|know|sure|said|glad|and|but|that) $/i.test(prefix)) continue;
      add(makeIssue('grammar', match[0], "you're", match.index, 'Use the contraction for “you are”.'));
    }
    for (const match of text.matchAll(/\b(?:could|should|would|might|must)\s+(of)\b(?!\s+(?:course|necessity|its|their|his|her|my|our|your)\b)/giu)) {
      const original = match[1]!;
      const start = match.index + match[0].lastIndexOf(original);
      add(makeIssue('grammar', original, 'have', start, 'Use “have” after a modal verb.'));
    }
  }

  if (settings.categories.punctuation) {
    for (const match of text.matchAll(/(?<=\p{L})(?:,(?=\p{L})|[!?](?=\p{Lu}\p{Ll}))/gu)) {
      add(makeIssue('punctuation', match[0], match[0] + ' ', match.index, 'Add a space after the punctuation mark.'));
    }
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
