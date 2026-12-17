// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { applySelectedRewrite, startWritingAssistance } from '../lib/content/writingAssistance';
import { applyFix } from '../lib/content/applyFix';

let field: HTMLTextAreaElement;
let insert: ReturnType<typeof vi.fn>;

it.each([false, true])('never pops up for a selection already present when authorised settings arrive (sensitive=%s)', sensitive => {
  const connect = vi.fn(); vi.stubGlobal('chrome', { runtime: { connect } });
  field.focus(); field.setSelectionRange(7, 15);
  if (sensitive) field.setAttribute('autocomplete', 'current-password');
  const before = document.documentElement.children.length;
  const stop = startWritingAssistance();
  try {
    expect(document.documentElement.children.length).toBe(before);
    expect(connect).not.toHaveBeenCalled();
  } finally { stop(); vi.unstubAllGlobals(); }
});
beforeEach(() => {
  document.body.innerHTML = '<textarea aria-label="Message">Before selected after</textarea>';
  field = document.querySelector('textarea')!;
  insert = vi.fn(() => { field.setRangeText('rewritten', field.selectionStart, field.selectionEnd); return true; });
  document.execCommand = insert as typeof document.execCommand;
});
it('uses native insertText for the selected range and preserves its surrounding text', () => {
  expect(applySelectedRewrite({ kind: 'textarea', el: field }, field.value, 7, 15, 'rewritten')).toBe(true);
  expect(insert).toHaveBeenCalledWith('insertText', false, 'rewritten');
  expect(field.value).toBe('Before rewritten after');
});
it('rejects a stale whole-field snapshot even when selected text is unchanged', () => {
  const snapshot = field.value; field.value = 'Changed selected after';
  expect(applySelectedRewrite({ kind: 'textarea', el: field }, snapshot, 7, 15, 'rewritten')).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});
it('rechecks sensitive-field policy before applying', () => {
  field.setAttribute('autocomplete', 'current-password');
  expect(applySelectedRewrite({ kind: 'textarea', el: field }, field.value, 7, 15, 'rewritten')).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});
it('has no setter fallback if the editor rejects native insertion', () => {
  insert.mockImplementation(() => false);
  expect(applySelectedRewrite({ kind: 'textarea', el: field }, field.value, 7, 15, 'rewritten')).toBe(false);
  expect(field.value).toBe('Before selected after');
});
it('rejects noninteger or out-of-range offsets before selection or mutation', () => {
  expect(applySelectedRewrite({ kind: 'textarea', el: field }, field.value, -1, 15, 'rewritten')).toBe(false);
  expect(applySelectedRewrite({ kind: 'textarea', el: field }, field.value, 7, 1000, 'rewritten')).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});

it('refuses to insert after a focus handler changes the field text', () => {
  const snapshot = field.value;
  field.addEventListener('focus', () => { field.value = 'New text from page'; });
  expect(applySelectedRewrite({ kind: 'textarea', el: field }, snapshot, 7, 15, 'rewritten')).toBe(false);
  expect(insert).not.toHaveBeenCalled(); expect(field.value).toBe('New text from page');
});
it('refuses to insert after a focus handler redirects focus', () => {
  const other = document.createElement('textarea'); document.body.append(other);
  field.addEventListener('focus', () => { other.focus(); });
  expect(applySelectedRewrite({ kind: 'textarea', el: field }, field.value, 7, 15, 'rewritten')).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});
it('refuses to insert after a focus handler marks the field sensitive', () => {
  field.addEventListener('focus', () => { field.setAttribute('autocomplete', 'current-password'); });
  expect(applySelectedRewrite({ kind: 'textarea', el: field }, field.value, 7, 15, 'rewritten')).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});

const correction = {
  id: 'word', chunkHash: 'chunk', start: 7, end: 15, docStart: 7, docEnd: 15,
  original: 'selected', replacement: 'rewritten', type: 'grammar' as const, explanation: 'Example.',
};
it('leaves the page in charge when it rejects an inline correction', () => {
  insert.mockImplementation(() => false);
  expect(applyFix({kind: 'textarea', el: field}, correction)).toBe(false);
  expect(field.value).toBe('Before selected after');
});
it('never overwrites a site-controlled value on an unexpected result', () => {
  insert.mockImplementation(() => { field.value = 'Updated by the page'; return true; });
  expect(applyFix({kind: 'textarea', el: field}, correction)).toBe(false);
  expect(field.value).toBe('Updated by the page');
});
it('avoids truncating an inline fix or rewrite at a character limit', () => {
  field.maxLength = field.value.length;
  expect(applyFix({kind: 'textarea', el: field}, correction)).toBe(false);
  expect(applySelectedRewrite({kind: 'textarea', el: field}, field.value, 7, 15, 'rewritten')).toBe(false);
  expect(insert).not.toHaveBeenCalled();
  expect(field.value).toBe('Before selected after');
});
it('refuses an inline fix after the site redirects focus', () => {
  const other = document.createElement('textarea');
  document.body.append(other);
  field.addEventListener('focus', () => other.focus());
  expect(applyFix({kind: 'textarea', el: field}, correction)).toBe(false);
  expect(insert).not.toHaveBeenCalled();
});
