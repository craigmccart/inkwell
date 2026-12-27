/** Apply the same exclusions to grammar, punctuation, spelling and model suggestions. */
export interface TextRange {
  start: number;
  end: number;
}

const PROTECTED_PATTERNS = [
  /(?:https?:\/\/|www\.)[^\s<>"']+/giu,
  /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/giu,
  /@[\p{L}\p{N}_]+/gu,
  /```[\s\S]*?(?:```|$)|`[^`\r\n]*`/g,
  /\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+(?:\([^\r\n)]*\))?/g,
  /(?:[A-Za-z]:[\\/]|\.\.?\/|(?<!\S)\/(?:[\w.-]+\/)+)[^\s<>"']+/g,
] as const;

const IDENTIFIER_PATTERN = /\b[A-Za-z_][A-Za-z0-9_$]*\b/g;

function collectPatternRanges(
  text: string,
  pattern: RegExp,
  ranges: TextRange[],
  accept: (value: string) => boolean = () => true,
): void {
  pattern.lastIndex = 0;
  for (;;) {
    const match = pattern.exec(text);
    if (!match) break;
    if (accept(match[0])) {
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
    if (match[0].length === 0) pattern.lastIndex++;
  }
}

export function protectedRanges(text: string): TextRange[] {
  const ranges: TextRange[] = [];
  for (const pattern of PROTECTED_PATTERNS) collectPatternRanges(text, pattern, ranges);
  collectPatternRanges(text, IDENTIFIER_PATTERN, ranges, (value) => value.includes('_'));
  return ranges;
}

export function isProtected(start: number, end: number, ranges: TextRange[]): boolean {
  return ranges.some((range) => start < range.end && range.start < end);
}
