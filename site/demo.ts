import { Dismissals } from '../lib/checker/dismissals';
import { findOfflineIssues } from '../lib/checker/offline';
import { DEFAULT_SETTINGS } from '../lib/settings/schema';
import type { IssueDto } from '../lib/messaging/protocol';

const editor = document.querySelector<HTMLTextAreaElement>('#sample')!;
const mirror = document.querySelector<HTMLElement>('#highlights')!;
const undo = document.querySelector<HTMLButtonElement>('#undo')!;
const card = document.getElementById('proposal')!;
const status = document.getElementById('status')!;
const original = editor.value;
const history: { text: string; dismissed: Dismissals; index: number }[] = [];
let ignored = new Dismissals();
let issues: IssueDto[] = [];
let current = 0;
let timer: ReturnType<typeof setTimeout>;

function review(reveal = false) {
  const issue = issues[current];
  card.hidden = !issue;
  document.getElementById('clear')!.hidden = !!issue;
  status.textContent = issue ? (current+1) + ' of ' + issues.length : 'Offline check complete';
  undo.disabled = !history.length;
  if (issue) {
    document.getElementById('before')!.textContent = issue.original;
    document.getElementById('after')!.textContent = issue.replacement;
    document.getElementById('category')!.textContent = issue.type;
    document.getElementById('reason')!.textContent = issue.explanation;
    document.getElementById('accept')!.setAttribute('aria-label', 'Accept change from ' + issue.original + ' to ' + issue.replacement);
    document.getElementById('dismiss')!.setAttribute('aria-label', 'Dismiss suggestion for ' + issue.original);
  }
  (document.getElementById('next') as HTMLButtonElement).disabled = issues.length < 2;
  const text = editor.value;
  mirror.replaceChildren();
  let offset = 0;
  for (const candidate of issues) {
    mirror.append(text.slice(offset,candidate.start));
    const mark = document.createElement('mark');
    mark.className = candidate === issue ? 'active' : '';
    mark.textContent = candidate.original;
    mirror.append(mark);
    offset = candidate.end;
  }
  mirror.append(text.slice(offset) + '\n');
  mirror.scrollTop = editor.scrollTop;
  // Only move the writing area on an explicit review action. Typing in
  // the last paragraph should never jump back to a typo in the first.
  const active = reveal && mirror.querySelector('mark.active');
  if (active) {
    const bounds = mirror.getBoundingClientRect();
    const rect = active.getBoundingClientRect();
    if (rect.top < bounds.top + 4 || rect.bottom > bounds.bottom - 4) {
      editor.scrollTop += rect.top - bounds.top - bounds.height / 2 + rect.height / 2;
      mirror.scrollTop = editor.scrollTop;
    }
  }
}
function check(index = 0, reveal = false) {
  clearTimeout(timer);
  const text = editor.value;
  const found = findOfflineIssues(text, DEFAULT_SETTINGS);
  ignored.update(text);
  issues = found.filter(i => !ignored.has(i));
  current = Math.min(index, Math.max(0, issues.length - 1));
  review(reveal);
}
function remember() {
  history.push({text:editor.value, dismissed:ignored.copy(), index:current});
  if (history.length > 40) history.shift();
}
function decide(apply: boolean) {
  const issue = issues[current];
  if (!issue || editor.value.slice(issue.start, issue.end) !== issue.original) return;
  if (apply && editor.value.length - issue.original.length + issue.replacement.length > editor.maxLength) {
    status.textContent = 'Shorten the example to fit this change.';
    return;
  }
  remember();
  if (apply) editor.setRangeText(issue.replacement,issue.start,issue.end,'end');
  else ignored.add(issue);
  check(current, true);
  if (!issues.length) undo.focus({preventScroll:true});
}
editor.addEventListener('input', () => {
  history.length = 0;
  undo.disabled = true;
  issues = [];
  ignored.update(editor.value);
  card.hidden = true;
  document.getElementById('clear')!.hidden = true;
  status.textContent = 'Checking…';
  mirror.replaceChildren();
  clearTimeout(timer);
  timer = setTimeout(check, 350);
});
editor.addEventListener('scroll', () => { mirror.scrollTop = editor.scrollTop; });
editor.addEventListener('click', () => {
  if (editor.selectionStart !== editor.selectionEnd) return;
  const index = issues.findIndex(i=>i.start<=editor.selectionStart && i.end>=editor.selectionStart);
  if (index >= 0) { current = index; review(); }
});
editor.addEventListener('keydown', event => {
  // Match the extension when Windows input supplies a letter without a physical key code.
  const reviewKey = event.code === 'KeyG' ||
    ((!event.code || event.code === 'Unidentified') && (event.key === 'g' || event.key === 'G'));
  if (event.defaultPrevented || !reviewKey || !event.altKey || !event.shiftKey || event.ctrlKey ||
      event.metaKey || event.repeat || event.isComposing || !issues.length) return;
  event.preventDefault();
  const index = issues.findIndex(i => i.start <= editor.selectionStart && i.end >= editor.selectionStart);
  if (index >= 0) current = index;
  review(true);
  document.getElementById('accept')!.focus();
});
document.getElementById('accept')!.onclick = () => decide(true);
document.getElementById('dismiss')!.onclick = () => decide(false);
document.getElementById('next')!.onclick = () => {
  if (issues.length) { current = (current+1) % issues.length; review(true); }
};
document.getElementById('reset')!.onclick = () => {
  remember();
  editor.value = original;
  ignored.clear();
  editor.scrollTop = 0;
  check();
};
undo.onclick = () => {
  const state = history.pop();
  if (state) {
    editor.value = state.text;
    ignored = state.dismissed;
    check(state.index, true);
    if (undo.disabled) (issues.length ? document.getElementById('accept')! : editor).focus({preventScroll:true});
  }
};
check();
