// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { applySelectedRewrite, startWritingAssistance } from '../lib/content/writingAssistance';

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
