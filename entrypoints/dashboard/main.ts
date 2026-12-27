import { Dismissals } from '../../lib/checker/dismissals';
import { WritingEditor } from '../../lib/editor/workspace';
import { initLinkDialog } from '../../lib/editor/linkDialog';
import { DocumentSidebar } from '../../lib/editor/documentSidebar';
import { initSelectionRewrite } from '../../lib/editor/selectionRewrite';
import { CHECK_PORT, type AssistanceAction, type PortResponse } from '../../lib/messaging/protocol';
import { BackupSizeError, downloadBackup, restoreBackup } from '../../lib/storage/backup';
import { useDocumentWriter, DocumentConflictError, type DocumentUpdates } from '../../lib/storage/documents';
import type { WritingGoals } from '../../lib/settings/schema';
import '../../brand-theme.css';
import './style.css';
import {
  createDocument,
  getDocument,
  updateDocument,
  moveToTrash,
  restoreFromTrash,
  getDocumentsMetadata,
  deleteDocumentPermanently,
  getStorageUsage,
  type DocumentMetadata,
} from '../../lib/storage/documents';
import {
  addPersonalDictionaryWord,
  loadSettings,
  saveSettings,
} from '../../lib/settings/store';
import { PortClient } from '../../lib/content/portClient';
import { chunkText } from '../../lib/checker/chunker';
import { fnvHash } from '../../lib/checker/hash';
import { measureTextareaRanges } from '../../lib/ui/textareaMirror';
import { correctionLabel } from '../../lib/ui/spellingDescription';
import { applyEdits, replaceRange, restore, snapshot, type Snapshot } from '../../lib/ui/textEdit';
import { sendTyped } from '../../lib/messaging/typed';
import { validateProviderEndpoint } from '../../lib/providers/validation';
import {
  CURRENT_DATA_CONSENT_VERSION,
  DEFAULT_BASE_URLS,
  DEFAULT_MODELS,
  type Settings,
} from '../../lib/settings/schema';
import { bindModelPicker } from '../../lib/ui/modelPicker';
import { blottySvg } from '../../lib/ui/blotty';
import { importFile, ImportError } from '../../lib/import';
import { ReaderUnavailableError } from '../../lib/import/readerError';
import { exportDocument, type ExportFormat } from '../../lib/export';
import {
  chooseSyncFolder,
  forgetSyncFolder,
  getSyncFolder,
  isFolderSyncSupported,
  syncDocumentsToFolder,
  type SyncableDoc,
} from '../../lib/storage/folderSync';

// ── Module state ────────────────────────────────────────────────
let activeDocumentId: string | null = null;
let documentSelection=0;
let richEditor: WritingEditor | null = null;
let documentSidebar: DocumentSidebar | null = null;
let documentGoals: WritingGoals = {audience:'general',purpose:'inform',formality:'neutral'};
const documentRevisions = new Map<string, number>();
let saveChain: Promise<boolean> = Promise.resolve(true);
let pendingSaves = 0;
let saveFailed = false;
let saveMessage='Saved';
let journalSession='';
let journalRecoverySession='';
const documentRedirects=new Map<string,string>();
const journalKey=(id:string)=>'inkwell_draft_'+id+'_'+journalSession;
let lastCoverage = 'offline';
let checkingDisabled=false;
let activeSuggestions: Suggestion[] = [];
let selectedSuggestionId: string | null = null;
let activeFilter: string = 'all';
const dismissed = new Dismissals();
let resumeTimer: ReturnType<typeof setTimeout> | undefined;
const ignoredDocumentWords = new Set<string>();
let portClient: PortClient | null = null;
let autoSaveTimeout: ReturnType<typeof setTimeout> | null = null;
let checkTimeout: ReturnType<typeof setTimeout> | null = null;
let latestRunId: string | null = null;
const activeRequestIds = new Set<string>();
const MAX_CONCURRENT_DOCUMENT_CHECKS = 4;
const MAX_LOCAL_CHUNKS_PER_RUN = 60;

let isChecking = false;
let checkPending = false;
let checkerError: { code: string; hint: string } | null = null;
/** Hash of the text the currently displayed verdict actually describes. */
let checkedHash: string | null = null;
/** Issues the model reported for that text that could not be located in it. */
let droppedCount = 0;
let droppedReasons: string[] = [];
let incompleteHint: string | null = null;
let lastCheck: { model: string; at: number } | null = null;
let workspaceContinuation: WorkspaceContinuation | null = null;
let dashboardStarted = false;
let consentGateBound = false;

// After a 429, stop auto-checking for a while instead of burning quota on
// every typing pause.
let rateLimitCooldownMs = 30_000;
let cooldownUntil = 0;
let cooldownRetryTimer: ReturnType<typeof setTimeout> | null = null;

export function __setRateLimitCooldownForTests(ms: number) {
  rateLimitCooldownMs = ms;
}

function runCheckerFromCurrentProgress(): void {
  void runChecker({ continueExisting: workspaceContinuation !== null });
}

function forceCheckerFromCurrentProgress(): void {
  if (cooldownRetryTimer) {
    clearTimeout(cooldownRetryTimer);
    cooldownRetryTimer = null;
  }
  cooldownUntil = 0;
  checkerError = null;
  runCheckerFromCurrentProgress();
}

function scheduleCooldownRetry() {
  if (cooldownRetryTimer) return;
  const delay = Math.max(0, cooldownUntil - Date.now()) + 50;
  cooldownRetryTimer = setTrackedTimeout(() => {
    cooldownRetryTimer = null;
    runCheckerFromCurrentProgress();
  }, delay);
}

/** Text-safe interpolation for any user- or model-supplied string. */
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface Suggestion {
  id: string;
  type: string;
  start: number;
  end: number;
  original: string;
  replacement: string;
  explanation: string;
}

interface WorkspaceContinuation {
  documentHash: string;
  nextChunkIndex: number;
  totalChunks: number;
  suggestions: Suggestion[];
  droppedCount: number;
  droppedReasons: string[];
  incompleteHint: string | null;
  model: string;
}

function spellingWordKey(word: string): string {
  return word.replaceAll('\u2019', "'").toLocaleLowerCase('en');
}

function ignoreSpellingWord(word: string): void {
  const key = spellingWordKey(word);
  ignoredDocumentWords.add(key);
  activeSuggestions = activeSuggestions.filter(
    (suggestion) => suggestion.type !== 'spelling' || spellingWordKey(suggestion.original) !== key,
  );
  finishReviewAction(activeSuggestions);
  renderSuggestions();
}

async function addSpellingToDictionary(issue: Suggestion, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  button.textContent = 'Saving\u2026';
  try {
    const saved = await addPersonalDictionaryWord(issue.original);
    const settings = saved ? null : await loadSettings();
    const alreadySaved = settings?.personalDictionary.some(
      (word) => spellingWordKey(word) === spellingWordKey(issue.original),
    );
    if (saved || alreadySaved) {
      ignoreSpellingWord(issue.original);
      return;
    }
    button.disabled = false;
    button.textContent = 'Could not save. Try again';
  } catch {
    button.disabled = false;
    button.textContent = 'Could not save. Try again';
  }
}

// ── Helper: tracked timeouts for test environments ───────────────
function setTrackedTimeout(cb: () => void, delay: number) {
  const id = setTimeout(cb, delay);
  if (typeof globalThis !== 'undefined') {
    // @ts-ignore
    if (!globalThis.__activeTimeouts) { // @ts-ignore
      globalThis.__activeTimeouts = [];
    } // @ts-ignore
    globalThis.__activeTimeouts.push(id);
  }
  return id;
}

// ── Readability / score ──────────────────────────────────────────
function countSyllables(word: string): number {
  word = word.toLowerCase().replace(/[^a-z]/g, '');
  if (word.length <= 3) return 1;
  const matches = word.match(/[aeiouy]+/g);
  let count = matches ? matches.length : 1;
  if (word.endsWith('e')) count--;
  return count <= 0 ? 1 : count;
}

function calculateReadability(text: string): number {
  const words = text.trim().split(/\s+/).filter((w) => w.length > 0);
  if (!words.length) return 100;
  const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 0).length || 1;
  const syllables = words.reduce((acc, w) => acc + countSyllables(w), 0);
  const score = 206.835 - 1.015 * (words.length / sentences) - 84.6 * (syllables / words.length);
  return Math.max(0, Math.min(100, Math.round(score)));
}

function updateScorePill(text: string) {
  const score = calculateReadability(text);
  const enough = text.trim().split(/\s+/).filter(Boolean).length >= 100;
  const meter = document.getElementById('reading-ease-meter') as HTMLMeterElement | null;
  const value = document.getElementById('reading-ease-value');
  if (meter) { meter.value = score; meter.hidden = !enough; meter.setAttribute('aria-valuetext', `${score} out of 100`); }
  if (value) value.textContent = enough ? `${score} / 100` : 'Not enough text';
  const el = document.getElementById('readability-score');
  if (!el) return;
  el.textContent = enough ? `Readability: ${score}` : 'Readability: not enough text';
  el.title = 'Estimated reading ease, not writing quality. Calculated for passages of at least 100 words.';
  if (!enough) { el.classList.remove('score-good','score-ok','score-poor'); return; }
  el.classList.remove('score-good', 'score-ok', 'score-poor');
  if (score >= 65) el.classList.add('score-good');
  else if (score >= 40) el.classList.add('score-ok');
  else el.classList.add('score-poor');
}

function updateWordCount(text: string) {
  const words = text.trim().split(/\s+/).filter((w) => w.length > 0);
  const count = text.trim().length === 0 ? 0 : words.length;
  const el = document.getElementById('word-count');
  if (el) el.textContent = `${count} word${count !== 1 ? 's' : ''}`;
}

// ── Text formatting ──────────────────────────────────────────────
function formatText(marker: string) {
  if(richEditor) { const chain=richEditor.editor.chain().focus(); if(marker==='**')chain.toggleBold().run(); else if(marker==='*')chain.toggleItalic().run(); else chain.toggleUnderline().run(); return; }
  const textarea = document.getElementById('editor-textarea') as HTMLTextAreaElement;
  if (!textarea) return;
  const start = textarea.selectionStart;
  const end = textarea.selectionEnd;
  const value = textarea.value;
  const selected = value.substring(start, end);
  const replacement = selected.length ? `${marker}${selected}${marker}` : `${marker}${marker}`;
  const newValue = value.substring(0, start) + replacement + value.substring(end);
  textarea.value = newValue;
  // Preserve selection around the wrapped content
  const newStart = start + marker.length;
  const newEnd   = selected.length ? start + marker.length + selected.length : start + marker.length;
  textarea.setSelectionRange(newStart, newEnd);
  // Update stats without re-focusing (which resets selection in some environments)
  updateWordCount(newValue);
  updateScorePill(newValue);
  triggerAutoSave();
  triggerChecker();
}


// ── Auto-save ────────────────────────────────────────────────────
function setSaveStatus(message:string, failed=false) {
  const status=document.getElementById('save-status');
  if(status) { status.textContent=message; status.dataset.state=failed?'error':message.startsWith('Saving')?'saving':'saved'; }
  const retry=document.getElementById('btn-retry-save'); if(retry)retry.hidden=!failed;
}
function triggerAutoSave() { void saveCurrentDocument(); }
function saveCurrentDocument(): Promise<boolean> {
  const id=activeDocumentId;
  const textarea=document.getElementById('editor-textarea') as HTMLTextAreaElement;
  if(!id || !textarea)return Promise.resolve(true);
  const updates: DocumentUpdates={title:(document.getElementById('editor-title') as HTMLInputElement)?.value || 'Untitled document',content:richEditor?.text ?? textarea.value,...(richEditor?{editorJson:richEditor.json,goals:documentGoals}:{})};
  const serialised=JSON.stringify({...updates,expectedRevision:documentRevisions.get(id) ?? 0});
  // Synchronous extension-origin journal protects the last keystroke until acknowledgement.
  try { localStorage.setItem(journalKey(id),serialised); } catch { /* beforeunload protects uncommitted edits */ }
  pendingSaves++; setSaveStatus('Saving…');
  const operation=saveChain.catch(()=>false).then(async()=>{
    try {
      const targetId=documentRedirects.get(id) ?? id;
      const saved=await updateDocument(targetId,{...updates,expectedRevision:documentRevisions.get(targetId) ?? 0});
      documentRevisions.set(targetId,saved.revision ?? 0);
      try { if(localStorage.getItem(journalKey(id))===serialised)localStorage.removeItem(journalKey(id)); } catch {}
      saveFailed=false; return true;
    } catch(error) {
      if(error instanceof DocumentConflictError){
        documentRedirects.set(id,error.recoveryId);documentRevisions.set(error.recoveryId,error.revision);
        if(activeDocumentId===id)activeDocumentId=error.recoveryId;
        try{if(localStorage.getItem(journalKey(id))===serialised)localStorage.removeItem(journalKey(id));}catch{}
        saveFailed=false;saveMessage='Saved as a recovered copy. Another tab changed the original.';setSaveStatus(saveMessage);
        return true;
      }
      saveFailed=true;
      setSaveStatus(error instanceof Error ? `Couldn’t save. ${error.message}` : 'Couldn’t save. Keep this tab open and try again.',true);
      return false;
    } finally { pendingSaves--; if(!pendingSaves && !saveFailed)setSaveStatus(saveMessage); }
  });
  saveChain=operation; return operation;
}
async function flushCurrentDocument(): Promise<boolean> {
  if(autoSaveTimeout){clearTimeout(autoSaveTimeout);autoSaveTimeout=null;}
  if(!pendingSaves && saveFailed)await saveCurrentDocument();
  while(pendingSaves){const latest=saveChain;await latest;if(latest===saveChain && !pendingSaves)break;}
  return !saveFailed;
}

// ── Checker ──────────────────────────────────────────────────────
function triggerChecker() {
  if (checkTimeout) clearTimeout(checkTimeout);
  cancelActiveChecks();
  workspaceContinuation = null;
  // Mark a check as pending the instant the user types, so the panel never
  // shows a stale verdict for text that has since changed.
  checkPending = true;
  incompleteHint = null;
  renderSuggestions();
  checkTimeout = setTrackedTimeout(() => { void runChecker(); }, 480);
}

function cancelActiveChecks(): void {
  latestRunId = null;
  if (activeRequestIds.size > 0) {
    portClient?.cancel([...activeRequestIds]);
    activeRequestIds.clear();
  }
  isChecking = false;
}

async function runChecker(options: { continueExisting?: boolean } = {}) {
  const textarea = document.getElementById('editor-textarea') as HTMLTextAreaElement;
  if (!textarea) return;
  const text = richEditor?.text ?? textarea.value;

  dismissed.update(text);
  if (!text.trim()) {
    activeSuggestions = [];
    checkerError = null;
    isChecking = false;
    checkPending = false;
    droppedCount = 0;
    incompleteHint = null;
    workspaceContinuation = null;
    checkedHash = null;
    cancelActiveChecks();
    renderSuggestions();
    return;
  }

  if (!portClient) {
    try { portClient = new PortClient(); } catch { return; }
  }
  if (portClient.dead) { renderConnectionFailed(); return; }
  const checkerClient = portClient;

  // Still cooling down after a rate limit — wait it out, then retry once.
  if (Date.now() < cooldownUntil) {
    scheduleCooldownRetry();
    return;
  }

  cancelActiveChecks();
  const runId = crypto.randomUUID();
  latestRunId = runId;
  const documentHash = fnvHash(text);
  const settings = await loadSettings();
  if (latestRunId !== runId || (richEditor?.text ?? textarea.value) !== text) return;
  clearTimeout(resumeTimer);
  if (settings.pauseUntil > Date.now()) {
    resumeTimer = setTrackedTimeout(() => { if (activeDocumentId) void runChecker(); },
      Math.min(900_000, settings.pauseUntil - Date.now()));
  }
  checkingDisabled=settings.pauseUntil > Date.now() || !settings.enabled || !Object.values(settings.categories).some(Boolean);
  if (checkingDisabled) { checkPending=false;isChecking=false;checkedHash=null;activeSuggestions=[];checkerError=null;incompleteHint=null;workspaceContinuation=null;lastCheck=null;renderSuggestions();return; }
  const chunks = chunkText(text, settings.dialect);
  const savedContinuation =
    options.continueExisting === true
    && workspaceContinuation?.documentHash === documentHash
    && workspaceContinuation.totalChunks === chunks.length
    && workspaceContinuation.nextChunkIndex < chunks.length
      ? workspaceContinuation
      : null;
  if (!savedContinuation) workspaceContinuation = null;
  const chunkLimit = settings.checkingMode === 'offline' ? Number.MAX_SAFE_INTEGER : MAX_LOCAL_CHUNKS_PER_RUN;
  const batchStart = savedContinuation?.nextChunkIndex ?? 0;
  const batchEnd = Math.min(chunks.length, batchStart + chunkLimit);

  isChecking = true;
  checkPending = false;
  updateWritingPulse();
  updateCheckButton();

  if (chunks.length === 0) {
    latestRunId = null;
    isChecking = false;
    checkerError = null;
    activeSuggestions = [];
    droppedCount = 0;
    droppedReasons = [];
    incompleteHint = null;
    workspaceContinuation = null;
    checkedHash = documentHash;
    renderSuggestions();
    return;
  }

  let remaining = batchEnd - batchStart;
  const merged: Suggestion[] = savedContinuation ? [...savedContinuation.suggestions] : [];
  let mergedDropped = savedContinuation?.droppedCount ?? 0;
  const mergedReasons = new Set<string>(savedContinuation?.droppedReasons ?? []);
  let mergedIncomplete: string | null = savedContinuation?.incompleteHint ?? null;
  let model = savedContinuation?.model ?? '';

  const finish = (): void => {
    if (latestRunId !== runId || remaining > 0) return;
    latestRunId = null;
    isChecking = false;
    checkerError = null;
    cooldownUntil = 0;
    checkedHash = documentHash;
    droppedCount = mergedDropped;
    droppedReasons = [...mergedReasons].slice(0, 3);
    incompleteHint = mergedIncomplete;
    lastCheck = { model, at: Date.now() };
    workspaceContinuation = batchEnd < chunks.length
      ? {
          documentHash,
          nextChunkIndex: batchEnd,
          totalChunks: chunks.length,
          suggestions: merged,
          droppedCount: mergedDropped,
          droppedReasons: [...mergedReasons].slice(0, 3),
          incompleteHint: mergedIncomplete,
          model,
        }
      : null;
    activeSuggestions = merged
      .filter(
        (suggestion) =>
          suggestion.type !== 'spelling'
          || !ignoredDocumentWords.has(spellingWordKey(suggestion.original)),
      )
      .sort((a, b) => a.start - b.start || a.end - b.end);
    renderSuggestions();
  };

  const previews = new Map<string, Suggestion[]>();
  let nextChunkIndex = batchStart;
  const dispatchNext = (): void => {
    if (latestRunId !== runId) return;
    while (
      nextChunkIndex < batchEnd
      && activeRequestIds.size < MAX_CONCURRENT_DOCUMENT_CHECKS
    ) {
      const chunk = chunks[nextChunkIndex++]!;
      const requestId = crypto.randomUUID();
      activeRequestIds.add(requestId);
      checkerClient.check(requestId, chunk.hash, chunk.text, (response) => {
        if (response.t === 'assistance') return;
        if (latestRunId !== runId) return;
        if (response.t === 'result' && response.provisional) {
          previews.set(requestId, response.issues.map(issue => ({
            ...issue, id: issue.id + '@' + (chunk.docOffset + issue.start),
            start: chunk.docOffset + issue.start, end: chunk.docOffset + issue.end,
          })));
          activeSuggestions = [...merged, ...Array.from(previews.values()).flat()]
            .filter(issue => issue.type !== 'spelling' || !ignoredDocumentWords.has(spellingWordKey(issue.original)))
            .sort((a,b) => a.start - b.start);
          renderSuggestions();
          return;
        }
        previews.delete(requestId);
        activeRequestIds.delete(requestId);
        if (response.t === 'error') {
          const remainingIds = [...activeRequestIds];
          activeRequestIds.clear();
          if (remainingIds.length > 0) checkerClient.cancel(remainingIds);
          latestRunId = null;
          isChecking = false;
          checkerError = { code: response.code, hint: response.hint };
          if (response.code === 'rate_limit' || response.code === 'unavailable') {
            cooldownUntil = Date.now() + rateLimitCooldownMs;
            scheduleCooldownRetry();
          }
          console.error('Checker error:', response.hint);
          renderSuggestions();
          if (checkerClient.dead) renderConnectionFailed();
          return;
        }

        lastCoverage = response.coverage ?? 'ai-assisted';
        model = response.model || model;
        if (response.incomplete?.hint && !mergedIncomplete) {
          mergedIncomplete = response.incomplete.hint;
        }
        mergedDropped += Math.max(0, Math.floor(Number(response.dropped) || 0));
        for (const reason of response.droppedReasons ?? []) {
          if (typeof reason === 'string') mergedReasons.add(reason);
        }
        for (const issue of response.issues) {
          const start = chunk.docOffset + issue.start;
          merged.push({
            id: `${issue.id}@${start}`,
            type: issue.type,
            start,
            end: chunk.docOffset + issue.end,
            original: issue.original,
            replacement: issue.replacement,
            explanation: issue.explanation,
          });
        }
        remaining--;
        dispatchNext();
        finish();
      }, documentGoals);
    }
  };

  dispatchNext();
}

function renderConnectionFailed() {
  const list = document.getElementById('suggestions-list');
  if (!list) return;
  list.innerHTML = `
    <div class="connection-error">
      <p>Could not reach the Inkwell background service.</p>
      <button id="btn-reconnect-port" class="btn-ghost btn-sm">Retry</button>
    </div>`;
  document.getElementById('btn-reconnect-port')?.addEventListener('click', () => {
    portClient?.destroy();
    portClient = null;
    forceCheckerFromCurrentProgress();
  });
}

// ── Suggestions rendering ────────────────────────────────────────
function selectSuggestion(id: string | null, revealText = false): void {
  const issue=activeSuggestions.find(s=>s.id===id);
  const next=issue?.id ?? null;
  if(next===null && selectedSuggestionId===null)return;
  selectedSuggestionId=next;
  if(issue){
    document.querySelector<HTMLButtonElement>('[data-review="suggestions"]')?.click();
    if(activeFilter!=='all' && activeFilter!==issue.type)document.querySelector<HTMLButtonElement>('[data-filter="all"]')?.click();
    document.getElementById('editor-container')?.classList.add('review-open');
    document.getElementById('btn-review-toggle')?.setAttribute('aria-expanded','true');
    if(revealText)richEditor?.selectIssue(issue);
  }
  document.querySelectorAll<HTMLElement>('.suggestion-card').forEach(card=>{
    const selected=card.dataset.id===next;
    card.classList.toggle('highlighted',selected);
    if(selected)card.setAttribute('aria-current','true');else card.removeAttribute('aria-current');
    if(selected && !revealText)card.scrollIntoView({block:'nearest',behavior:'instant'});
  });
  richEditor?.decorate(activeSuggestions,selectedSuggestionId);
}

function renderSuggestions() {
  const list = document.getElementById('suggestions-list');
  const emptyEl = document.getElementById('suggestions-empty');
  const idleEl = document.getElementById('suggestions-idle');
  const overlay = document.getElementById('underline-overlay');
  if (!list) return;
  activeSuggestions = activeSuggestions.filter(issue => !dismissed.has(issue));
  if(!activeSuggestions.some(s=>s.id===selectedSuggestionId))selectedSuggestionId=null;
  // Clear stale editor marks even when rendering an empty or error state.
  richEditor?.decorate(activeSuggestions,selectedSuggestionId);
  list.innerHTML = '';
  if (overlay) overlay.innerHTML = '';

  updateWritingPulse();
  updateEditActions();
  updateCheckButton();

  if (idleEl) idleEl.style.display = 'none';

  // Provider/connection failure: show an actionable card instead of silence.
  if (checkerError) {
    if (emptyEl) emptyEl.style.display = 'none';
    const isRateLimit = checkerError.code === 'rate_limit';
    const errorCard = document.createElement('div');
    errorCard.className = 'checker-error';
    errorCard.setAttribute('role', 'alert');
    errorCard.innerHTML = `
      <div class="checker-error-title">${isRateLimit ? 'Taking a short breather' : 'Inkwell can’t check right now'}</div>
      <p class="checker-error-hint">${esc(checkerError.hint)}${isRateLimit ? ' Inkwell has paused checking and will retry on its own.' : ''}</p>
      <div class="checker-error-actions">
        <button class="btn-retry-check btn-primary btn-sm">Try again</button>
        <button class="btn-error-settings btn-ghost btn-sm">Provider settings</button>
      </div>`;
    errorCard.querySelector('.btn-retry-check')?.addEventListener('click', forceCheckerFromCurrentProgress);
    errorCard.querySelector('.btn-error-settings')?.addEventListener('click', async () => {
      if(!await flushCurrentDocument())return;
      hideEditor();
      showSettings();
    });
    list.appendChild(errorCard);
    return;
  }

  const filtered = activeFilter === 'all'
    ? activeSuggestions
    : activeSuggestions.filter((s) => s.type === activeFilter);

  if (workspaceContinuation) {
    if (emptyEl) emptyEl.style.display = 'none';
    const card = document.createElement('div');
    card.className = 'checker-partial workspace-check-paused';
    card.setAttribute('role', 'status');
    card.innerHTML = `
      <div class="checker-partial-title">Large document check paused</div>
      <p class="checker-partial-hint">
        Checked sections 1 to ${workspaceContinuation.nextChunkIndex} of ${workspaceContinuation.totalChunks}.
        Continue when you are ready to use the model for the next batch.
      </p>
      <div class="checker-error-actions">
        <button class="btn-continue-check btn-primary btn-sm">Continue check</button>
      </div>`;
    card.querySelector('.btn-continue-check')?.addEventListener('click', () => {
      void runChecker({ continueExisting: true });
    });
    list.appendChild(card);
  }

  if (incompleteHint) {
    if (emptyEl) emptyEl.style.display = 'none';
    const card = document.createElement('div');
    card.className = 'checker-partial';
    card.setAttribute('role', 'status');
    card.innerHTML = `
      <div class="checker-partial-title">Contextual check incomplete</div>
      <p class="checker-partial-hint">
        Inkwell kept the local spelling and rule suggestions it could verify. Grammar, clarity and tone may be incomplete.
      </p>
      <p class="checker-partial-reason">${esc(incompleteHint)}</p>
      <div class="checker-error-actions">
        <button class="btn-retry-check btn-primary btn-sm">Try contextual check again</button>
        <button class="btn-error-settings btn-ghost btn-sm">Provider settings</button>
      </div>`;
    card.querySelector('.btn-retry-check')?.addEventListener('click', forceCheckerFromCurrentProgress);
    card.querySelector('.btn-error-settings')?.addEventListener('click', async () => {
      if(!await flushCurrentDocument())return;
      hideEditor();
      showSettings();
    });
    list.appendChild(card);
  }

  // The model reported problems that couldn't be matched to the text. Saying
  // "looks clear" here would be a lie, so say exactly what happened.
  if (droppedCount > 0 && activeSuggestions.length === 0) {
    if (emptyEl) emptyEl.style.display = 'none';
    const card = document.createElement('div');
    card.className = 'checker-partial';
    card.setAttribute('role', 'status');
    card.innerHTML = `
      <div class="checker-partial-title">Couldn’t use ${droppedCount} suggestion${droppedCount === 1 ? '' : 's'}</div>
      <p class="checker-partial-hint">
        Your model flagged ${droppedCount} problem${droppedCount === 1 ? '' : 's'}, but quoted text that isn’t in your
        document or replied in a format Inkwell couldn’t read, so it can’t show you where.
        Try checking again, or switch to a stronger model.
      </p>
      ${droppedReasons.length ? `<p class="checker-partial-reason">${esc(droppedReasons[0]!)}</p>` : ''}
      <div class="checker-error-actions">
        <button class="btn-retry-check btn-primary btn-sm">Check again</button>
        <button class="btn-error-settings btn-ghost btn-sm">Change model</button>
      </div>`;
    card.querySelector('.btn-retry-check')?.addEventListener('click', forceCheckerFromCurrentProgress);
    card.querySelector('.btn-error-settings')?.addEventListener('click', async () => {
      if(!await flushCurrentDocument())return;
      hideEditor();
      showSettings();
    });
    list.appendChild(card);
    return;
  }

  if (filtered.length === 0) {
    const emptyCopy = emptyEl?.querySelector<HTMLElement>('.sugg-empty-text');
    if (emptyCopy) {
      emptyCopy.textContent = activeFilter === 'all'
        ? 'Writing looks clear. Inkwell will keep monitoring as you type.'
        : `No ${activeFilter} suggestions in this document.`;
    }
    const state = document.getElementById('writing-pulse')?.dataset.state;
    if (emptyCopy && state === 'clear' && lastCoverage === 'offline') {
      emptyCopy.textContent = 'No issues found by offline spelling and grammar rules. AI review is optional.';
    }
    if (emptyEl) emptyEl.style.display = (state === 'clear' || state === 'review') && !incompleteHint && !workspaceContinuation ? 'flex' : 'none';
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';

  // Keep status messages and retry controls outside the list of edits.
  const items = document.createElement('div');
  items.className = 'suggestion-items';
  items.setAttribute('role', 'list');
  list.appendChild(items);
  filtered.forEach((issue) => {
    const card = document.createElement('div');
    card.className = `suggestion-card ${issue.type}${issue.id===selectedSuggestionId?' highlighted':''}`;
    card.setAttribute('role', 'listitem');
    card.dataset.id = issue.id;
    if(issue.id===selectedSuggestionId)card.setAttribute('aria-current','true');
    card.innerHTML = `
      <div class="suggestion-heading"><strong class="suggestion-explanation">${esc(issue.explanation)}</strong><button type="button" class="btn-locate-suggestion" aria-label="Show ${esc(issue.original)} in text" title="Show in text">↗</button></div>
      <div class="suggestion-original"><del>${esc(issue.original)}</del> <span aria-hidden="true">→</span> <ins>${esc(issue.replacement)}</ins></div>
      <div class="suggestion-type">${esc(issue.type)}</div>
      <div class="suggestion-actions">
        <button type="button" class="btn-accept-suggestion">Accept</button>
        <button type="button" class="btn-dismiss-suggestion" aria-label="Dismiss suggestion for ${esc(issue.original)}">Dismiss</button>
        ${issue.type === 'spelling' && /^[\p{L}]+(?:['’\-][\p{L}]+)*$/u.test(issue.original) && issue.original.length<=80 ? `
          <button type="button" class="btn-add-dictionary" title="Add to dictionary" aria-label="Add to dictionary">Add to dictionary</button>
          <button type="button" class="btn-ignore-all">Ignore all</button>
        ` : ''}
      </div>`;

    const accept = card.querySelector('.btn-accept-suggestion')!;
    accept.setAttribute('aria-label', correctionLabel('Accept', issue));
    accept.addEventListener('click', () => acceptSuggestion(issue));
    card.querySelector('.btn-locate-suggestion')?.addEventListener('click',()=>selectSuggestion(issue.id,true));
    card.addEventListener('click',event=>{if(!(event.target as Element).closest('button'))selectSuggestion(issue.id,true);});
    card.querySelector('.btn-dismiss-suggestion')?.addEventListener('click', () => dismissSuggestion(issue.id));
    card.querySelector<HTMLButtonElement>('.btn-add-dictionary')?.addEventListener('click', (event) => {
      void addSpellingToDictionary(issue, event.currentTarget as HTMLButtonElement);
    });
    card.querySelector('.btn-ignore-all')?.addEventListener('click', () => ignoreSpellingWord(issue.original));
    items.appendChild(card);
  });

  renderUnderlines(activeSuggestions);
}

// ── Squiggly underlines (mirror-measured, scroll-synced) ────────
function renderUnderlines(issues: Suggestion[]) {
  if(richEditor){richEditor.decorate(issues,selectedSuggestionId);return;}
  const overlay = document.getElementById('underline-overlay');
  const textarea = document.getElementById('editor-textarea') as HTMLTextAreaElement | null;
  if (!overlay) return;
  overlay.innerHTML = '';
  if (!textarea || issues.length === 0) return;

  const fragments = measureTextareaRanges(
    textarea,
    issues.map((i) => ({ start: i.start, end: i.end })),
  );

  issues.forEach((issue, index) => {
    const rects = fragments[index] ?? [];
    const spans = rects.length > 0 ? rects : [null];
    for (const rect of spans) {
      const underline = document.createElement('span');
      underline.className = `squiggly-underline ${issue.type}`;
      underline.dataset.id = issue.id;
      if (rect) {
        underline.style.left = `${rect.left}px`;
        underline.style.top = `${rect.top}px`;
        underline.style.width = `${rect.width}px`;
        underline.style.height = `${rect.height}px`;
      } else {
        // No layout engine (unit tests) or scrolled out of view — keep the
        // element for interaction contracts but park it off-screen.
        underline.style.left = '-9999px';
        underline.style.top = '0px';
        underline.style.width = '0px';
      }
      underline.addEventListener('click', () => selectSuggestion(issue.id));
      overlay.appendChild(underline);
    }
  });
}

let underlineRepaintScheduled = false;
function scheduleUnderlineRepaint() {
  if (underlineRepaintScheduled) return;
  underlineRepaintScheduled = true;
  requestAnimationFrame(() => {
    underlineRepaintScheduled = false;
    renderUnderlines(activeSuggestions);
  });
}

/** Footer line: which model produced the verdict on screen, and when. */
function updateCheckProvenance() {
  const el = document.getElementById('check-provenance');
  if (!el) return;
  if (!lastCheck) {
    el.textContent = '';
    el.hidden = true;
    return;
  }
  const time = new Date(lastCheck.at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  el.textContent = lastCheck.model
    ? `Last checked ${time} with ${lastCheck.model}`
    : `Last checked ${time}`;
  el.hidden = false;
}

function updateWritingPulse() {
  updateReviewActivity();
  const pulse = document.getElementById('writing-pulse');
  const textarea = document.getElementById('editor-textarea') as HTMLTextAreaElement | null;
  if (!pulse) return;

  const count = activeSuggestions.length;
  const text = richEditor?.text ?? textarea?.value ?? '';
  const hasText = Boolean(text.trim());
  // "Clear" may only be claimed for text that was actually checked.
  const verdictMatchesText = hasText && checkedHash !== null && checkedHash === fnvHash(text);

  if(checkingDisabled){pulse.textContent='Checking is switched off';pulse.dataset.state='disabled';}
  else if (checkerError) {
    pulse.textContent = 'Checker unavailable';
    pulse.dataset.state = 'error';
  } else if (isChecking || checkPending) {
    pulse.textContent = 'Checking…';
    pulse.dataset.state = 'checking';
  } else if (!hasText) {
    pulse.textContent = 'Start writing to review';
    pulse.dataset.state = 'idle';
  } else if (!verdictMatchesText) {
    pulse.textContent = 'Not checked yet';
    pulse.dataset.state = 'unchecked';
  } else if (workspaceContinuation || incompleteHint || (droppedCount > 0 && count === 0)) {
    pulse.textContent = 'Needs a closer look';
    pulse.dataset.state = 'partial';
  } else if (count === 0) {
    pulse.textContent = lastCoverage === 'offline' ? 'Offline check complete' : 'No issues found';
    pulse.dataset.state = 'clear';
  } else {
    pulse.textContent = `${count} suggestion${count === 1 ? '' : 's'} to review`;
    pulse.dataset.state = 'review';
  }

  // Announce the settled count once. Replacing the live list used to read
  // every suggestion aloud on each render, even when scrolling or filtering.
  const announcement = document.getElementById('review-announcement');
  if (announcement && !isChecking && !checkPending && announcement.textContent !== pulse.textContent) {
    announcement.textContent = hasText ? pulse.textContent : '';
  }
  updateCheckProvenance();

  document.querySelectorAll<HTMLButtonElement>('.sugg-tab').forEach((tab) => {
    const filter = tab.dataset.filter || 'all';
    const tabCount = filter === 'all'
      ? count
      : activeSuggestions.filter((suggestion) => suggestion.type === filter).length;
    const countEl = tab.querySelector('.tab-count');
    if (countEl) countEl.textContent = tabCount ? String(tabCount) : '';
  });
}

function updateCheckButton() {
  const button = document.getElementById('btn-check-now') as HTMLButtonElement | null;
  if (!button) return;
  button.textContent = workspaceContinuation ? 'Continue check' : 'Check now';
  button.disabled = isChecking;
}

// ── Undo ─────────────────────────────────────────────────────────
const UNDO_LIMIT = 50;
let undoStack: Snapshot[] = [];

function pushUndo(textarea: HTMLTextAreaElement) {
  undoStack.push(snapshot(textarea));
  if (undoStack.length > UNDO_LIMIT) undoStack.shift();
  updateEditActions();
}

function undoLastFix() {
  if(richEditor){richEditor.undo();return;}
  const textarea = document.getElementById('editor-textarea') as HTMLTextAreaElement;
  const snap = undoStack.pop();
  if (!textarea || !snap) return;
  restore(textarea, snap);
  updateEditActions();
  handleTextareaInput();
  if (autoSaveTimeout) { clearTimeout(autoSaveTimeout); autoSaveTimeout = null; }
  void saveCurrentDocument();
}

/** Keeps the Fix all / Undo controls in step with what is actually possible. */
function updateEditActions() {
  const undo = document.getElementById('btn-undo') as HTMLButtonElement | null;
  if (undo) undo.disabled = richEditor ? !richEditor.editor.can().undo() : undoStack.length === 0;

  const fixAll = document.getElementById('btn-fix-all') as HTMLButtonElement | null;
  if (fixAll) {
    const count = activeSuggestions.filter(s=>s.type!=='style').length;
    fixAll.hidden = count < 2;
    fixAll.textContent = 'Review all (' + count + ')';
  }
}

function acceptSuggestion(issue: Suggestion) {
  if (richEditor) {
    // The editor's update callback invalidates the previous review immediately.
    const remaining = activeSuggestions.filter(s => s.id !== issue.id);
    if (richEditor.apply([issue])) {
      finishReviewAction(remaining);
      renderSuggestions();
    }
    return;
  }
  const textarea = document.getElementById('editor-textarea') as HTMLTextAreaElement;
  if (!textarea) return;
  // Snapshot before the edit so Undo can put it back even when the browser's
  // own history is unavailable.
  pushUndo(textarea);
  const offset = issue.replacement.length - (issue.end - issue.start);
  replaceRange(textarea, issue.start, issue.end, issue.replacement);
  activeSuggestions = activeSuggestions
    .filter((s) => s.id !== issue.id)
    .map((s) => s.start >= issue.end ? { ...s, start: s.start + offset, end: s.end + offset } : s);
  selectFilter(activeSuggestions.some(s => s.type === activeFilter) ? activeFilter : 'all');
  renderSuggestions();
  handleTextareaInput();
  if (autoSaveTimeout) { clearTimeout(autoSaveTimeout); autoSaveTimeout = null; }
  void saveCurrentDocument();
}

/** Applies every current suggestion as one undoable step. */
function fixAllSuggestions() {
  if(richEditor){showBatchReview();return;}
  const textarea = document.getElementById('editor-textarea') as HTMLTextAreaElement;
  if (!textarea || activeSuggestions.length === 0) return;
  pushUndo(textarea);
  const applied = applyEdits(
    textarea,
    activeSuggestions.map((s) => ({
      start: s.start,
      end: s.end,
      original: s.original,
      replacement: s.replacement,
    })),
  );
  if (applied === 0) {
    undoStack.pop(); // nothing changed — don't leave a no-op undo step
    updateEditActions();
    return;
  }
  activeSuggestions = [];
  renderSuggestions();
  handleTextareaInput();
  if (autoSaveTimeout) { clearTimeout(autoSaveTimeout); autoSaveTimeout = null; }
  void saveCurrentDocument();
}

function dismissSuggestion(id: string) {
  const issue = activeSuggestions.find(item => item.id === id);
  if (issue) dismissed.add(issue);
  finishReviewAction(activeSuggestions.filter(s => s.id !== id));
  renderSuggestions();
}

// ── Editor input handler ─────────────────────────────────────────
function handleTextareaInput() {
  const textarea = document.getElementById('editor-textarea') as HTMLTextAreaElement;
  if (!textarea) return;
  const text = richEditor?.text ?? textarea.value;
  dismissed.update(text);
  updateEditActions();
  updateWordCount(text);
  updateScorePill(text);
  triggerAutoSave();
  triggerChecker();
}

// ── View switching (using style.display for test compatibility) ──
function showDocList() {
  document.title = 'My Inkwell';
  const docList = document.getElementById('document-list');
  const documentIndexHeading = document.querySelector<HTMLElement>('.document-index-heading');
  const trashList = document.getElementById('trash-list');
  const settingsView = document.getElementById('settings-view');
  const trashEmpty = document.getElementById('trash-empty');
  const emptyTrashBtn = document.getElementById('btn-empty-trash');
  const hubHeading = document.getElementById('hub-heading');
  const newDocHubBtn = document.getElementById('btn-new-doc-hub');

  if (docList) docList.style.display = 'block';
  if (documentIndexHeading) documentIndexHeading.style.display = 'block';
  if (trashList) trashList.style.display = 'none';
  if (trashEmpty) trashEmpty.style.display = 'none';
  if (settingsView) settingsView.style.display = 'none';
  if (emptyTrashBtn) emptyTrashBtn.style.display = 'none';
  if (newDocHubBtn) newDocHubBtn.style.display = 'inline-flex';
  if (hubHeading) hubHeading.textContent = 'Docs';
  const searchRow = document.getElementById('hub-search-row');
  if (searchRow) searchRow.style.display = 'flex';

  ['nav-active-docs', 'nav-trash', 'nav-settings'].forEach((id) => {
    document.getElementById(id)?.classList.remove('active');
    document.getElementById(id)?.removeAttribute('aria-current');
  });
  document.getElementById('nav-active-docs')?.classList.add('active');
  document.getElementById('nav-active-docs')?.setAttribute('aria-current', 'page');
}

function showTrashList() {
  document.title = 'Trash | My Inkwell';
  const docList = document.getElementById('document-list');
  const documentIndexHeading = document.querySelector<HTMLElement>('.document-index-heading');
  const trashList = document.getElementById('trash-list');
  const docsEmpty = document.getElementById('docs-empty');
  const settingsView = document.getElementById('settings-view');
  const emptyTrashBtn = document.getElementById('btn-empty-trash');
  const hubHeading = document.getElementById('hub-heading');
  const newDocHubBtn = document.getElementById('btn-new-doc-hub');

  if (docList) docList.style.display = 'none';
  if (documentIndexHeading) documentIndexHeading.style.display = 'none';
  if (docsEmpty) docsEmpty.style.display = 'none';
  if (trashList) trashList.style.display = 'block';
  if (settingsView) settingsView.style.display = 'none';
  if (emptyTrashBtn) emptyTrashBtn.style.display = 'inline-flex';
  if (newDocHubBtn) newDocHubBtn.style.display = 'none';
  if (hubHeading) hubHeading.textContent = 'Trash';
  const searchRow = document.getElementById('hub-search-row');
  if (searchRow) searchRow.style.display = 'flex';

  ['nav-active-docs', 'nav-trash', 'nav-settings'].forEach((id) => {
    document.getElementById(id)?.classList.remove('active');
    document.getElementById(id)?.removeAttribute('aria-current');
  });
  document.getElementById('nav-trash')?.classList.add('active');
  document.getElementById('nav-trash')?.setAttribute('aria-current', 'page');
}

function showSettings() {
  document.title = 'Settings | My Inkwell';
  const docList = document.getElementById('document-list');
  const documentIndexHeading = document.querySelector<HTMLElement>('.document-index-heading');
  const trashList = document.getElementById('trash-list');
  const docsEmpty = document.getElementById('docs-empty');
  const trashEmpty = document.getElementById('trash-empty');
  const settingsView = document.getElementById('settings-view');
  const emptyTrashBtn = document.getElementById('btn-empty-trash');
  const hubHeading = document.getElementById('hub-heading');
  const newDocHubBtn = document.getElementById('btn-new-doc-hub');

  if (docList) docList.style.display = 'none';
  if (documentIndexHeading) documentIndexHeading.style.display = 'none';
  if (docsEmpty) docsEmpty.style.display = 'none';
  if (trashList) trashList.style.display = 'none';
  if (trashEmpty) trashEmpty.style.display = 'none';
  if (settingsView) settingsView.style.display = 'block';
  if (emptyTrashBtn) emptyTrashBtn.style.display = 'none';
  if (newDocHubBtn) newDocHubBtn.style.display = 'none';
  if (hubHeading) hubHeading.textContent = 'Settings';
  const searchRow = document.getElementById('hub-search-row');
  if (searchRow) searchRow.style.display = 'none';

  ['nav-active-docs', 'nav-trash', 'nav-settings'].forEach((id) => {
    document.getElementById(id)?.classList.remove('active');
    document.getElementById(id)?.removeAttribute('aria-current');
  });
  document.getElementById('nav-settings')?.classList.add('active');
  document.getElementById('nav-settings')?.setAttribute('aria-current', 'page');
}

function updateDocumentTabTitle() {
  if (!activeDocumentId) return;
  const title = (document.getElementById('editor-title') as HTMLInputElement | null)?.value.trim();
  document.title = `${title || 'Untitled document'} | My Inkwell`;
}

/** Opens the focused editor workspace: the docs hub is replaced, not stacked. */
function showEditor() {
  documentSidebar?.setCurrent(activeDocumentId);
  const editor = document.getElementById('editor-container');
  if (editor) editor.style.display = 'flex';
  const hub = document.querySelector<HTMLElement>('.hub-view');
  if (hub) hub.style.display = 'none';
  const idleEl = document.getElementById('suggestions-idle');
  if (idleEl) idleEl.style.display = 'none';
}

function hideEditor() {
  document.title = 'My Inkwell';
  documentSidebar?.setCurrent(null);
  documentSelection++;
  const editor = document.getElementById('editor-container');
  if (editor) editor.style.display = 'none';
  const hub = document.querySelector<HTMLElement>('.hub-view');
  if (hub) hub.style.display = '';
}

/**
 * Save pending edits before leaving the document for the docs hub.
 */
async function closeEditor(): Promise<void> {
  if(!await flushCurrentDocument())return;
  invalidateAssistance();cancelActiveChecks(); activeDocumentId=null; hideEditor(); showDocList(); await renderDocLists();
}

// ── Document selection ───────────────────────────────────────────
export async function selectDocument(id: string) {
  const selection=++documentSelection;
  if (activeDocumentId && !await flushCurrentDocument()) return;
  invalidateAssistance();
  cancelActiveChecks();
  documentRedirects.clear();
  dismissed.clear();
  clearTimeout(resumeTimer);
  ignoredDocumentWords.clear();

  try {
    const doc = await getDocument(id);
    if(selection!==documentSelection)return;
    if (doc && !doc.inTrash) {
      const goals=doc.goals ?? (await loadSettings()).writingGoals;
      if(selection!==documentSelection)return;
      if(richEditor && doc.content.length>400_000){
        activeDocumentId=null;hideEditor();showDocList();
        const notice=document.getElementById('import-status');
        if(notice){notice.hidden=false;notice.textContent='This archived draft exceeds the 400,000-character editor limit. Its complete original is safe in storage and backups. ';const download=document.createElement('button');download.className='btn-ghost';download.textContent='Download complete text';download.addEventListener('click',()=>exportDocument('txt',doc.title,doc.content));notice.append(download);}
        return;
      }
      // Load before switching identity. A rejected import must never reuse another draft's text.
      if(richEditor)richEditor.load(doc.content,doc.editorJson);
      activeDocumentId=id;
      showDocList();
      showEditor();
      const titleEl = document.getElementById('editor-title') as HTMLInputElement;
      const textarea = document.getElementById('editor-textarea') as HTMLTextAreaElement;
      if (titleEl) titleEl.value = doc.title;
      updateDocumentTabTitle();
      documentRevisions.set(id,doc.revision ?? 0);
      documentGoals=goals;
      if (textarea) textarea.value = richEditor?.text ?? doc.content;
      saveFailed=false; saveMessage='Saved';setSaveStatus(saveMessage);
      refreshGoalControls();
      updateWordCount(doc.content);
      updateScorePill(doc.content);
      // A new document carries no verdict, and no undo history from the last.
      activeSuggestions = [];
      selectFilter('all');
      undoStack = [];
      checkedHash = null;
      droppedCount = 0;
      incompleteHint = null;
      workspaceContinuation = null;
      lastCheck = null;
      checkerError = null;
      renderSuggestions();
      runChecker();
    } else {
      hideEditor();
    }
  } catch (e) { console.error('selectDocument failed:', e);activeDocumentId=null;hideEditor();showDocList();const notice=document.getElementById('import-status');if(notice){notice.hidden=false;notice.textContent='Could not open this document safely. The stored original is unchanged. Download a backup from Settings to retain a copy.';} }

  await renderDocLists();
}

// ── Trash operations ─────────────────────────────────────────────
async function trashDoc(id: string) {
  try {
    if(activeDocumentId===id && !await flushCurrentDocument())return;
    await moveToTrash(id);
    if (activeDocumentId === id) {
      activeDocumentId = null;
      hideEditor();
    }
  } catch (e) { console.error(e); }
  await renderDocLists();
}

async function restoreDoc(id: string) {
  try {
    await restoreFromTrash(id);
    await selectDocument(id);
  } catch (e) { console.error(e); }
}

async function permanentlyDeleteDoc(id: string) {
  try { await deleteDocumentPermanently(id); } catch (e) { console.error(e); }
  await renderDocLists();
}

async function emptyTrash() {
  try {
    const metadata = await getDocumentsMetadata();
    for (const doc of metadata.filter((m) => m.inTrash)) {
      await deleteDocumentPermanently(doc.id);
    }
  } catch (e) { console.error(e); }
  await renderDocLists();
}

// ── Render doc lists ─────────────────────────────────────────────
let documentListRender=0;
export async function renderDocLists() {
  const render=++documentListRender;
  const docListEl   = document.getElementById('document-list');
  const trashListEl = document.getElementById('trash-list');
  const docsEmptyEl = document.getElementById('docs-empty');
  const trashEmptyEl = document.getElementById('trash-empty');
  const searchInput = document.getElementById('search-docs') as HTMLInputElement;
  const query = searchInput?.value.toLowerCase() || '';


  try {
    const metadata = await getDocumentsMetadata();
    if(render!==documentListRender)return;
    docListEl?.replaceChildren();trashListEl?.replaceChildren();
    let activeDocs = metadata.filter((m) => !m.inTrash);
    documentSidebar?.updateDocuments(activeDocs);
    let trashDocs  = metadata.filter((m) => m.inTrash);
    if (query) activeDocs = activeDocs.filter((d) => d.title.toLowerCase().includes(query));

    // Active docs
    if (activeDocs.length === 0) {
      if (docsEmptyEl && docListEl?.style.display !== 'none') docsEmptyEl.style.display = 'flex';
    } else {
      if (docsEmptyEl) docsEmptyEl.style.display = 'none';
      activeDocs.forEach((doc) => {
        const item = document.createElement('div');
        item.className = `doc-item ${doc.id === activeDocumentId ? 'doc-card active' : 'doc-card'}`;
        item.setAttribute('role', 'listitem');
        const updated = new Date(doc.updatedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
        item.innerHTML = `
          <div class="doc-card-symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none"><path d="M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></div>
          <div class="doc-card-actions">
            <button class="btn-card-trash btn-trash-doc" title="Move to trash" aria-label="Move '${esc(doc.title)}' to trash">
              <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path d="M4 5h8l-.7 8H4.7L4 5zm2-2h4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
              </svg>
            </button>
          </div>
          <button type="button" class="doc-title doc-card-title">${esc(doc.title)}</button>
          <div class="doc-snippet doc-card-snippet">${esc(doc.snippet || '')}</div>
          <div class="doc-card-meta">Edited ${updated}</div>`;
        item.querySelector('.doc-title')?.addEventListener('click', () => void selectDocument(doc.id));
        item.querySelector('.doc-snippet')?.addEventListener('click', () => void selectDocument(doc.id));
        item.querySelector('.doc-card-meta')?.addEventListener('click', () => void selectDocument(doc.id));
        item.querySelector('.btn-trash-doc')?.addEventListener('click', (e) => {
          e.stopPropagation();
          void trashDoc(doc.id);
        });
        docListEl?.appendChild(item);
      });
    }

    // Trash docs
    if (trashDocs.length === 0) {
      if (trashEmptyEl && trashListEl?.style.display !== 'none') trashEmptyEl.style.display = 'flex';
    } else {
      if (trashEmptyEl) trashEmptyEl.style.display = 'none';
      trashDocs.forEach((doc) => {
        const item = document.createElement('div');
        item.className = 'trash-item trash-card';
        item.setAttribute('role', 'listitem');
        item.innerHTML = `
          <span class="doc-title trash-card-title">${esc(doc.title)}</span>
          <div class="trash-card-actions">
            <button class="btn-restore-doc btn-restore">Restore</button>
            <button class="btn-perm-delete-doc btn-perm-delete">Delete forever</button>
          </div>`;
        item.querySelector('.btn-restore-doc')?.addEventListener('click', () => void restoreDoc(doc.id));
        item.querySelector('.btn-perm-delete-doc')?.addEventListener('click', () => void permanentlyDeleteDoc(doc.id));
        trashListEl?.appendChild(item);
      });
    }
  } catch (e) { console.error('renderDocLists failed:', e); }
}

// ── Settings ─────────────────────────────────────────────────────
function settingsEls() {
  return {
    modelEl:    document.getElementById('settings-provider-model') as HTMLInputElement | null,
    strictEl:   document.getElementById('settings-strictness') as HTMLSelectElement | null,
    spellingEl: document.getElementById('settings-categories-spelling') as HTMLInputElement | null,
    grammarEl:  document.getElementById('settings-categories-grammar') as HTMLInputElement | null,
    punctEl:    document.getElementById('settings-categories-punctuation') as HTMLInputElement | null,
    styleEl:    document.getElementById('settings-categories-style') as HTMLInputElement | null,
    statusEl:   document.getElementById('settings-status') as HTMLElement | null,
  };
}

function showSettingsStatus(tone: 'ok' | 'error' | 'busy', message: string): void {
  const { statusEl } = settingsEls();
  if (!statusEl) return;
  statusEl.textContent = message;
  statusEl.setAttribute('data-tone', tone);
}

let settingsProvider: Settings['provider'] | undefined;
let settingsModelPicker: ReturnType<typeof bindModelPicker> | undefined;
let settingsModelGeneration = 0;
function updateCheckingModeUi(): void {
  const offline = (document.getElementById('settings-checking-mode') as HTMLSelectElement|null)?.value === 'offline';
  const card=document.getElementById('settings-provider-card');if(card)card.hidden=offline;
}
async function refreshSettingsValues(): Promise<void> {
  try {
    const settings = await loadSettings();
    const providerChanged = settingsProvider?.baseUrl !== settings.provider.baseUrl;
    settingsProvider=settings.provider;
    const { modelEl, strictEl, spellingEl, grammarEl, punctEl, styleEl } = settingsEls();
    const mode=document.getElementById('settings-checking-mode') as HTMLSelectElement|null;if(mode)mode.value=settings.checkingMode;
    if (modelEl) modelEl.value = settings.provider.model;
    if (providerChanged) { settingsModelPicker?.reset(); settingsModelGeneration++; }
    else settingsModelPicker?.sync();
    if (strictEl) strictEl.value = settings.strictness;
    if (spellingEl) spellingEl.checked = settings.categories.spelling;
    if (grammarEl) grammarEl.checked = settings.categories.grammar;
    if (punctEl) punctEl.checked = settings.categories.punctuation;
    if (styleEl) styleEl.checked = settings.categories.style;
    updateCheckingModeUi();
  } catch (e) { console.error('refreshSettingsValues failed:', e); }
}

async function persistSettingsForm(): Promise<boolean> {
  try {
    const kind = 'ollama';
    const mode = (document.getElementById('settings-checking-mode') as HTMLSelectElement|null)?.value === 'offline' ? 'offline' : 'ai-assisted';
    const endpoint=validateProviderEndpoint(kind,settingsProvider?.kind===kind?settingsProvider.baseUrl:DEFAULT_BASE_URLS[kind]);
    const settings = await loadSettings();
    const { modelEl, strictEl, spellingEl, grammarEl, punctEl, styleEl } = settingsEls();
    const updated: Settings = {
      ...settings,
      checkingMode: mode,
      provider: mode==='offline' ? settings.provider : {
        kind,
        baseUrl: endpoint.baseUrl,
        model: modelEl?.value.trim() || DEFAULT_MODELS[kind],
      },
      strictness: (strictEl?.value || 'standard') as Settings['strictness'],
      categories: {
        spelling:    !!spellingEl?.checked,
        grammar:     !!grammarEl?.checked,
        punctuation: !!punctEl?.checked,
        style:       !!styleEl?.checked,
      },
    };
    await saveSettings(updated);
    settingsProvider=updated.provider;
    return true;
  } catch (e) {
    console.error(e);
    showSettingsStatus('error', 'Could not save settings.');
    return false;
  }
}

function bindSettingsEvents(): void {
  document.getElementById('local-setup')?.addEventListener('click', () => void chrome.runtime.openOptionsPage());
  const { modelEl } = settingsEls();
  const modelSelect = document.getElementById('settings-model-list') as HTMLSelectElement | null;
  if (modelEl && modelSelect) settingsModelPicker = bindModelPicker(modelEl, modelSelect);
  document.getElementById('settings-checking-mode')?.addEventListener('change', () => { settingsModelPicker?.reset(); settingsModelGeneration++; updateCheckingModeUi(); });

  document.getElementById('settings-save-btn')?.addEventListener('click', () => {
    void (async () => {
      if (await persistSettingsForm()) showSettingsStatus('ok', 'Saved.');
    })();
  });

  document.getElementById('settings-fetch-models')?.addEventListener('click', () => {
    if((document.getElementById('settings-checking-mode') as HTMLSelectElement|null)?.value==='offline')return;
    void (async () => {
      const generation = settingsModelGeneration;
      settingsModelPicker?.reset();
      const fetchBtn = document.getElementById('settings-fetch-models') as HTMLButtonElement | null;
      if (fetchBtn) fetchBtn.disabled = true;
      showSettingsStatus('busy', 'Looking for local models…');
      const setupUrl = settingsProvider?.baseUrl || DEFAULT_BASE_URLS.ollama;
      const result = await sendTyped({ t: 'listModels', setupUrl }).catch(() => ({
        ok: false as const,
        code: 'network' as const,
        hint: 'Could not reach the background service.',
      }));
      if (fetchBtn) fetchBtn.disabled = false;
      if (generation !== settingsModelGeneration) return;
      if (!result.ok) {
        showSettingsStatus('error', result.hint);
        return;
      }
      settingsModelPicker?.showModels(result.models);
      showSettingsStatus(
        'ok',
        result.models.length > 0
          ? `${result.models.length} model${result.models.length === 1 ? '' : 's'} available. Choose one from the Model dropdown, then save.`
          : 'The server responded but listed no models.',
      );
    })();
  });

  document.getElementById('settings-test-btn')?.addEventListener('click', () => {
    if((document.getElementById('settings-checking-mode') as HTMLSelectElement|null)?.value==='offline')return;
    void (async () => {
      const testBtn = document.getElementById('settings-test-btn') as HTMLButtonElement | null;
      if (testBtn) testBtn.disabled = true;
      showSettingsStatus('busy', 'Saving and testing…');
      if (!(await persistSettingsForm())) {
        if (testBtn) testBtn.disabled = false;
        return;
      }
      const result = await sendTyped({ t: 'testConnection' }).catch(() => ({
        ok: false as const,
        code: 'network' as const,
        hint: 'Could not reach the background service.',
      }));
      if (testBtn) testBtn.disabled = false;
      if (result.ok) showSettingsStatus('ok', 'Connected and ready.');
      else showSettingsStatus('error', result.hint);
    })();
  });
}

// ── Storage & folder sync ────────────────────────────────────────
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function showSyncStatus(tone: 'ok' | 'error' | 'busy', message: string) {
  const el = document.getElementById('sync-status');
  if (!el) return;
  el.textContent = message;
  el.setAttribute('data-tone', tone);
}

async function refreshStorageUi(promptForPermission = false): Promise<void> {
  const usageEl = document.getElementById('storage-usage');
  if (usageEl) {
    const { bytes } = await getStorageUsage();
    const count = (await getDocumentsMetadata().catch(() => [])).filter((m) => !m.inTrash).length;
    usageEl.textContent = `${count} document${count === 1 ? '' : 's'} · ${formatBytes(bytes)} used in this browser`;
  }

  const stateEl = document.getElementById('sync-folder-state');
  const chooseBtn = document.getElementById('btn-choose-folder') as HTMLButtonElement | null;
  const syncBtn = document.getElementById('btn-sync-now') as HTMLButtonElement | null;
  const forgetBtn = document.getElementById('btn-forget-folder') as HTMLButtonElement | null;

  if (!isFolderSyncSupported()) {
    if (stateEl) stateEl.textContent = 'This browser cannot write to folders. Use Export instead.';
    if (chooseBtn) chooseBtn.hidden = true;
    return;
  }

  const handle = await getSyncFolder(promptForPermission);
  if (handle) {
    if (stateEl) stateEl.textContent = `Saving copies to “${handle.name}”.`;
    if (chooseBtn) chooseBtn.textContent = 'Change folder';
    if (syncBtn) syncBtn.hidden = false;
    if (forgetBtn) forgetBtn.hidden = false;
  } else {
    if (stateEl) {
      stateEl.textContent = 'No folder chosen. Documents stay in this browser profile only.';
    }
    if (chooseBtn) chooseBtn.textContent = 'Choose folder';
    if (syncBtn) syncBtn.hidden = true;
    if (forgetBtn) forgetBtn.hidden = true;
  }
}

async function runFolderSync(): Promise<void> {
  // Called from a click, so re-prompting for permission is allowed here.
  const handle = await getSyncFolder(true);
  if (!handle) {
    showSyncStatus('error', 'Inkwell no longer has permission for that folder. Choose it again.');
    await refreshStorageUi();
    return;
  }
  showSyncStatus('busy', 'Saving copies…');
  const metadata = (await getDocumentsMetadata()).filter((m) => !m.inTrash);
  const docs: SyncableDoc[] = [];
  for (const meta of metadata) {
    const doc = await getDocument(meta.id);
    if (doc) docs.push({ id: doc.id, title: doc.title, content: doc.content });
  }
  const result = await syncDocumentsToFolder(handle, docs, (done, total) =>
    showSyncStatus('busy', `Saving copies… ${done} of ${total}`),
  );
  showSyncStatus(
    result.failed > 0 ? 'error' : 'ok',
    result.failed > 0
      ? `Saved ${result.written}, but ${result.failed} could not be written.`
      : `Saved ${result.written} document${result.written === 1 ? '' : 's'} to “${handle.name}”.`,
  );
}

function bindStorageEvents(): void {
  document.getElementById('btn-choose-folder')?.addEventListener('click', () => {
    void (async () => {
      const handle = await chooseSyncFolder();
      await refreshStorageUi();
      if (handle) {
        showSyncStatus('ok', `Folder set to “${handle.name}”. Press Save copies now to write them.`);
      }
    })();
  });
  document.getElementById('btn-sync-now')?.addEventListener('click', () => void runFolderSync());
  document.getElementById('btn-forget-folder')?.addEventListener('click', () => {
    void (async () => {
      await forgetSyncFolder();
      await refreshStorageUi();
      showSyncStatus('ok', 'Inkwell will no longer write copies to that folder.');
    })();
  });
}

async function initSettings() {
  await refreshSettingsValues();
  await refreshStorageUi().catch(() => {});
}

// ── Blotty mascots ───────────────────────────────────────────────
function initBlotty() {
  const sidebarBlotty = document.getElementById('blotty-sidebar');
  if (sidebarBlotty) sidebarBlotty.innerHTML = blottySvg('happy', 32);
  const emptyBlotty = document.getElementById('blotty-empty');
  if (emptyBlotty) emptyBlotty.innerHTML = blottySvg('asleep', 64);
  const happyBlotty = document.getElementById('blotty-happy');
  if (happyBlotty) happyBlotty.innerHTML = blottySvg('happy', 52);
}

// ── Suggestion tabs ──────────────────────────────────────────────
function selectFilter(filter: string): void {
  activeFilter = filter;
  document.querySelectorAll<HTMLButtonElement>('.sugg-tab').forEach(tab => {
    const selected = tab.dataset.filter === filter;
    tab.tabIndex = selected ? 0 : -1;
    tab.classList.toggle('active', selected);
    tab.setAttribute('aria-selected', String(selected));
  });
}

function finishReviewAction(remaining: Suggestion[]): void {
  // The chosen action is about to disappear. Give keyboard users a stable
  // place to continue even when a fresh check replaces the cards again.
  const filter = remaining.some(s => s.type === activeFilter) ? activeFilter : 'all';
  selectFilter(filter);
  const active = document.activeElement;
  if (active !== document.body && !active?.closest('#suggestions-list')) return;
  const tab = document.querySelector<HTMLButtonElement>('[data-review="suggestions"]');
  if (tab?.getClientRects().length) tab.focus({preventScroll: true});
}

function initSuggestionTabs() {
  document.querySelectorAll<HTMLButtonElement>('.sugg-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      selectFilter(tab.dataset.filter || 'all');
      renderSuggestions();
    });
  });
}

// ── Import ───────────────────────────────────────────────────────
let importing = false;

function showImportStatus(tone: 'busy' | 'ok' | 'error', message: string) {
  const el = document.getElementById('import-status');
  if (!el) return;
  el.textContent = message;
  el.setAttribute('data-tone', tone);
  el.hidden = false;
}

function clearImportStatus(afterMs = 0) {
  const el = document.getElementById('import-status');
  if (!el) return;
  if (afterMs > 0) {
    setTrackedTimeout(() => { el.hidden = true; }, afterMs);
  } else {
    el.hidden = true;
  }
}

async function importFiles(files: FileList | File[]) {
  const list = Array.from(files);
  if (list.length === 0 || importing) return;
  importing = true;
  try {
    let lastId: string | null = null;
    let failed = false;
    for (const file of list) {
      try {
        const result = await importFile(file, (message) => showImportStatus('busy', message));
        const doc = await createDocument(result.title, result.text);
        if(result.editorJson)await updateDocument(doc.id,{content:result.text,editorJson:result.editorJson,expectedRevision:doc.revision ?? 0});
        lastId = doc.id;
        const notice = result.notices.length ? ` ${result.notices.join(' ')}` : '';
        showImportStatus('ok', `Imported “${result.title}”.${notice}`);
      } catch (err) {
        failed = true;
        const message = err instanceof ImportError || err instanceof ReaderUnavailableError ? err.message : 'Inkwell couldn’t read that file.';
        showImportStatus('error', `${file.name}: ${message}`);
        console.error('Import failed:', err);
        if (err instanceof ReaderUnavailableError) {
          const reload = document.createElement('button');
          reload.type = 'button'; reload.className = 'btn-ghost'; reload.textContent = 'Save and reload';
          reload.addEventListener('click', async () => { if (await flushCurrentDocument()) location.reload(); });
          document.getElementById('import-status')?.append(reload);
          break;
        }
      }
    }
    await renderDocLists();
    // Open the last successful import so the check starts straight away.
    if (lastId) {
      await selectDocument(lastId);
      if (!failed) clearImportStatus(6000);
    }
  } finally {
    importing = false;
  }
}

function initImport() {
  const input = document.getElementById('import-file-input') as HTMLInputElement | null;
  const openPicker = () => input?.click();
  document.getElementById('btn-import-doc')?.addEventListener('click', openPicker);
  document.getElementById('btn-import-doc-empty')?.addEventListener('click', openPicker);
  input?.addEventListener('change', () => {
    if (input.files?.length) void importFiles(input.files);
    input.value = ''; // allow re-importing the same file
  });

  // Drag and drop anywhere on the docs hub.
  const hub = document.querySelector<HTMLElement>('.hub-view');
  if (!hub) return;
  const setDragging = (on: boolean) => hub.classList.toggle('drag-over', on);
  let depth = 0;

  hub.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    depth++;
    setDragging(true);
  });
  hub.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  });
  hub.addEventListener('dragleave', () => {
    depth = Math.max(0, depth - 1);
    if (depth === 0) setDragging(false);
  });
  hub.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    depth = 0;
    setDragging(false);
    void importFiles(e.dataTransfer.files);
  });
}

// ── New document helper ──────────────────────────────────────────
async function newDocument() {
  if(!await flushCurrentDocument())return;
  try {
    const doc = await createDocument('Untitled Document', '');
    await selectDocument(doc.id);
  } catch (e) { console.error(e); }
}

// ── Main init ────────────────────────────────────────────────────
function initConsentedDashboard() {
  // Reset state
  activeDocumentId = null;
  activeSuggestions = [];
  activeFilter = 'all';
  dismissed.clear();
  clearTimeout(resumeTimer);
  ignoredDocumentWords.clear();
  latestRunId = null;
  activeRequestIds.clear();
  isChecking = false;
  checkPending = false;
  checkedHash = null;
  droppedCount = 0;
  droppedReasons = [];
  incompleteHint = null;
  lastCheck = null;
  workspaceContinuation = null;
  checkerError = null;
  cooldownUntil = 0;
  if (cooldownRetryTimer) { clearTimeout(cooldownRetryTimer); cooldownRetryTimer = null; }
  try { portClient?.destroy(); } catch { /* */ }
  portClient = null;
  if (autoSaveTimeout) { clearTimeout(autoSaveTimeout); autoSaveTimeout = null; }
  if (checkTimeout) { clearTimeout(checkTimeout); checkTimeout = null; }

  if(globalThis.location?.protocol==='chrome-extension:')useDocumentWriter();
  documentSidebar?.destroy();
  documentSidebar = null;
  initRichEditor();
  if (richEditor && document.getElementById('document-sidebar')) {
    documentSidebar = new DocumentSidebar(richEditor, { select: selectDocument, create: newDocument, home: closeEditor });
  }
  initBlotty();
  void initSettings();
  bindSettingsEvents();
  bindStorageEvents();
  initSuggestionTabs();
  initImport();

  // Start in docs view, editor hidden
  showDocList();
  hideEditor();

  // Every sidebar destination waits for the current document to save.
  document.getElementById('nav-active-docs')?.addEventListener('click', () => {
    void closeEditor();
  });
  document.getElementById('nav-trash')?.addEventListener('click', async () => {
    if(!await flushCurrentDocument())return;
    cancelActiveChecks();invalidateAssistance();
    activeDocumentId = null;
    hideEditor();
    showTrashList();
    void renderDocLists();
  });
  document.getElementById('nav-settings')?.addEventListener('click', async () => {
    if(!await flushCurrentDocument())return;
    cancelActiveChecks();invalidateAssistance();
    activeDocumentId = null;
    hideEditor();
    showSettings();
  });

  // Back to docs from the editor workspace
  document.getElementById('btn-back-to-docs')?.addEventListener('click', () => void closeEditor());

  // Export menu
  const exportBtn = document.getElementById('btn-export');
  const exportMenu = document.getElementById('export-menu');
  const closeExportMenu = () => {
    if (exportMenu) exportMenu.hidden = true;
    exportBtn?.setAttribute('aria-expanded', 'false');
  };
  exportBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!exportMenu) return;
    exportMenu.hidden = !exportMenu.hidden;
    exportBtn.setAttribute('aria-expanded', String(!exportMenu.hidden));
  });
  document.addEventListener('click', closeExportMenu);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeExportMenu();
  });
  exportMenu?.addEventListener('click', (e) => {
    const option = (e.target as HTMLElement).closest<HTMLElement>('.export-option');
    if (!option) return;
    e.stopPropagation();
    closeExportMenu();
    const format = option.dataset.format as ExportFormat;
    const title = (document.getElementById('editor-title') as HTMLInputElement)?.value.trim() || 'Untitled document';
    const text = richEditor?.text ?? (document.getElementById('editor-textarea') as HTMLTextAreaElement)?.value ?? '';
    const ok = exportDocument(format, title, text, richEditor?.json, richEditor?.markdown);
    if (!ok) {
      showImportStatus('error', 'Your browser blocked the print window. Allow pop-ups for Inkwell and try again.');
    }
  });

  document.getElementById('btn-fix-all')?.addEventListener('click', () => fixAllSuggestions());
  document.getElementById('btn-undo')?.addEventListener('click', () => undoLastFix());

  // Force a check without waiting for the typing pause
  document.getElementById('btn-check-now')?.addEventListener('click', () => {
    if (checkTimeout) { clearTimeout(checkTimeout); checkTimeout = null; }
    forceCheckerFromCurrentProgress();
  });
  document.getElementById('btn-open-settings')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
  });

  // New doc buttons
  ['btn-new-doc', 'btn-new-doc-hub', 'btn-new-doc-empty'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', () => void newDocument());
  });

  // Empty trash
  document.getElementById('btn-empty-trash')?.addEventListener('click', () => void emptyTrash());

  // Search
  document.getElementById('search-docs')?.addEventListener('input', () => void renderDocLists());

  // Editor: title
  document.getElementById('editor-title')?.addEventListener('input', () => { updateDocumentTabTitle(); triggerAutoSave(); });

  // Editor: textarea
  const textareaEl = document.getElementById('editor-textarea');
  textareaEl?.addEventListener('input', handleTextareaInput);
  // Keep underlines glued to the text while scrolling/resizing
  textareaEl?.addEventListener('scroll', scheduleUnderlineRepaint);
  window.addEventListener('resize', scheduleUnderlineRepaint);

  // Formatting buttons
  document.getElementById('btn-bold')?.addEventListener('click', () => formatText('**'));
  document.getElementById('btn-italic')?.addEventListener('click', () => formatText('*'));
  document.getElementById('btn-underline')?.addEventListener('click', () => formatText('_'));

  // Delete doc
  document.getElementById('btn-delete-doc')?.addEventListener('click', async () => {
    if (activeDocumentId) await trashDoc(activeDocumentId);
  });

  // Initial render — land on the docs hub; the user picks what to open.
  void renderDocLists();

  // Listen for storage changes from the extension
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes['settings']) void refreshSettingsValues();
      const docChanged = Object.keys(changes).some(
        (k) => k.startsWith('doc_content_') || k === 'inkwell_documents_metadata'
      );
      if (docChanged) void renderDocLists();
    });
  } catch { /* running outside extension context */ }
}

function showConsentGate(message?: string): void {
  const gate = document.getElementById('setup-required');
  const shell = document.getElementById('dashboard-shell');
  const status = document.getElementById('setup-required-status');
  if (gate) gate.hidden = false;
  if (shell) shell.hidden = true;
  if (message && status) status.textContent = message;
  document.getElementById('setup-required-title')?.focus();

  if (consentGateBound) return;
  consentGateBound = true;
  document.getElementById('btn-open-privacy-setup')?.addEventListener('click', () => {
    void chrome.runtime.openOptionsPage();
  });
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.settings || dashboardStarted) return;
      void initDashboard();
    });
  } catch {
    // The setup button still provides a route when storage events are unavailable.
  }
}

/**
 * Reads only the consent-bearing settings record before startup. Document
 * metadata and content stay untouched until the current disclosure is accepted.
 */
export async function initDashboard(): Promise<void> {
  if (dashboardStarted) return;
  let settings: Settings;
  try {
    settings = await loadSettings();
  } catch {
    showConsentGate('Inkwell could not confirm your privacy choice. Open settings and try again.');
    return;
  }
  if (settings.dataConsentVersion < CURRENT_DATA_CONSENT_VERSION) {
    showConsentGate();
    return;
  }

  dashboardStarted = true;
  const gate = document.getElementById('setup-required');
  const shell = document.getElementById('dashboard-shell');
  if (gate) gate.hidden = true;
  if (shell) shell.hidden = false;
  initConsentedDashboard();
  if(richEditor){const recovered=await recoverDrafts(true);if(recovered)await selectDocument(recovered);}
  if(richEditor && Object.keys(localStorage).some(key=>key.startsWith('inkwell_draft_'))) {
    const recovered=document.createElement('button');recovered.className='btn-ghost recovery-notice';recovered.textContent='Recover unsaved drafts';recovered.addEventListener('click',()=>{void recoverDrafts().then(()=>recovered.remove());});document.querySelector('.hub-header')?.append(recovered);
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', () => { void initDashboard(); });
}

let assistancePort: chrome.runtime.Port | null = null;
let assistanceId: string | null = null;
function updateReviewActivity(): void {
  const busy = document.getElementById('review-loading');
  if (busy) busy.hidden = !assistancePort && (checkingDisabled || (!isChecking && !checkPending) || !!checkerError);
  const label = document.getElementById('review-loading-label');
  if (label) label.textContent = assistancePort ? 'Ollama is working on the selected action' : 'Checking your writing';
}
function cancelAssistance(): void {
  try{if(assistanceId)assistancePort?.postMessage({t:'cancel',requestIds:[assistanceId]});}catch{/* The provider may already have closed its port. */}
  assistancePort?.disconnect(); assistancePort=null; assistanceId=null;
  updateReviewActivity();
  const cancel=document.getElementById('btn-cancel-assistance');if(cancel)cancel.hidden=true;
}
function invalidateAssistance(): void {
  cancelAssistance();
  for(const id of ['assistance-result','tone-result']) { const el=document.getElementById(id);if(el)el.replaceChildren(); }
}
async function requestAssistance(action: AssistanceAction): Promise<void> {
  if(!richEditor || !activeDocumentId)return;
  invalidateAssistance();
  const output=document.getElementById(action==='tone'?'tone-result':'assistance-result')!;
  const selection=richEditor.selection();
  const source=action==='tone' && !selection.text ? richEditor.text : selection.text;
  if(!source.trim()){output.textContent='Select the passage you want to improve first.';return;}
  if(source.length>6_000){output.textContent='Select a shorter passage, up to 6,000 characters.';return;}
  if(action==='alternatives' && /\s/.test(source.trim())){output.textContent='Select one word to see alternatives.';return;}
  const originalDocument=richEditor.text; const documentId=activeDocumentId;
  const requestId=crypto.randomUUID(); assistanceId=requestId;
  const settings=await loadSettings();
  if(assistanceId!==requestId || activeDocumentId!==documentId || richEditor.text!==originalDocument)return;
  if(settings.checkingMode!=='ai-assisted'){output.textContent='Connect local Ollama in Settings to use this tool. Offline proofreading remains available.';return;}
  output.textContent='Asking Ollama…';
  const cancel=document.getElementById('btn-cancel-assistance');if(cancel)cancel.hidden=false;
  const port=chrome.runtime.connect({name:CHECK_PORT}); assistancePort=port;
  updateReviewActivity();
  const stale=()=>assistanceId!==requestId || activeDocumentId!==documentId || richEditor?.text!==originalDocument;
  let completed=false;
  port.onDisconnect.addListener(()=>{ if(!completed && assistanceId===requestId){assistanceId=null;assistancePort=null;updateReviewActivity();if(cancel)cancel.hidden=true;output.textContent='The connection closed. Your text is unchanged. Try again.';} });
  port.onMessage.addListener((response:PortResponse)=>{
    if(response.requestId!==requestId || stale())return;
    if(response.t!=='error' && response.t!=='assistance')return;
    completed=true;port.disconnect();assistancePort=null;
    updateReviewActivity();
    if(cancel)cancel.hidden=true;
    output.replaceChildren();
    if(response.t==='error'){output.textContent=response.hint;return;}
    if(response.t!=='assistance')return;
    if(response.tone){output.textContent=`Estimated tone: ${response.tone.label}. ${response.tone.explanation}`;return;}
    const original=document.createElement('p');original.textContent=`Original: ${source}`;output.append(original);
    for(const replacement of response.alternatives ?? (response.text?[response.text]:[])){
      const proposal=document.createElement('p');proposal.className='rewrite-proposal';proposal.textContent=replacement;
      const apply=document.createElement('button');apply.className='btn-primary';apply.textContent='Apply';
      apply.addEventListener('click',()=>{if(stale()){output.textContent='The draft changed. Ask for a new suggestion.';return;}richEditor?.apply([{start:selection.start,end:selection.end,original:source,replacement}]);invalidateAssistance();});
      const copy=document.createElement('button');copy.className='btn-ghost';copy.textContent='Copy';copy.addEventListener('click',()=>{void navigator.clipboard.writeText(replacement).then(()=>copy.textContent='Copied',()=>copy.textContent='Couldn’t copy');});
      output.append(proposal,apply,copy);
    }
    const dismiss=document.createElement('button');dismiss.textContent='Cancel';dismiss.className='btn-ghost';dismiss.addEventListener('click',invalidateAssistance);output.append(dismiss);
  });
  port.postMessage({t:'assist',requestId,action,source,context:action==='tone'?'':`Before selection: ${originalDocument.slice(Math.max(0,selection.start-500),selection.start)}\nAfter selection: ${originalDocument.slice(selection.end,selection.end+500)}`,goals:documentGoals});
}

function refreshGoalControls(): void {
  for(const key of ['audience','purpose','formality'] as const){const el=document.getElementById('goal-'+key) as HTMLSelectElement|null;if(el)el.value=documentGoals[key];}
}

function showBatchReview(): void {
  const panel=document.getElementById('batch-review');if(!panel || !richEditor)return;
  panel.replaceChildren();panel.hidden=false;
  const heading=document.createElement('h3');heading.textContent='Review corrections';panel.append(heading);
  const snapshot=richEditor.text;const choices:Array<{input:HTMLInputElement;issue:Suggestion}>=[];
  let lastEnd=-1;
  for(const issue of activeSuggestions.filter(i=>i.type!=='style').sort((a,b)=>a.start-b.start)){
    if(issue.start<lastEnd || snapshot.slice(issue.start,issue.end)!==issue.original)continue;
    lastEnd=issue.end;
    const label=document.createElement('label');const input=document.createElement('input');input.type='checkbox';input.checked=true;
    label.append(input,document.createTextNode(`${issue.original} → ${issue.replacement}`));panel.append(label);choices.push({input,issue});
  }
  const apply=document.createElement('button');apply.className='btn-primary';apply.textContent='Apply selected';
  apply.addEventListener('click',()=>{if(richEditor?.text!==snapshot){panel.textContent='Your draft changed. Review the new suggestions first.';return;}richEditor.apply(choices.filter(c=>c.input.checked).map(c=>c.issue));panel.hidden=true;});
  const cancel=document.createElement('button');cancel.className='btn-ghost';cancel.textContent='Cancel';cancel.addEventListener('click',()=>panel.hidden=true);panel.append(apply,cancel);
}

async function recoverDrafts(ownSession=false): Promise<string|null> {
  const keys=Object.keys(localStorage).filter(key=>key.startsWith('inkwell_draft_') && (!ownSession || (journalRecoverySession && key.endsWith('_'+journalRecoverySession))));
  let recoveredId:string|null=null;
  for(const key of keys){
    try {
      const id=key.slice('inkwell_draft_'.length).split('_')[0]!;const updates=JSON.parse(localStorage.getItem(key)!);
      const existing=await getDocument(id);
      if(existing && existing.content===updates.content && existing.title===updates.title && JSON.stringify(existing.editorJson)===JSON.stringify(updates.editorJson) && JSON.stringify(existing.goals)===JSON.stringify(updates.goals)){localStorage.removeItem(key);continue;}
      if(existing && typeof updates.expectedRevision==='number'){
        try {await updateDocument(id,updates);recoveredId=id;}catch(error){if(error instanceof DocumentConflictError)recoveredId=error.recoveryId;else throw error;}
      }else{
        const copy=await createDocument(`${updates.title ?? 'Draft'} (recovered)`,String(updates.content ?? ''));
        if(updates.editorJson)await updateDocument(copy.id,{editorJson:updates.editorJson,content:updates.content,goals:updates.goals,expectedRevision:copy.revision ?? 0});
        recoveredId=copy.id;
      }
      localStorage.removeItem(key);
    }catch{setSaveStatus('An unsaved draft is still available. Try recovery again from Settings.',true);}
  }
  await renderDocLists();return recoveredId;
}

function initRichEditor(): void {
  const host=document.getElementById('rich-editor');
  if(!host)return; // Lightweight controller fixtures omit the real editor.
  const navigation=performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming|undefined;
  journalRecoverySession=navigation?.type==='reload' ? sessionStorage.getItem('inkwell_journal_session') ?? '' : '';
  // A fresh identity on each page instance prevents Duplicate tab/opener storage cloning from sharing journals.
  journalSession=crypto.randomUUID();
  sessionStorage.setItem('inkwell_journal_session',journalSession);
  richEditor=new WritingEditor(host,()=>{
    const textarea=document.getElementById('editor-textarea') as HTMLTextAreaElement;
    textarea.value=richEditor!.text;activeSuggestions=[];selectedSuggestionId=null;invalidateAssistance();handleTextareaInput();
  },id=>selectSuggestion(id));
  const refreshFormatting=()=>{
    const editor=richEditor!.editor;
    for(const [id,mark] of [['btn-bold','bold'],['btn-italic','italic'],['btn-underline','underline'],['btn-bullet-list','bulletList'],['btn-number-list','orderedList'],['btn-quote','blockquote']])document.getElementById(id!)?.setAttribute('aria-pressed',String(editor.isActive(mark!)));
    const block=document.getElementById('block-style') as HTMLSelectElement;block.value=editor.isActive('heading')?String(editor.getAttributes('heading').level):'paragraph';
    (document.getElementById('btn-redo') as HTMLButtonElement).disabled=!editor.can().redo();updateEditActions();
  };
  richEditor.editor.on('transaction',refreshFormatting);refreshFormatting();
  initSelectionRewrite(richEditor, () => {
    const panel = document.getElementById('rewrite-panel') as HTMLDetailsElement;
    panel.open = true;
    document.querySelector<HTMLButtonElement>('[data-review=suggestions]')?.click();
    if (matchMedia('(max-width:1100px)').matches) {
      document.getElementById('editor-container')?.classList.add('review-open');
      document.getElementById('btn-review-toggle')?.setAttribute('aria-expanded', 'true');
    }
    void requestAssistance((document.getElementById('rewrite-action') as HTMLSelectElement).value as AssistanceAction);
    panel.scrollIntoView({ block: 'nearest' });
  });
  document.addEventListener('keydown',event=>{if(activeDocumentId && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='f'){event.preventDefault();document.getElementById('btn-find')?.click();}});
  host.addEventListener('inkwell-editor-limit',()=>setSaveStatus('This document has reached 400,000 characters. Start another document to keep writing.'));
  const on=(id:string,fn:()=>void)=>document.getElementById(id)?.addEventListener('click',fn);
  on('btn-redo',()=>richEditor?.redo());on('btn-bullet-list',()=>{richEditor?.editor.chain().focus().toggleBulletList().run();});
  on('btn-number-list',()=>{richEditor?.editor.chain().focus().toggleOrderedList().run();});on('btn-quote',()=>{richEditor?.editor.chain().focus().toggleBlockquote().run();});
  document.getElementById('block-style')?.addEventListener('change',e=>{const value=(e.target as HTMLSelectElement).value;const chain=richEditor!.editor.chain().focus();if(value==='paragraph')chain.setParagraph().run();else chain.setHeading({level:Number(value) as 1|2|3}).run();});
  document.getElementById('editor-size')?.addEventListener('change',e=>host.style.fontSize=(e.target as HTMLSelectElement).value+'px');
  initLinkDialog(richEditor.editor,()=>activeDocumentId);
  const findBar=document.getElementById('find-bar')!;
  on('btn-find',()=>{findBar.hidden=false;document.getElementById('find-query')?.focus();});on('btn-close-find',()=>findBar.hidden=true);
  on('btn-find-next',()=>{const query=(document.getElementById('find-query') as HTMLInputElement).value;document.getElementById('find-status')!.textContent=richEditor?.find(query,richEditor.selection().end)?'Match selected':'No match found';});
  on('btn-replace',()=>{const selection=richEditor!.selection();const query=(document.getElementById('find-query') as HTMLInputElement).value;if(query && selection.text.toLowerCase()===query.toLowerCase())richEditor?.apply([{...selection,original:selection.text,replacement:(document.getElementById('find-replacement') as HTMLInputElement).value}]);});
  on('btn-convert-markdown',()=>{if(confirm('Convert Markdown punctuation into formatting? You can undo this change.'))richEditor?.convertMarkdown();});
  on('btn-retry-save',()=>{void saveCurrentDocument();});
  on('btn-close-review',()=>{document.getElementById('editor-container')?.classList.remove('review-open');document.getElementById('btn-review-toggle')?.setAttribute('aria-expanded','false');document.getElementById('btn-review-toggle')?.focus();});
  document.addEventListener('keydown',event=>{if(event.key==='Escape' && document.getElementById('editor-container')?.classList.contains('review-open'))document.getElementById('btn-close-review')?.click();});
  on('btn-review-toggle',()=>{const layout=document.getElementById('editor-container')!;const visible=layout.classList.toggle('review-open');document.getElementById('btn-review-toggle')?.setAttribute('aria-expanded',String(visible));if(visible && matchMedia('(max-width:1100px)').matches)document.getElementById('btn-close-review')?.focus();});
  document.querySelectorAll<HTMLElement>('[role=tablist]').forEach(list=>list.addEventListener('keydown',event=>{
    const tabs = Array.from(list.querySelectorAll<HTMLButtonElement>('[role=tab]'))
      .filter(tab => !tab.disabled && !tab.hidden && tab.getClientRects().length > 0);
    const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
    if (index < 0) return;
    const next=event.key==='ArrowRight'?(index+1)%tabs.length:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:-1;
    if(next>=0){event.preventDefault();tabs[next]!.focus();tabs[next]!.click();}
  }));
  document.querySelectorAll<HTMLButtonElement>('[data-review]').forEach(button=>button.addEventListener('click',()=>{
    document.getElementById('suggestions-panel')!.dataset.reviewTab=button.dataset.review;
    document.querySelectorAll<HTMLButtonElement>('[data-review]').forEach(tab => {
      tab.tabIndex = tab === button ? 0 : -1;
      tab.setAttribute('aria-selected', String(tab === button));
    });
    document.getElementById('goals-panel')!.hidden=button.dataset.review!=='goals';document.getElementById('tone-panel')!.hidden=button.dataset.review!=='tone';
  }));
  for(const key of ['audience','purpose','formality'] as const)document.getElementById('goal-'+key)?.addEventListener('change',e=>{documentGoals={...documentGoals,[key]:(e.target as HTMLSelectElement).value};invalidateAssistance();triggerAutoSave();triggerChecker();});
  on('btn-rewrite',()=>{void requestAssistance((document.getElementById('rewrite-action') as HTMLSelectElement).value as AssistanceAction);});on('btn-tone',()=>{void requestAssistance('tone');});on('btn-cancel-assistance',invalidateAssistance);
  on('btn-backup', () => {
    const status = document.getElementById('backup-status')!;
    status.textContent = '';
    void downloadBackup().catch(error => {
      status.textContent = error instanceof BackupSizeError
        ? error.message
        : 'Could not create the backup. Try again.';
    });
  });
  on('btn-restore-backup',()=>document.getElementById('backup-file')?.click());
  document.getElementById('backup-file')?.addEventListener('change',async e=>{const input=e.target as HTMLInputElement;const file=input.files?.[0];if(!file)return;const status=document.getElementById('backup-status')!;try{const count=await restoreBackup(file);status.textContent=`Restored ${count} documents as new copies. Your checking mode was preserved.`;await renderDocLists();}catch(error){status.textContent=error instanceof Error?error.message:'Could not restore.';}input.value='';});
  on('btn-recover-drafts',()=>{void recoverDrafts();});
  window.addEventListener('beforeunload',event=>{if(pendingSaves || saveFailed){event.preventDefault();event.returnValue='';}});
  async function showMode() {
    const settings = await loadSettings();
    const offline = settings.checkingMode === 'offline';
    document.getElementById('workspace-mode')!.textContent = offline ? 'Offline spelling and grammar' : 'Local AI · ' + settings.provider.model;
    document.getElementById('btn-selection-rewrite')!.hidden = offline;
    document.getElementById('rewrite-panel')!.hidden = offline;
    const tone = document.querySelector<HTMLButtonElement>('[data-review=tone]')!;
    if (offline && tone.getAttribute('aria-selected') === 'true') {
      document.querySelector<HTMLButtonElement>('[data-review=suggestions]')?.click();
    }
    tone.hidden = offline;
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) {
      invalidateAssistance();
      void showMode();
      if (activeDocumentId) triggerChecker();
    }
  });
  void showMode();

}
