import { CHECK_PORT, type AssistanceAction, type PortResponse } from '../messaging/protocol';
import { resolveEditable } from './editablePolicy';
import { requestId } from './requestId';
import { applyNativeEdit, readField } from './applyFix';
import { actionButton, createAssistancePanel } from './overlay/assistance';
import { buildTextIndex, rangeFromOffsets } from './textIndex';
import type { FieldTarget } from './types';

export function applySelectedRewrite(target: FieldTarget, snapshot: string, start: number, end: number, text: string): boolean {
  return applyNativeEdit(target, snapshot, start, end, text);
}

/** Explicit selection actions. Native insertText preserves browser undo; no setter fallback. */
export function startWritingAssistance(): () => void {
  let panel: HTMLElement | null = null;
  let port: chrome.runtime.Port | null = null;
  let pending: string | null = null;
  let cancel: (() => void) | null = null;
  let disposePanel: (() => void) | null = null;
  const close = (): void => {
    try { if (pending) port?.postMessage({ t: 'cancel', requestIds: [pending] }); } catch { /* worker already closed */ }
    pending = null;
    try { port?.disconnect(); } catch { /* already closed */ } port = null;
    disposePanel?.(); disposePanel = null;
    panel = null;
    cancel = null;
  };
  const read = readField;
  const showForTarget = (raw: EventTarget | null): void => {
    const target = resolveEditable(raw);
    if (!target) return;
    const snapshot = read(target);
    let start: number; let end: number;
    if (target.kind !== 'contenteditable') {
      start = target.el.selectionStart ?? 0; end = target.el.selectionEnd ?? start;
    } else {
      const selection = window.getSelection();
      if (!selection?.rangeCount || selection.isCollapsed) return;
      const range = selection.getRangeAt(0);
      const index = buildTextIndex(target.el);
      if(!target.el.contains(range.startContainer) || !target.el.contains(range.endContainer))return;
      const first = index.segments.find(s => s.node === range.startContainer) ?? index.segments.find(s=>range.comparePoint(s.node,0)===0);
      const last = index.segments.find(s => s.node === range.endContainer) ?? [...index.segments].reverse().find(s=>range.comparePoint(s.node,s.length)===0);
      if (!first || !last) return;
      start = first.start + (first.node===range.startContainer?range.startOffset:0);
      end = last.start + (last.node===range.endContainer?range.endOffset:last.length);
    }
    const source = snapshot.slice(start, end);
    if (!source.trim() || source.length > 6000) return;
    close();
    const stale = () => resolveEditable(target.el)?.el !== target.el || read(target) !== snapshot;
    cancel = () => {
      close();
      if (stale()) return;
      target.el.focus({preventScroll: true});
      const root = target.el.getRootNode();
      if (stale() || !(root instanceof Document || root instanceof ShadowRoot) || root.activeElement !== target.el) return;
      if (target.kind !== 'contenteditable') {
        target.el.setSelectionRange(start, end);
      } else {
        const range = rangeFromOffsets(buildTextIndex(target.el), start, end);
        const selection = target.el.ownerDocument.getSelection();
        if (range && selection) {
          selection.removeAllRanges();
          selection.addRange(range);
        }
      }
    };
    const {host, actions, status, results, showProposal, dispose} = createAssistancePanel(target.el, cancel);
    disposePanel = dispose;
    panel = host;
    const labels: Record<AssistanceAction, string> = {
      clarity: 'Rewrite with AI', shorten: 'Shorten', formal: 'Make formal', casual: 'Make casual',
      alternatives: 'Word alternatives', tone: 'Review tone',
    };
    const showText = (text: string) => showProposal(text, () => {
      if (stale()) {
        status.textContent = 'The field changed. Select the text again before applying.';
        status.focus();
        return;
      }
      if (applySelectedRewrite(target, snapshot, start, end, text)) close();
      else {
        status.textContent = 'This editor declined the edit. Copy the suggestion instead.';
        status.focus();
      }
    });
    const finish = (message: string) => {
      pending = null;
      const active = port;
      port = null;
      try { active?.disconnect(); } catch { /* already closed */ }
      buttons.forEach(button => { button.disabled = false; });
      status.textContent = message;
    };
    const send = (action: AssistanceAction) => {
      if (pending || panel !== host) return;
      if (stale()) { finish('The field changed. Select the text again.'); return; }
      buttons.forEach(button => { button.disabled = true; });
      results.replaceChildren();
      status.textContent = 'Asking local Ollama…';
      status.focus();
      const id = requestId();
      pending = id;
      const unavailable = 'The connection closed. Try again or reload the page.';
      try {
        const channel = chrome.runtime.connect({name: CHECK_PORT});
        port = channel;
        channel.onDisconnect.addListener(() => {
          // Reading lastError acknowledges a browser-reported disconnect.
          void chrome.runtime.lastError;
          if (pending === id && port === channel) finish(unavailable);
        });
        channel.onMessage.addListener((response: PortResponse) => {
          if (response.requestId !== id || pending !== id || port !== channel) return;
          if (stale()) { finish('The field changed. Select the text again.'); return; }
          if (response.t === 'error') { finish(response.hint); return; }
          if (response.t !== 'assistance') { finish(unavailable); return; }
          if (response.tone) {
            finish('Estimated tone is ' + response.tone.label + '. ' + response.tone.explanation);
            return;
          }
          const proposals = response.text ? [response.text] : response.alternatives ?? [];
          if (!proposals.length) { finish('No alternatives found. Try a different action.'); return; }
          finish('Suggestion from ' + response.model + '. Review it before applying.');
          const original = document.createElement('p');
          original.className = 'original';
          original.textContent = source;
          results.append(original);
          proposals.forEach(showText);
        });
        channel.postMessage({t: 'assist', requestId: id, action, source,
          context: 'Before selection: ' + snapshot.slice(Math.max(0, start - 950), start) +
            '\nAfter selection: ' + snapshot.slice(end, end + 950)});
      } catch { finish(unavailable); }
    };
    const buttons = (Object.keys(labels) as AssistanceAction[])
      .filter(action => action !== 'alternatives' || !/\s/.test(source.trim()))
      .map(action => actionButton(actions, labels[action], () => send(action), action === 'clarity'));
    buttons[0]?.focus({preventScroll: true});
  };
  const onKey = (event: KeyboardEvent): void => {
    if (!event.isTrusted || event.defaultPrevented || event.isComposing) return;
    if (event.key === 'Escape' && cancel) {
      event.preventDefault();
      cancel();
      return;
    }
    if (event.altKey && event.shiftKey && !event.metaKey && !event.ctrlKey && event.code === 'KeyR' && !event.repeat) {
      showForTarget(event.composedPath()[0] ?? null);
      if (panel) event.preventDefault();
    }
  };
  const outside = (event: Event) => {
    if (panel && !event.composedPath().includes(panel)) close();
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('input', close, true);
  document.addEventListener('mousedown', outside, true);
  return () => {
    close();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('input', close, true);
    document.removeEventListener('mousedown', outside, true);
  };
}
