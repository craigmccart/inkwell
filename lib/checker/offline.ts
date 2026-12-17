import type { Settings } from '../settings/schema';
import { findLocalRuleIssues } from './localRules';
import { findLocalSpellingIssues, mergeLocalSpellingIssues } from './localSpelling';
import { protectedRanges } from './protectedText';

/** Both the extension and the browser demo run this pass. Prefer the
 * subject-aware correction ("she doesn't") to a bare spelling guess. */
export function findOfflineIssues(text: string, settings: Settings) {
  const protectedText = protectedRanges(text);
  const rules = findLocalRuleIssues(text, settings, protectedText);
  const spelling = findLocalSpellingIssues(text, settings, protectedText);
  return mergeLocalSpellingIssues(rules, spelling);
}
