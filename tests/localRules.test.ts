import { describe, expect, it } from 'vitest';
import { findLocalRuleIssues } from '../lib/checker/localRules';
import { DEFAULT_SETTINGS, settingsSchema } from '../lib/settings/schema';

describe('deterministic local grammar and punctuation', () => {
  it('catches the missed personal pronoun in the screenshot, including contractions',()=>{
    const text="So, i was walking. i think i'm ready, and i’ll go.";
    const issues=findLocalRuleIssues(text,DEFAULT_SETTINGS);
    expect(issues).toHaveLength(4);
    for(const issue of issues){expect(issue.replacement).toBe('I');expect(issue.type).toBe('grammar');expect(text.slice(issue.start,issue.end)).toBe('i');}
  });
  it('leaves inline asides, correct pronouns, code and Roman numerals alone',()=>{
    expect(findLocalRuleIssues('I have models (you can check them). See section (i). `i was` is sample code.',DEFAULT_SETTINGS)).toEqual([]);
  });
  it('finds a small set of high-confidence errors', () => {
    const issues = findLocalRuleIssues(
      'Their is a problem , and we could of prevented it. Your welcome.',
      DEFAULT_SETTINGS,
    );

    expect(issues.map(({ type, original, replacement }) => ({ type, original, replacement }))).toEqual([
      { type: 'grammar', original: 'Their', replacement: 'There' },
      { type: 'punctuation', original: ' ,', replacement: ',' },
      { type: 'grammar', original: 'of', replacement: 'have' },
      { type: 'grammar', original: 'Your', replacement: "You're" },
    ]);
  });

  it('honours disabled categories', () => {
    const settings = settingsSchema.parse({
      categories: { ...DEFAULT_SETTINGS.categories, grammar: false, punctuation: false },
    });
    expect(findLocalRuleIssues('Their is a problem , and we could of helped.', settings)).toEqual([]);
  });

  it('does not apply rules inside URLs, email addresses or inline code', () => {
    const issues = findLocalRuleIssues(
      'Visit https://example.test/their is or email their@example.test. Keep `their is` unchanged.',
      DEFAULT_SETTINGS,
    );
    expect(issues).toEqual([]);
  });
});
