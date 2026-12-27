import type { OverlayHost } from './host';
import type { Rect } from '../types';

export type OverlayStatusUpdate =
  | { state: 'checking'; issueCount?: number }
  | { state: 'checked'; issueCount: number; offscreen?: number; nearCaret?: boolean; coverage?: 'offline' | 'ai-assisted' }
  | { state: 'partial'; issueCount: number; droppedCount: number; message?: string }
  | { state: 'error'; message: string };

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

// Avoid the send button or formatting controls that often sit just below a
// composer. The overlay host can itself be the first element at a point.
function coversControl(left: number, top: number, width: number, height: number): boolean {
  const controls = 'button,a[href],input,textarea,select,label,summary,[role=button],[role=link],[role=textbox],[contenteditable=true],[tabindex="0"]';
  for (const x of [left + 2, left + width / 2, left + width - 2]) {
    for (const y of [top + 2, top + height / 2, top + height - 2]) {
      const underneath = document.elementsFromPoint?.(x, y) ?? [];
      if (underneath.some(el => el.localName !== 'inkwell-overlay' && el.closest(controls))) return true;
    }
  }
  return false;
}

/** A compact, accessible review launcher beside the active field. */
export class OverlayStatus {
  private message = '';
  constructor(
    private host: OverlayHost,
    private onReview?: () => void,
    private returnToField?: () => void,
  ) {}

  announce(update: OverlayStatusUpdate, anchor?: Rect): void {
    const layer = this.host.statusLayer;
    let message: string;
    if (update.state === 'checking') {
      message = update.issueCount
        ? countLabel(update.issueCount, 'suggestion', 'suggestions') + ' available. Checking continues.'
        : 'Inkwell is checking this text.';
    } else if (update.state === 'checked') {
      const count = Math.max(0, Math.trunc(update.issueCount));
      const scope = update.nearCaret ? 'Checked near the cursor.' : 'Check complete.';
      const summary = count > 0 ? countLabel(count, 'suggestion', 'suggestions') + '.'
        : update.offscreen ? 'No suggestions in view. Scroll to see more.' : 'No suggestions.';
      message = scope + ' ' + summary;
      if (update.coverage === 'offline') message += ' Offline dictionary and rules only.';
    } else if (update.state === 'partial') {
      const issueCount = Math.max(0, Math.trunc(update.issueCount));
      const droppedCount = Math.max(0, Math.trunc(update.droppedCount));
      const available =
        `Check incomplete. ${countLabel(issueCount, 'suggestion', 'suggestions')} available.`;
      const contextual = update.message
        ? ` The contextual check was unavailable. ${update.message}`
        : '';
      const unplaced = droppedCount > 0
        ? ` ${countLabel(droppedCount, 'suggestion', 'suggestions')} could not be placed.`
        : '';
      message = available + contextual + unplaced;
    } else {
      message = `Check failed. ${update.message}`;
    }
    // Preserve the focused launcher and avoid repeating live announcements
    // when scrolling only changes its position.
    if (message !== this.message) {
      this.message = message;
      layer.hidden = false;
      layer.dataset.state = update.state;
      // Update the already-mounted live region, never a hidden element
      // appearing with its text already set. Keep the interactive badge
      // outside it so the count is announced once.
      this.host.announcement.setAttribute('role', update.state === 'error' ? 'alert' : 'status');
      this.host.announcement.textContent = message;
      const label = layer.querySelector('span') ?? document.createElement('span');
      label.setAttribute('aria-hidden', 'true');
      label.textContent = message;
      if (!label.isConnected) layer.prepend(label);
      const existingButton = layer.querySelector('button');
      const canReview = this.onReview && 'issueCount' in update && (update.issueCount ?? 0) > 0;
      if (canReview && !existingButton) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ink-status-review';
        button.setAttribute('aria-label', 'Review suggestions');
        button.setAttribute('aria-haspopup', 'dialog');
        button.setAttribute('aria-keyshortcuts', 'Alt+Shift+G');
        button.addEventListener('click', () => this.onReview?.());
        layer.append(button);
      } else if (!canReview && existingButton) {
        if (this.host.root.activeElement === existingButton) this.returnToField?.();
        existingButton.remove();
      }
      const review = layer.querySelector('button');
      if (review && 'issueCount' in update) {
        review.textContent = String(update.issueCount);
        review.title = message + ' Review with Alt+Shift+G.';
      }
    }
    this.reposition(anchor);
  }

  clear(): void {
    const layer = this.host.statusLayer;
    if (layer.contains(this.host.root.activeElement)) this.returnToField?.();
    layer.hidden = true;
    layer.textContent = '';
    this.message = '';
    delete layer.dataset.state;
    this.host.announcement.textContent = '';
    this.host.announcement.setAttribute('role', 'status');
  }

  reposition(anchor?: Rect): void {
    const layer = this.host.statusLayer;
    if (!this.message) return;
    layer.hidden = !!anchor && (anchor.top + anchor.height <= 0 || anchor.top >= window.innerHeight ||
      anchor.left + anchor.width <= 0 || anchor.left >= window.innerWidth);
    if (layer.hidden) return;
    delete layer.dataset.noSpace;
    const review = layer.querySelector('button');
    if (review) review.tabIndex = 0;
    if (!anchor) {
      layer.style.left = '8px';
      layer.style.top = '8px';
      return;
    }
    const bounds = layer.getBoundingClientRect();
    const height = bounds.height || 26;
    const width = bounds.width || 26;
    const right = anchor.left + anchor.width;
    const below = anchor.top + anchor.height + 6;
    const above = anchor.top - height - 6;
    const side = Math.max(8, Math.min(below - height - 6, window.innerHeight - height - 8));
    const candidates = [
      [right - width, below], [anchor.left, below], [right + 6, side],
      [anchor.left - width - 6, side], [right - width, above], [anchor.left, above],
    ] as const;
    for (const [left, top] of candidates) {
      if (left < 4 || left + width > window.innerWidth - 4 || top < 4 || top + height > window.innerHeight - 4) continue;
      if (coversControl(left, top, width, height)) continue;
      layer.style.left = `${left}px`;
      layer.style.top = `${top}px`;
      return;
    }
    // No safe gap. The marked words remain native review buttons. Never
    // leave focus stranded on the clipped launcher when the field moves.
    layer.dataset.noSpace = 'true';
    if (review) {
      if (this.host.root.activeElement === review) this.returnToField?.();
      review.tabIndex = -1;
    }
  }
}
