import { CHECK_PORT, type AssistanceAction, type PortResponse } from '../messaging/protocol';
import { resolveEditable } from './editablePolicy';
import { buildTextIndex, rangeFromOffsets } from './textIndex';
import type { FieldTarget } from './types';


function readField(target: FieldTarget): string {
  return target.kind === 'contenteditable' ? buildTextIndex(target.el).text : target.el.value;
}

export function applySelectedRewrite(target: FieldTarget, snapshot: string, start: number, end: number, text: string): boolean {
  if (!target.el.isConnected || !resolveEditable(target.el) || readField(target) !== snapshot ||
      !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > snapshot.length || text.length > 12000) return false;
  const stillSafe = (): boolean => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    const editable = resolveEditable(target.el);
    return target.el.isConnected && editable?.el === target.el && editable.kind === target.kind &&
      active === target.el && readField(target) === snapshot;
  };
  target.el.focus({ preventScroll: true });
  if (!stillSafe()) return false;
  if (target.kind === 'contenteditable') {
    const range = rangeFromOffsets(buildTextIndex(target.el), start, end);
    if (!range) return false;
    const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
  } else target.el.setSelectionRange(start, end);
  if (!stillSafe()) return false;
  try {
    return document.execCommand('insertText', false, text) &&
      readField(target) === snapshot.slice(0, start) + text + snapshot.slice(end);
  } catch { return false; }
}

/** Explicit selection actions. Native insertText preserves browser undo; no setter fallback. */
export function startWritingAssistance(): () => void {
  let panel: HTMLElement | null = null;
  let port: chrome.runtime.Port | null = null;
  let pending: string | null = null;
  const close = (): void => {
    try { if (pending) port?.postMessage({ t: 'cancel', requestIds: [pending] }); } catch { /* worker already closed */ }
    pending = null;
    try { port?.disconnect(); } catch { /* already closed */ } port = null;
    panel?.remove(); panel = null;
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
    const host = document.createElement('div'); panel = host;
    host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647';
    const shadow = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('section');
    box.setAttribute('aria-label', 'Inkwell selected text assistance');
    box.style.cssText = 'background:#fdfcfe;color:#27242b;border:1px solid #dcd6e1;border-radius:16px;padding:16px;max-width:min(360px,calc(100vw - 32px));max-height:50vh;overflow:auto;font:16px/1.5 system-ui;box-shadow:0 6px 28px #27242b26';
    const title = document.createElement('strong'); title.textContent = 'Inkwell · selected text'; box.append(title);
    const status = document.createElement('p'); status.setAttribute('role', 'status'); status.textContent = 'Choose an optional AI action. Ollama uses this selection and nearby text on your device.';
    box.append(status);
    const button = (label: string, action: () => void): HTMLButtonElement => {
      const btn = document.createElement('button'); btn.textContent = label;btn.className='ink-assist-'+label.toLowerCase().replace(/\s+/g,'-');
      btn.style.cssText = 'font:inherit;margin:3px;padding:7px 11px;cursor:pointer;border:1px solid #dcd6e1;border-radius:9px;background:#f4f0f7;color:#27242b';
      if (label === 'Rewrite with AI') btn.style.cssText += ';background:#27242b;color:#fff;border-color:#27242b';
      btn.addEventListener('click', e => { if (e.isTrusted) action(); }); box.append(btn); return btn;
    };
    const stale = (): boolean => !target.el.isConnected || !resolveEditable(target.el) || read(target) !== snapshot;
    const showText = (text: string): void => {
      const original=document.createElement('p');original.textContent=`Original: ${source}`;box.append(original);
      const output = document.createElement('p'); output.textContent = text; box.append(output);
      button('Apply', () => {
        if (stale()) { status.textContent = 'The field changed. Select the text again before applying.'; return; }
        const success = applySelectedRewrite(target, snapshot, start, end, text);
        if (success) close(); else status.textContent = 'This editor declined the edit. Copy the suggestion instead.';
      });
      button('Copy', () => { void navigator.clipboard.writeText(text).then(() => { status.textContent = 'Copied.'; }).catch(() => { status.textContent = 'Clipboard unavailable. Select and copy the suggestion.'; }); });
    };
    const actions: AssistanceAction[] = ['clarity', 'shorten', 'formal', 'casual', 'alternatives', 'tone'];
    const labels={clarity:'Rewrite with AI',shorten:'Shorten',formal:'Make formal',casual:'Make casual',alternatives:'Word alternatives',tone:'Review tone'};
    const actionButtons = actions.filter(action=>action!=='alternatives' || !/\s/.test(source.trim())).map(action => button(labels[action], () => {
      if (stale()) { status.textContent = 'The field changed. Select the text again.'; return; }
      actionButtons.forEach(btn => { btn.disabled = true; });
      status.textContent = 'Asking local Ollama…';
      pending = crypto.randomUUID(); port = chrome.runtime.connect({ name: CHECK_PORT });
      port.onMessage.addListener((response: PortResponse) => {
        if (response.requestId !== pending || stale()) return;
        pending = null;port?.disconnect();port=null;
        if (response.t === 'error') { status.textContent = response.hint; return; }
        if (response.t !== 'assistance') return;
        status.textContent = `Suggestion from ${response.model}. Review before applying.`;
        if (response.tone) status.textContent = `Tone estimate: ${response.tone.label}. ${response.tone.explanation}`;
        if (response.text) showText(response.text);
        response.alternatives?.forEach(showText);
      });
      port.postMessage({ t: 'assist', requestId: pending, action, source,
        context: `Before selection: ${snapshot.slice(Math.max(0, start - 950), start)}\nAfter selection: ${snapshot.slice(end, end + 950)}` });
    }));
    button('Cancel', close);
    shadow.append(box); document.documentElement.append(host);
    actionButtons[0]?.focus({preventScroll:true});
  };
  const onKey = (event: KeyboardEvent): void => {
    if (!event.isTrusted) return;
    if (event.key === 'Escape') close();
    if (event.altKey && event.shiftKey && event.code === 'KeyR' && !event.repeat) {
      showForTarget(event.composedPath()[0] ?? null);
      if (panel) event.preventDefault();
    }
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('input',close,true);
  const outside=(event:Event)=>{if(panel && !panel.contains(event.target as Node))close();};
  document.addEventListener('mousedown',outside,true);
  return () => { close(); document.removeEventListener('keydown', onKey);document.removeEventListener('input',close,true);document.removeEventListener('mousedown',outside,true); };
}
