/** Narrator can omit descriptions and pronounce both spellings alike.
 * Spell short corrections on the action, never in a live region. */
export function correctionLabel(
  action: 'Apply' | 'Accept',
  issue: { type: string; original: string; replacement: string },
): string {
  if (!issue.replacement) return `${action} removal of ${issue.original}`;
  const label = `${action} change from ${issue.original} to ${issue.replacement}`;
  if (issue.type !== 'spelling' || !/^\p{L}{2,24}$/u.test(issue.replacement)) return label;
  return `${label}. Spelt ${[...issue.replacement].join(', ')}.`;
}
