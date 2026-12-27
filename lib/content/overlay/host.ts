// One fixed-position shadow-DOM overlay per frame. Everything Inkwell draws
// lives inside this shadow root — the page's editable DOM is never mutated,
// and page CSS cannot reach in.

const OVERLAY_CSS = `
.ink-layer {
  all: initial;
}
.ink-layer:popover-open {
  position: fixed;
  inset: 0 auto auto 0;
  width: 0;
  height: 0;
  overflow: visible;
  pointer-events: none;
}
.ink-seg {
  all: unset;
  position: fixed;
  box-sizing: border-box;
  pointer-events: auto;
  cursor: pointer;
  border-radius: 2px;
}
.ink-seg:focus-visible {
  outline: 3px solid #203d99;
  outline-offset: 3px;
  box-shadow: 0 0 0 2px #fdfdfc;
}
.ink-seg::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: -5px;
  bottom: -2px;
}
.ink-card {
  z-index: 2;
  position: fixed;
  pointer-events: auto;
  box-sizing: border-box;
  width: max-content;
  max-width: min(320px, calc(100vw - 16px));
  min-width: min(220px, calc(100vw - 16px));
  max-height: calc(100vh - 16px);
  overflow: auto;
  overscroll-behavior: contain;
  overflow-wrap: anywhere;
  background: #fdfdfc;
  color: #25262b;
  border: 1px solid #d6d6da;
  border-radius: 12px;
  box-shadow: 0 3px 10px rgba(35, 39, 58, 0.10), 0 10px 28px rgba(35, 39, 58, 0.10);
  font-family: -apple-system, 'Segoe UI', system-ui, sans-serif;
  font-size: 14px;
  line-height: 1.45;
  padding: 12px 14px;
}
.ink-card-type {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 10.5px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #5c5e68;
  margin-bottom: 6px;
}
.ink-card-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
}
.ink-card-change {
  margin-bottom: 12px;
  font-size: 16px;
  white-space: pre-wrap;
}
.ink-card-original {
  text-decoration: line-through;
  text-decoration-color: rgba(35, 39, 58, 0.4);
  color: #5c5e68;
  overflow-wrap: anywhere;
}
.ink-card-arrow {
  margin: 0 6px;
  color: #5c5e68;
}
.ink-card-replacement {
  font-weight: 700;
  overflow-wrap: anywhere;
}
.ink-card-explanation {
  color: #0c504e;
  font-weight: 700;
  margin-bottom: 10px;
}
.ink-card-buttons {
  display: grid;
  grid-template-columns: auto auto;
  gap: 6px;
}
.ink-card-btn {
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  border-radius: 8px;
  padding: 7px 10px;
  cursor: pointer;
  border: 1px solid transparent;
}
.ink-card-btn:focus-visible {
  outline: 3px solid #203d99;
  outline-offset: 2px;
}
.ink-card-btn-apply {
  background: #0c504e;
  color: #fdfdfc;
}
.ink-card-btn-apply:hover {
  background: #034944;
}
.ink-card-btn-dismiss {
  background: transparent;
  color: #5c5e68;
  border-color: #d6d6da;
}
.ink-card-btn-dismiss:hover {
  background: #ececea;
}
.ink-card-btn-add-dictionary, .ink-card-btn-ignore-all {
  border-color: transparent;
  color: #0c504e;
  padding: 4px;
}
.ink-mirror {
  position: fixed;
  top: 0;
  left: -10000px;
  visibility: hidden;
  pointer-events: none;
  border-style: solid;
  border-color: transparent;
}
.ink-status {
  z-index: 1;
  position: fixed;
  box-sizing: border-box;
  width: max-content;
  max-width: min(280px, calc(100vw - 16px));
  padding: 5px 9px;
  background: #fdfdfc;
  color: #25262b;
  border: 1px solid #d6d6da;
  border-radius: 8px;
  box-shadow: 0 3px 12px rgba(35, 39, 58, 0.14);
  font-family: -apple-system, 'Segoe UI', system-ui, sans-serif;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.35;
  white-space: normal;
  pointer-events: none;
}
.ink-status-review {
  display: block;
  pointer-events: auto;
  min-width: 26px;
  height: 26px;
  font: 700 13px/1 system-ui, sans-serif;
  color: #064e49;
  background: #def4ee;
  border: 1px solid #9dccc1;
  border-radius: 20px;
  cursor: pointer;
  box-shadow: 0 2px 6px rgb(43 23 59 / 10%);
}
.ink-status-review:focus-visible { outline: 3px solid #0c6769; outline-offset: 2px; }
.ink-status[hidden] { display: none; }
.ink-status[data-no-space] {
  clip-path: inset(50%);
  pointer-events: none;
}
.ink-status:is([data-state='checking'],[data-state='checked']) {
  box-shadow: none;
  background: transparent;
  border: 0;
  padding: 0;
}
.ink-announcement, .ink-status:is([data-state='checking'],[data-state='checked']) > span {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
@media (prefers-color-scheme: dark) {
  .ink-card { background: #172834; color: #fffafb; border-color: #3c525f; }
  .ink-card-type, .ink-card-original, .ink-card-arrow, .ink-card-btn-dismiss { color: #bad0da; }
  .ink-card-original { text-decoration-color: currentColor; }
  .ink-card-explanation { color: #faf6ff; }
  .ink-card-btn-apply, .ink-status-review { background: #83e1cd; color: #092b30; }
  .ink-card-btn-apply:hover, .ink-card-btn-dismiss:hover { background: #145359; color: #fff; }
}
.ink-status[data-state='partial'] {
  border-color: #b97816;
}
.ink-status[data-state='error'] {
  border-color: #b83a3f;
  color: #7f2025;
}
@media (forced-colors: active) {
  .ink-seg {
    background: Highlight !important;
    forced-color-adjust: none;
  }
  .ink-seg:focus-visible,
  .ink-card-btn:focus-visible {
    outline: 3px solid Highlight;
  }
}
`;

export interface OverlayHost {
  hostEl: HTMLElement;
  root: ShadowRoot;
  /** Container for underline segments. */
  segLayer: HTMLDivElement;
  /** Container for the suggestion card. */
  cardLayer: HTMLDivElement;
  /** Visible status and review button, placed by the active checker. */
  statusLayer: HTMLDivElement;
  /** Persistent live region. The launcher is deliberately outside it. */
  announcement: HTMLDivElement;
  /** Hidden measurement area (textarea mirror). */
  measureLayer: HTMLDivElement;
}

let singleton: OverlayHost | null = null;

// A dialog may redirect focus outside its subtree back to its own controls.
// Keep our closed root inside that boundary, always outside the editor. The
// inner popover keeps fixed coordinates relative to the viewport even when
// the dialog clips overflow or an ancestor uses a transform.
export function mountOverlayFor(field: HTMLElement | null): void {
  if (!singleton) return;
  const { hostEl, root } = singleton;
  const dialog = field?.parentElement?.closest<HTMLElement>('dialog[open], [role="dialog"]');
  const parent = dialog && !dialog.isContentEditable && dialog.getRootNode() === document
    ? dialog : document.documentElement;
  // This project's TypeScript DOM definitions predate showPopover({ source }).
  const layer = root.querySelector<HTMLElement & { showPopover(options: { source: HTMLElement }): void }>('.ink-layer')!;
  layer.removeAttribute('popover');
  if (hostEl.parentElement !== parent) parent.appendChild(hostEl);
  if (field && layer.isConnected && layer.showPopover) {
    // In recent Chromium the source puts the native review buttons next in
    // Tab order, even with a site control after the field. Older versions
    // ignore the option. Manual mode leaves site popovers and Tab alone.
    layer.popover = 'manual';
    layer.showPopover({ source: field });
  }
}

export function getOverlayHost(): OverlayHost {
  if (singleton && singleton.hostEl.isConnected) return singleton;
  const hostEl = document.createElement('inkwell-overlay');
  hostEl.style.cssText =
    'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483646;pointer-events:none;';
  // Keep the UI out of reach of page scripts. We retain the returned root so
  // extension code can still render and manage focus inside it.
  const root = hostEl.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = OVERLAY_CSS;
  const layer = document.createElement('div');
  layer.className = 'ink-layer';
  const segLayer = document.createElement('div');
  const cardLayer = document.createElement('div');
  const statusLayer = document.createElement('div');
  statusLayer.className = 'ink-status';
  statusLayer.hidden = true;
  const announcement = document.createElement('div');
  announcement.className = 'ink-announcement';
  announcement.setAttribute('role', 'status');
  announcement.setAttribute('aria-live', 'polite');
  announcement.setAttribute('aria-atomic', 'true');
  const measureLayer = document.createElement('div');
  layer.append(segLayer, cardLayer, statusLayer, announcement, measureLayer);
  root.append(style, layer);
  document.documentElement.appendChild(hostEl);
  singleton = { hostEl, root, segLayer, cardLayer, statusLayer, announcement, measureLayer };
  return singleton;
}

export function destroyOverlayHost(): void {
  singleton?.hostEl.remove();
  singleton = null;
}
