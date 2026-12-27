import { Dismissals } from '../checker/dismissals';
// Per-field orchestration: debounced checking, chunk diffing, underline
// rendering, and the apply/dismiss lifecycle.
import { chunkText, type Chunk } from '../checker/chunker';
import type { FrameCheckState, IssueDto, PortResponse } from '../messaging/protocol';
import type { Settings } from '../settings/schema';
import { applyFix } from './applyFix';
import { isManagedTextbox, resolveEditable } from './editablePolicy';
import { requestId as createRequestId } from './requestId';
import { getOverlayHost, mountOverlayFor } from './overlay/host';
import { measureTextControl } from './overlay/mirror';
import { SuggestionCard } from './overlay/card';
import { OverlayStatus } from './overlay/status';
import { UnderlineLayer, type SegmentSpec } from './overlay/underlines';
import type { PortClient } from './portClient';
import { buildTextIndex, offsetFromPoint, rangeFromOffsets, type TextIndex } from './textIndex';
import { intersectRect, type DocIssue, type FieldTarget, type Rect } from './types';

export interface FieldEnv {
  getSettings(): Settings;
  port: PortClient;
  reportCount(count: number): void;
  reportStatus?(state: Omit<FrameCheckState, 'sequence'>): void;
  addToDictionary?(word: string): void;
}

const DEBOUNCE_MS = 480;
const LARGE_DOC_CHARS = 20_000;
const LARGE_DOC_WINDOW = 2_500;
const SCROLLING_OVERFLOWS = new Set(['auto', 'scroll', 'hidden', 'overlay', 'clip']);

export class FieldController {
  // Key in-flight and completed results by the exact active text. A short
  // hash alone cannot distinguish collisions. Drop old text on edit or blur.
  private issuesByText = new Map<string, IssueDto[]>();
  private previews = new Map<string, IssueDto[]>();
  private dismissed = new Dismissals();
  private ignoredWords = new Set<string>();
  private chunks: Chunk[] = [];
  private pending = new Map<string, string>(); // requestId -> active chunk text
  private currentIssues: DocIssue[] = [];
  private visibleSpecs: SegmentSpec[] = [];
  private textIndexCache: TextIndex | null = null;
  private lastTextLength = 0;
  private lastReportedCount = -1;
  private userEdited = false;
  private incomplete = new Set<string>();
  private droppedCount = 0;
  private coverage: 'offline' | 'ai-assisted' | undefined;
  private incompleteHint: string | null = null;
  private hasCompletedCheck = false;

  private active = false;
  private composing = false;
  private visible = true;
  private rafId: number | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | undefined;
  private stopInsertionWatch?: () => void;
  private resizeObserver: ResizeObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;

  private underlines: UnderlineLayer;
  private card: SuggestionCard;
  private status: OverlayStatus;

  constructor(
    private target: FieldTarget,
    private env: FieldEnv,
  ) {
    const host = getOverlayHost();
    const returnToField = () => {
      if (this.active) this.target.el.focus({ preventScroll: true });
    };
    this.underlines = new UnderlineLayer(host, {
      onPress: (id, anchor) => this.showCard(id, anchor),
      returnToField,
    });
    this.card = new SuggestionCard(host, {
      field: this.target.el,
      onApply: (issue) => this.apply(issue),
      onDismiss: (issue) => this.dismiss(issue),
      onAddToDictionary: this.env.addToDictionary
        ? (word) => this.env.addToDictionary?.(word)
        : undefined,
      onIgnoreAll: (word) => this.ignoreAll(word),
    });
    this.status = new OverlayStatus(host, () => {
      const first = this.visibleSpecs[0];
      if (first?.rects[0]) this.showCard(first.issueId, first.rects[0]);
    }, returnToField);
  }

  private onInput = (event: Event): void => {
    if (!event.isTrusted) return;
    this.stopInsertionWatch?.();
    this.userEdited = true;
    this.handleTextChange();
  };

  private handleTextChange(): void {
    if (this.composing) return;
    this.refreshReview(this.getText());
    this.scheduleCheck();
  }

  private refreshReview(text: string): void {
    this.card.hide();
    this.status.clear();
    this.hasCompletedCheck = false;
    this.droppedCount = 0;
    this.incompleteHint = null;
    for (const text of this.incomplete) this.issuesByText.delete(text);
    this.incomplete.clear();
    this.rechunk(text);
    this.scheduleRender();
    this.env.reportStatus?.({ phase: 'checking', count: 0 });
  }

  private onCompositionStart = (event: Event): void => {
    if (!event.isTrusted) return;
    this.composing = true;
    clearTimeout(this.debounceTimer);
    this.underlines.clear();
    this.card.hide();
    this.status.clear();
  };

  private onCompositionEnd = (event: Event): void => {
    if (!event.isTrusted) return;
    this.composing = false;
    this.userEdited = true;
    this.handleTextChange();
  };

  private onScrollOrResize = (): void => {
    this.scheduleRender();
  };

  private onFieldClick = (event: MouseEvent): void => {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0 || event.detail !== 1 ||
        event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || this.composing) return;
    // Leave drag selection, links and native caret placement to the editor.
    if (event.target instanceof Element && event.target.closest('a,button,[contenteditable=false]')) return;
    const selected = this.target.kind === 'contenteditable'
      ? !this.target.el.ownerDocument.getSelection()?.isCollapsed
      : this.target.el.selectionStart !== this.target.el.selectionEnd;
    if (selected) return;
    for (const spec of this.visibleSpecs) {
      const rect = spec.rects.find(r =>
        event.clientX >= r.left && event.clientX <= r.left + r.width &&
        event.clientY >= r.top && event.clientY <= r.top + r.height);
      if (rect) {
        this.showCard(spec.issueId, rect);
        return;
      }
    }
  };

  // Managed editors can cancel paste/beforeinput and commit text themselves,
  // skipping input. Observe only this event turn, never the clipboard or a
  // prefilled draft. An intent without an insertion at the caret is a no-op.
  private onEditorIntent = (event: Event): void => {
    const el = this.target.el;
    if (!event.isTrusted || event.target !== el || this.composing || !isManagedTextbox(el) ||
        !el.matches(':focus') || resolveEditable(el)?.el !== el) return;
    let typed: string | null = null;
    if (event instanceof InputEvent) {
      if (event.isComposing) return;
      if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
        if (this.userEdited) this.scheduleCheck();
        return;
      }
      if (!['insertText', 'insertReplacementText', 'insertFromPaste'].includes(event.inputType)) return;
      if (event.inputType !== 'insertFromPaste') {
        typed = event.data;
        if (!typed) return;
      }
    }
    if (!this.userEdited && el.ownerDocument.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()) return;
    this.stopInsertionWatch?.();
    const observer = new MutationObserver(records => {
      const selection = el.ownerDocument.getSelection();
      const caret = selection?.focusNode;
      if (!selection?.isCollapsed || !(caret instanceof Text) || !selection.focusOffset ||
          !el.contains(caret) || !records.some(record => record.target === caret ||
            Array.from(record.addedNodes).some(node => node.contains(caret)))) return;
      if (!this.active || this.composing || !el.matches(':focus') || !isManagedTextbox(el) ||
          resolveEditable(caret.parentElement)?.el !== el) return;
      if (typed && !caret.data.endsWith(typed, selection.focusOffset)) return;
      stop();
      this.userEdited = true;
      this.handleTextChange();
    });
    const stop = () => {
      observer.disconnect();
      clearTimeout(expiry);
      this.stopInsertionWatch = undefined;
    };
    const expiry = setTimeout(stop, 0);
    this.stopInsertionWatch = stop;
    observer.observe(el, { subtree: true, childList: true, characterData: true });
  };

  private onFieldKeyDown = (event: KeyboardEvent): void => {
    if (!event.isTrusted || event.repeat || event.isComposing || this.composing) return;
    // A managed editor may handle history itself and prevent the native input event.
    // Leave its shortcut alone. A keypress never authorises the initial read.
    if (this.userEdited && (event.ctrlKey || event.metaKey) && !event.altKey &&
        (event.code === 'KeyZ' || event.code === 'KeyY') && isManagedTextbox(this.target.el)) {
      this.scheduleCheck();
      return;
    }
    // Some Windows input tools send the letter and modifiers without a
    // physical key code. Keep the existing physical shortcut on other layouts.
    const reviewKey = event.code === 'KeyG' ||
      ((!event.code || event.code === 'Unidentified') && (event.key === 'g' || event.key === 'G'));
    if (event.defaultPrevented || !reviewKey || !event.altKey || !event.shiftKey ||
        event.ctrlKey || event.metaKey) return;
    const caret = this.caretOffset();
    const atCaret = this.currentIssues.find(issue => issue.docStart <= caret && caret <= issue.docEnd);
    const spec = this.visibleSpecs.find(item => item.issueId === atCaret?.id) ?? this.visibleSpecs[0];
    const anchor = spec?.rects[0];
    if (!spec || !anchor) return;
    event.preventDefault();
    event.stopPropagation();
    this.showCard(spec.issueId, anchor, this.target.el);
  };

  activate(): void {
    if (this.active) return;
    this.active = true;
    const el: HTMLElement = this.target.el;
    mountOverlayFor(el);
    el.addEventListener('input', this.onInput, true);
    el.addEventListener('beforeinput', this.onEditorIntent, true);
    el.addEventListener('paste', this.onEditorIntent, true);
    el.addEventListener('click', this.onFieldClick);
    el.addEventListener('keydown', this.onFieldKeyDown, true);
    el.addEventListener('compositionstart', this.onCompositionStart);
    el.addEventListener('compositionend', this.onCompositionEnd);
    // Capture phase catches every scrolling ancestor, including internal scroll.
    document.addEventListener('scroll', this.onScrollOrResize, { capture: true, passive: true });
    window.addEventListener('resize', this.onScrollOrResize);
    this.visible = true;
    this.resizeObserver = new ResizeObserver((_, observer) => {
      if (observer === this.resizeObserver) this.scheduleRender();
    });
    this.resizeObserver.observe(el);
    this.intersectionObserver = new IntersectionObserver((entries, observer) => {
      // A modal can leave and re-enter the viewport in a single batch.
      // A disconnected observer may also deliver a final queued callback.
      if (observer !== this.intersectionObserver) return;
      this.visible = entries.at(-1)?.isIntersecting ?? true;
      this.scheduleRender();
    });
    this.intersectionObserver.observe(el);
    // Focus alone is not an edit. Do not read, index or mirror a prefilled
    // field until the writer has actually changed it.
    this.env.reportStatus?.({ phase: 'idle', count: 0 });
  }

  deactivate(): void {
    if (!this.active) return;
    this.active = false;
    const el: HTMLElement = this.target.el;
    this.stopInsertionWatch?.();
    el.removeEventListener('input', this.onInput, true);
    el.removeEventListener('beforeinput', this.onEditorIntent, true);
    el.removeEventListener('paste', this.onEditorIntent, true);
    el.removeEventListener('click', this.onFieldClick);
    el.removeEventListener('keydown', this.onFieldKeyDown, true);
    el.removeEventListener('compositionstart', this.onCompositionStart);
    el.removeEventListener('compositionend', this.onCompositionEnd);
    document.removeEventListener('scroll', this.onScrollOrResize, true);
    window.removeEventListener('resize', this.onScrollOrResize);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.intersectionObserver?.disconnect();
    this.intersectionObserver = null;
    clearTimeout(this.debounceTimer);
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.pending.size > 0) {
      this.env.port.cancel([...this.pending.keys()]);
      this.pending.clear();
    }
    this.underlines.clear();
    this.card.hide();
    this.status.clear();
    this.userEdited = false;
    this.issuesByText.clear();
    this.previews.clear();
    this.chunks = [];
    this.dismissed.releaseText();
    this.currentIssues = [];
    this.visibleSpecs = [];
    this.textIndexCache = null;
    this.incomplete.clear();
    this.hasCompletedCheck = false;
    this.composing = false;
    mountOverlayFor(null);
    this.report(0);
    this.env.reportStatus?.({ phase: 'idle', count: 0 });
  }

  settingsChanged(): void {
    this.stopInsertionWatch?.();
    clearTimeout(this.debounceTimer);
    if (this.pending.size > 0) {
      this.env.port.cancel([...this.pending.keys()]);
      this.pending.clear();
    }
    this.issuesByText.clear();
    this.previews.clear();
    this.incomplete.clear();
    this.dismissed.clear();
    this.ignoredWords.clear();
    this.currentIssues = [];
    this.droppedCount = 0;
    this.incompleteHint = null;
    this.hasCompletedCheck = false;
    this.card.hide();
    this.underlines.clear();
    this.status.clear();
    this.report(0);
    if (this.active && this.userEdited) {
      this.rechunk();
      this.env.reportStatus?.({ phase: 'checking', count: 0 });
      this.scheduleRender();
      this.scheduleCheck();
    } else {
      this.env.reportStatus?.({ phase: 'idle', count: 0 });
    }
  }

  private getText(): string {
    if (this.target.kind === 'contenteditable') {
      this.textIndexCache = buildTextIndex(this.target.el);
      return this.textIndexCache.text;
    }
    return this.target.el.value;
  }

  private rechunk(text = this.getText()): void {
    const settings = this.env.getSettings();
    this.dismissed.update(text);
    this.lastTextLength = text.length;
    this.chunks = chunkText(text, settings.dialect);
    const current = new Set(this.chunks.map(c => c.text));
    for (const cache of [this.issuesByText, this.previews]) {
      for (const text of cache.keys()) if (!current.has(text)) cache.delete(text);
    }
    const stale: string[] = [];
    for (const [requestId, text] of this.pending) {
      if (!current.has(text)) {
        stale.push(requestId);
        this.pending.delete(requestId);
      }
    }
    if (stale.length) this.env.port.cancel(stale);
  }

  private scheduleCheck(): void {
    clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => this.requestChecks(), DEBOUNCE_MS);
  }

  private caretOffset(): number {
    if (this.target.kind !== 'contenteditable') {
      return this.target.el.selectionStart ?? 0;
    }
    const sel = this.target.el.ownerDocument.getSelection();
    if (!sel?.anchorNode || !this.textIndexCache) return 0;
    return offsetFromPoint(this.textIndexCache, sel.anchorNode, sel.anchorOffset) ?? 0;
  }

  private requestChecks(): void {
    if (!this.active || this.composing || !this.userEdited || resolveEditable(this.target.el)?.el !== this.target.el) return;
    // Editors can replace the DOM after a trusted edit. Refresh the index for
    // caret mapping, and check the settled text instead of stale input offsets.
    if (isManagedTextbox(this.target.el)) {
      if (!this.target.el.matches(':focus')) return;
      const previous = this.textIndexCache?.text;
      const settled = this.getText();
      if (settled !== previous) this.refreshReview(settled);
    }
    let eligible = this.chunks;
    if (this.lastTextLength > LARGE_DOC_CHARS) {
      const caret = this.caretOffset();
      eligible = this.chunks.filter(
        (c) =>
          c.docOffset <= caret + LARGE_DOC_WINDOW &&
          c.docOffset + c.text.length >= caret - LARGE_DOC_WINDOW,
      );
    }
    const pendingTexts = new Set(this.pending.values());
    let sent = false;
    for (const chunk of eligible) {
      if (this.issuesByText.has(chunk.text) || pendingTexts.has(chunk.text)) continue;
      const requestId = createRequestId();
      this.pending.set(requestId, chunk.text);
      pendingTexts.add(chunk.text);
      this.env.port.check(requestId, chunk.hash, chunk.text, (resp) =>
        this.onCheckResponse(requestId, resp),
      );
      sent = true;
    }
    if (sent) {
      this.status.announce({ state: 'checking' }, this.statusAnchor());
      this.env.reportStatus?.({ phase: 'checking', count: 0 });
    } else if (this.userEdited && this.pending.size === 0) {
      this.hasCompletedCheck = true;
      this.scheduleRender();
    }
  }

  private onCheckResponse(requestId: string, resp: PortResponse): void {
    const text = this.pending.get(requestId);
    if (resp.t === 'assistance' || !text) return;
    if (resolveEditable(this.target.el)?.el !== this.target.el) {
      this.deactivate();
      return;
    }
    if (resp.t === 'result' && resp.provisional) {
      this.previews.set(text, resp.issues);
      this.scheduleRender();
      return;
    }
    this.pending.delete(requestId);
    if (resp.t === 'error') {
      // console.warn, not debug: a silent failure here is indistinguishable
      // from "your writing is fine", which is the worst thing a proofreader
      // can do. The popup surfaces the same failure via Test connection.
      console.warn(`[Inkwell] check failed (${resp.code}): ${resp.hint}`);
      if (this.pending.size > 0) {
        const remaining = [...this.pending.keys()];
        this.pending.clear();
        this.env.port.cancel(remaining);
      }
      this.hasCompletedCheck = false;
      this.status.announce({ state: 'error', message: resp.hint }, this.statusAnchor());
      this.report(0);
      this.env.reportStatus?.({ phase: 'error', count: 0, code: resp.code, hint: resp.hint });
      return;
    }
    if (resp.dropped || resp.incomplete) this.incomplete.add(text);
    this.coverage = resp.coverage;
    this.droppedCount += Math.max(0, Math.trunc(resp.dropped ?? 0));
    if (resp.incomplete) this.incompleteHint ??= resp.incomplete.hint;
    if (resp.dropped && resp.issues.length === 0) {
      console.warn(
        `[Inkwell] the model reported ${resp.dropped} issue(s) but quoted text that is not in the page, ` +
          'so none could be shown. Try a stronger model.',
      );
    }
    this.previews.delete(text);
    this.issuesByText.set(text, resp.issues);
    if (this.pending.size === 0) this.hasCompletedCheck = true;
    if (this.active && this.chunks.some((c) => c.text === text)) {
      this.scheduleRender();
    }
  }

  private scheduleRender(): void {
    if (!this.active || this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.render();
    });
  }

  private render(): void {
    if (!this.active) return;
    if (!this.userEdited || this.composing || !this.visible) {
      this.card.hide(true);
      this.underlines.clear();
      this.visibleSpecs = [];
      if (!this.visible) {
        this.status.clear();
        this.report(0);
      }
      return;
    }

    const docIssues: DocIssue[] = [];
    for (const chunk of this.chunks) {
      const issues = this.issuesByText.get(chunk.text) ?? this.previews.get(chunk.text);
      if (!issues) continue;
      for (const issue of issues) {
        if (
          issue.type === 'spelling' &&
          this.ignoredWords.has(issue.original.toLocaleLowerCase('en'))
        ) {
          continue;
        }
        const docStart = chunk.docOffset + issue.start;
        // The issue id is a hash of the wording, so the same typo in two
        // paragraphs yields the same id. Qualifying it with the document
        // offset keeps each occurrence separately clickable and dismissable —
        // without this, clicking the second underline edits the first one.
        const id = `${issue.id}@${docStart}`;
        if (this.dismissed.has({ ...issue, start: docStart })) continue;
        docIssues.push({
          ...issue,
          id,
          docStart,
          docEnd: chunk.docOffset + issue.end,
          chunkHash: chunk.hash,
        });
      }
    }
    this.currentIssues = docIssues;

    const specs: SegmentSpec[] = [];
    if (this.target.kind === 'contenteditable') {
      // Rebuild — frameworks can re-render the DOM without an input event.
      const index = buildTextIndex(this.target.el);
      const clip = this.clipRectFor(this.target.el);
      for (const issue of docIssues) {
        if (index.text.slice(issue.docStart, issue.docEnd) !== issue.original) continue;
        const range = rangeFromOffsets(index, issue.docStart, issue.docEnd);
        if (!range) continue;
        const rects: Rect[] = [];
        for (const r of range.getClientRects()) {
          const mapped: Rect = { left: r.left, top: r.top, width: r.width, height: r.height };
          const clipped = clip ? intersectRect(mapped, clip) : mapped;
          if (clipped) rects.push(clipped);
        }
        if (rects.length > 0) specs.push({ issueId: issue.id, type: issue.type, rects });
      }
    } else {
      const el = this.target.el;
      const value = el.value;
      const valid = docIssues.filter((i) => value.slice(i.docStart, i.docEnd) === i.original);
      const rectsPerIssue = measureTextControl(
        el,
        valid.map((i) => ({ start: i.docStart, end: i.docEnd })),
      );
      valid.forEach((issue, k) => {
        const rects = rectsPerIssue[k] ?? [];
        if (rects.length > 0) specs.push({ issueId: issue.id, type: issue.type, rects });
      });
    }

    const viewport: Rect = { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    const visibleSpecs: SegmentSpec[] = [];
    for (const spec of specs) {
      const rects = spec.rects
        .map((r) => intersectRect(r, viewport))
        .filter((r): r is Rect => r !== null);
      if (rects.length > 0) visibleSpecs.push({ ...spec, rects });
    }
    if (this.card.visibleIssueId) {
      const anchor = visibleSpecs.find(spec => spec.issueId === this.card.visibleIssueId)?.rects[0];
      if (anchor) this.card.reposition(anchor);
      // Return focus before removing a keyboard-opened card. Otherwise the
      // focusout event ends the review when its mark scrolls out of view.
      else this.card.hide(true);
    }
    this.underlines.render(visibleSpecs);
    this.visibleSpecs = visibleSpecs;
    const visibleCount = new Set(visibleSpecs.map((spec) => spec.issueId)).size;
    this.report(visibleCount);
    if (visibleCount && this.pending.size > 0) {
      this.status.announce({ state: 'checking', issueCount: visibleCount }, this.statusAnchor());
    } else if (!this.hasCompletedCheck || this.pending.size > 0) {
      this.status.reposition(this.statusAnchor());
    }
    if (this.hasCompletedCheck && this.pending.size === 0) {
      if (this.incompleteHint) {
        this.status.announce(
          {
            state: 'partial',
            issueCount: visibleCount,
            droppedCount: this.droppedCount,
            message: this.incompleteHint,
          },
          this.statusAnchor(),
        );
        this.env.reportStatus?.({
          phase: 'partial',
          count: visibleCount,
          hint: this.incompleteHint,
        });
      } else if (this.droppedCount > 0) {
        this.status.announce(
          { state: 'partial', issueCount: visibleCount, droppedCount: this.droppedCount },
          this.statusAnchor(),
        );
        this.env.reportStatus?.({
          phase: 'partial',
          count: visibleCount,
          hint: `${this.droppedCount} model suggestion${this.droppedCount === 1 ? '' : 's'} could not be located safely.`,
        });
      } else {
        const offscreen = docIssues.length - visibleCount;
        const nearCaret = this.lastTextLength > LARGE_DOC_CHARS;
        this.status.announce({ state: 'checked', issueCount: visibleCount, offscreen, nearCaret, coverage: this.coverage }, this.statusAnchor());
        const hint = nearCaret ? 'Long field. Inkwell checked the area around the cursor.'
          : offscreen > 0 ? 'Scroll in the field to review more suggestions.'
          : this.coverage === 'offline' ? 'Offline dictionary and rules checked. Contextual AI checking was not used.' : undefined;
        this.env.reportStatus?.({ phase: 'checked', count: visibleCount, hint });
      }
    }
  }

  private statusAnchor(): Rect {
    const rect = this.target.el.getBoundingClientRect();
    return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  }

  /** Intersection of every scrolling ancestor's box — underlines must not leak
   *  outside a scrolled container. */
  private clipRectFor(el: HTMLElement): Rect | null {
    const view = el.ownerDocument.defaultView ?? window;
    let clip: Rect | null = null;
    let node: HTMLElement | null = el;
    while (node && node !== el.ownerDocument.body && node !== el.ownerDocument.documentElement) {
      const style = view.getComputedStyle(node);
      if (SCROLLING_OVERFLOWS.has(style.overflowY) || SCROLLING_OVERFLOWS.has(style.overflowX)) {
        const r = node.getBoundingClientRect();
        const rect: Rect = { left: r.left, top: r.top, width: r.width, height: r.height };
        clip = clip ? (intersectRect(clip, rect) ?? { left: 0, top: 0, width: 0, height: 0 }) : rect;
      }
      node = node.parentElement;
    }
    return clip;
  }

  private showCard(issueId: string, anchor: Rect, returnFocus?: HTMLElement): void {
    if (resolveEditable(this.target.el)?.el !== this.target.el) return;
    const issue = this.currentIssues.find((i) => i.id === issueId);
    if (issue) this.card.show(issue, anchor, returnFocus);
  }

  private apply(issue: DocIssue): void {
    const chunk = this.chunks.find(c => c.docOffset === issue.docStart - issue.start);
    const list = chunk && (this.issuesByText.get(chunk.text) ?? this.previews.get(chunk.text));
    const unchanged = chunk && resolveEditable(this.target.el)?.el === this.target.el &&
      this.getText().slice(chunk.docOffset, chunk.docOffset + chunk.text.length) === chunk.text;
    if (!unchanged || !applyFix(this.target, issue)) {
      if (list && chunk) {
        const cache = this.issuesByText.has(chunk.text) ? this.issuesByText : this.previews;
        cache.set(chunk.text, list.filter(candidate => !this.isSourceIssue(candidate, issue)));
      }
      this.hasCompletedCheck = false;
      const hint = 'This edit could not be applied. Check the text and the field’s character limit.';
      this.status.announce({ state: 'error', message: hint }, this.statusAnchor());
      this.env.reportStatus?.({ phase: 'error', count: 0, hint });
      this.scheduleRender();
      return;
    }
    this.userEdited = true;
    this.handleTextChange();
    // Keep the remaining underlines visible while the changed sentence is
    // checked again. A shifted result never counts as a completed review.
    const newChunkText = this.postFixChunkText(issue);
    if (list && newChunkText !== null) {
      const delta = issue.replacement.length - (issue.end - issue.start);
      const shifted: IssueDto[] = [];
      for (const other of list) {
        if (this.isSourceIssue(other, issue)) continue;
        if (other.start >= issue.end) {
          shifted.push({ ...other, start: other.start + delta, end: other.end + delta });
        } else if (other.end <= issue.start) {
          shifted.push(other);
        }
        // overlapping the applied span — drop
      }
      this.previews.set(newChunkText, shifted);
    }
    this.scheduleRender();
  }

  private isSourceIssue(candidate: IssueDto, issue: DocIssue): boolean {
    return (
      `${candidate.id}@${issue.docStart}` === issue.id &&
      candidate.start === issue.start &&
      candidate.end === issue.end &&
      candidate.original === issue.original &&
      candidate.replacement === issue.replacement
    );
  }

  /**
   * The chunk text as it reads after the fix. rechunk() already ran via the
   * input event, so the chunk at the same document offset holds the new text.
   * Returns null if the fix changed the chunk boundaries (rare — replacement
   * containing a newline); the chunk is simply re-checked in that case.
   */
  private postFixChunkText(issue: DocIssue): string | null {
    const chunkStart = issue.docStart - issue.start;
    const newChunk = this.chunks.find((c) => c.docOffset === chunkStart);
    if (!newChunk) return null;
    const atFix = newChunk.text.slice(issue.start, issue.start + issue.replacement.length);
    return atFix === issue.replacement ? newChunk.text : null;
  }

  private dismiss(issue: DocIssue): void {
    this.dismissed.add({ ...issue, start: issue.docStart });
    this.scheduleRender();
  }

  private ignoreAll(word: string): void {
    this.ignoredWords.add(word.toLocaleLowerCase('en'));
    this.scheduleRender();
  }

  private report(count: number): void {
    if (count === this.lastReportedCount) return;
    this.lastReportedCount = count;
    this.env.reportCount(count);
  }
}
