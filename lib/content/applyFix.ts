// Applies a suggested fix without corrupting framework-controlled editors.
// Strategy: real selection + execCommand('insertText') so the edit flows
// through the page's own beforeinput/input pipeline (React, ProseMirror,
// Slate, Quill all accept it) and native undo keeps working.
import { resolveEditable } from './editablePolicy';
import type { DocIssue, FieldTarget } from './types';
import { buildTextIndex, rangeFromOffsets } from './textIndex';

interface MinimalReplacement {
  start: number;
  end: number;
  text: string;
}

/**
 * Keep native contenteditable edits inside the narrowest possible DOM range.
 * Chromium can move a full replacement outside an inline wrapper when the
 * selection starts at that wrapper's first character. Inserting only the
 * changed middle avoids crossing that boundary and preserves formatting.
 */
function minimiseReplacement(issue: DocIssue): MinimalReplacement {
  const { original, replacement } = issue;
  const sharedLimit = Math.min(original.length, replacement.length);
  let prefix = 0;
  while (prefix < sharedLimit && original[prefix] === replacement[prefix]) prefix += 1;

  let suffix = 0;
  while (
    suffix < original.length - prefix &&
    suffix < replacement.length - prefix &&
    original[original.length - 1 - suffix] === replacement[replacement.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  return {
    start: issue.docStart + prefix,
    end: issue.docEnd - suffix,
    text: replacement.slice(prefix, replacement.length - suffix),
  };
}

export function readField(target: FieldTarget): string {
  return target.kind === 'contenteditable' ? buildTextIndex(target.el).text : target.el.value;
}

/** Shared by inline fixes and explicit rewrites. A website may rerender,
 * change the value, redirect focus, or refuse an edit. Respect that decision
 * instead of writing to .value or deleting a DOM range behind its back. */
export function applyNativeEdit(
  target: FieldTarget, snapshot: string, start: number, end: number, replacement: string,
  narrow?: MinimalReplacement,
): boolean {
  if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start ||
      end > snapshot.length || replacement.length > 12000) return false;
  const el = target.el;
  const doc = el.ownerDocument;
  const expected = snapshot.slice(0, start) + replacement + snapshot.slice(end);
  const safe = (requireFocus: boolean): boolean => {
    const editable = resolveEditable(el);
    if (editable?.el !== el || editable.kind !== target.kind) return false;
    if (target.kind !== 'contenteditable') {
      if (target.el.maxLength >= 0 && expected.length > target.el.maxLength) return false;
      if (target.kind === 'input' && /[\r\n]/.test(replacement)) return false;
    }
    const root = el.getRootNode();
    const active = root instanceof ShadowRoot ? root.activeElement : doc.activeElement;
    return (!requireFocus || active === el) && readField(target) === snapshot;
  };

  if (typeof doc.execCommand !== 'function' || !safe(false)) return false;
  try {
    el.focus({ preventScroll: true });
    if (!safe(true)) return false;
    let insert = replacement;
    if (target.kind === 'contenteditable') {
      const index = buildTextIndex(el);
      const full = rangeFromOffsets(index, start, end);
      if (!full) return false; // A quote cannot cross an embedded control or virtual newline.
      const edit = narrow ?? {start, end, text: replacement};
      const affinity = edit.start === edit.end && edit.start === end ? 'backward' : 'forward';
      const range = narrow ? rangeFromOffsets(index, edit.start, edit.end, true, affinity) : full;
      const selection = doc.getSelection();
      if (!range || !selection) return false;
      selection.removeAllRanges();
      selection.addRange(range);
      if (!selection.rangeCount || selection.getRangeAt(0) !== range) return false;
      insert = edit.text;
    } else {
      target.el.setSelectionRange(start, end);
      if (target.el.selectionStart !== start || target.el.selectionEnd !== end) return false;
    }
    return safe(true) && doc.execCommand('insertText', false, insert) && readField(target) === expected;
  } catch {
    return false;
  }
}

export function applyFix(target: FieldTarget, issue: DocIssue): boolean {
  if (resolveEditable(target.el)?.el !== target.el) return false;
  const snapshot = readField(target);
  if (snapshot.slice(issue.docStart, issue.docEnd) !== issue.original) return false;
  return applyNativeEdit(target, snapshot, issue.docStart, issue.docEnd, issue.replacement,
    target.kind === 'contenteditable' ? minimiseReplacement(issue) : undefined);
}
