import { Dismissals } from '../lib/checker/dismissals';
import { findLocalRuleIssues } from '../lib/checker/localRules';
import { findLocalSpellingIssues, mergeLocalSpellingIssues } from '../lib/checker/localSpelling';
import { DEFAULT_SETTINGS } from '../lib/settings/schema';
import type { IssueDto } from '../lib/messaging/protocol';

const editor = document.querySelector<HTMLTextAreaElement>('#sample')!;
const mirror = document.querySelector<HTMLElement>('#highlights')!;
const undo = document.querySelector<HTMLButtonElement>('#undo')!;
const card = document.getElementById('proposal')!;
const status = document.getElementById('status')!;
const original = editor.value;
const history: { text: string; dismissed: Dismissals }[] = [];
let ignored = new Dismissals();
let issues: IssueDto[] = [];
let current = 0;
let timer: ReturnType<typeof setTimeout>;

function review() {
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
}
function check() {
  clearTimeout(timer);
  const text = editor.value;
  const found = mergeLocalSpellingIssues(findLocalSpellingIssues(text,DEFAULT_SETTINGS),
    findLocalRuleIssues(text,DEFAULT_SETTINGS));
  ignored.update(text);
  issues = found.filter(i => !ignored.has(i));
  current = 0;
  review();
}
function remember() {
  history.push({text:editor.value, dismissed:ignored.copy()});
  if (history.length > 40) history.shift();
}
function decide(apply: boolean) {
  const issue = issues[current];
  if (!issue || editor.value.slice(issue.start, issue.end) !== issue.original) return;
  remember();
  if (apply) editor.setRangeText(issue.replacement,issue.start,issue.end,'end');
  else ignored.add(issue);
  check();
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
  const index = issues.findIndex(i=>i.start<=editor.selectionStart && i.end>=editor.selectionStart);
  if (index >= 0) { current = index; review(); }
});
document.getElementById('accept')!.onclick = () => decide(true);
document.getElementById('dismiss')!.onclick = () => decide(false);
document.getElementById('next')!.onclick = () => {
  if (issues.length) { current = (current+1) % issues.length; review(); }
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
    check();
  }
};
check();
