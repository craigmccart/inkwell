import type { OverlayHost } from './host';
import type { Rect } from '../types';

export type OverlayStatusUpdate =
  | { state: 'checking' }
  | { state: 'checked'; issueCount: number; coverage?: 'offline' | 'ai-assisted' }
  | { state: 'partial'; issueCount: number; droppedCount: number; message?: string }
  | { state: 'error'; message: string };

function countLabel(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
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
    layer.hidden = false;
    layer.dataset.state = update.state;
    layer.setAttribute('role', update.state === 'error' ? 'alert' : 'status');
    let message: string;
    if (update.state === 'checking') {
      message = 'Inkwell is checking this text.';
    } else if (update.state === 'checked') {
      const count = Math.max(0, Math.trunc(update.issueCount));
      message =
        count === 0
          ? 'Check complete. No suggestions.'
          : `Check complete. ${countLabel(count, 'suggestion', 'suggestions')}.`;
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
      const label = layer.querySelector('span') ?? document.createElement('span');
      label.textContent = message;
      if (!label.isConnected) layer.prepend(label);
      const existingButton = layer.querySelector('button');
      const canReview = this.onReview && 'issueCount' in update && update.issueCount > 0;
      if (canReview && !existingButton) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'ink-status-review';
        button.setAttribute('aria-label', 'Review suggestions');
        button.setAttribute('aria-haspopup', 'dialog');
        button.addEventListener('click', () => this.onReview?.());
        layer.append(button);
      } else if (!canReview && existingButton) {
        if (this.host.root.activeElement === existingButton) this.returnToField?.();
        existingButton.remove();
      }
    }
    const review = layer.querySelector('button');
    if (review && 'issueCount' in update) {
      review.textContent = String(update.issueCount);
      review.title = message;
    }
    this.reposition(anchor);
  }

  clear(): void {
    const layer = this.host.statusLayer;
    layer.hidden = true;
    layer.textContent = '';
    this.message = '';
    delete layer.dataset.state;
    layer.setAttribute('role', 'status');
  }

  reposition(anchor?: Rect): void {
    const layer = this.host.statusLayer;
    if (!this.message) return;
    layer.hidden = !!anchor && (anchor.top + anchor.height <= 0 || anchor.top >= window.innerHeight ||
      anchor.left + anchor.width <= 0 || anchor.left >= window.innerWidth);
    if (layer.hidden) return;
    if (!anchor) {
      layer.style.left = '8px';
      layer.style.top = '8px';
      return;
    }
    const left = Math.min(Math.max(anchor.left, 8), Math.max(8, window.innerWidth - 288));
    const height = layer.getBoundingClientRect().height || 44;
    const below = anchor.top + anchor.height + 6;
    const top = below + height <= window.innerHeight - 8 ? below : Math.max(8, anchor.top - height - 6);
    layer.style.left = `${left}px`;
    layer.style.top = `${top}px`;
  }
}
