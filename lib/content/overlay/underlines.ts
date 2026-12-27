import type { IssueType } from '../../messaging/protocol';
import type { Rect } from '../types';
import type { OverlayHost } from './host';

export const TYPE_COLORS: Record<IssueType, string> = {
  spelling: '#e5484d',
  grammar: '#467ce4',
  punctuation: '#f5a623',
  style: '#327d77',
};

export const TYPE_LABELS: Record<IssueType, string> = {
  spelling: 'Spelling',
  grammar: 'Grammar',
  punctuation: 'Punctuation',
  style: 'Style',
};

export interface SegmentSpec {
  issueId: string;
  type: IssueType;
  rects: Rect[];
}

export interface UnderlineCallbacks {
  onPress(issueId: string, anchor: Rect): void;
  returnToField?(): void;
}

const UNDERLINE_HEIGHT = 2.5;
type Segment = { button: HTMLButtonElement; anchor: Rect };

export class UnderlineLayer {
  private segments = new Map<string, Segment>();

  constructor(
    private host: OverlayHost,
    private callbacks: UnderlineCallbacks,
  ) {}

  render(specs: SegmentSpec[]): void {
    const container = this.host.segLayer;
    // Scroll and resize change coordinates, not the identity of a suggestion.
    // Replacing a focused button would end the field's review via focusout.
    const next = new Map<string, Segment>();
    for (const spec of specs) {
      for (const [index, rect] of spec.rects.entries()) {
        if (rect.width < 2) continue;
        const key = `${spec.issueId}:${index}`;
        const segment = this.segments.get(key) ?? this.createSegment(spec, rect);
        next.set(key, segment);
        Object.assign(segment.anchor, rect);
        const seg = segment.button;
        // A wrapped word is still one suggestion. Keep every visible piece
        // clickable without repeating the same tab stop on every line.
        seg.tabIndex = index === 0 ? 0 : -1;
        seg.style.left = `${rect.left}px`;
        seg.style.top = `${rect.top + rect.height - UNDERLINE_HEIGHT}px`;
        seg.style.width = `${rect.width}px`;
        seg.style.height = `${UNDERLINE_HEIGHT}px`;
        seg.style.background = TYPE_COLORS[spec.type];
      }
    }
    for (const [key, { button }] of this.segments) {
      if (next.has(key)) continue;
      if (button === this.host.root.activeElement) this.callbacks.returnToField?.();
      button.remove();
    }
    let cursor = container.firstElementChild;
    for (const { button } of next.values()) {
      if (button !== cursor && button !== this.host.root.activeElement) container.insertBefore(button, cursor);
      cursor = button.nextElementSibling;
    }
    this.segments = next;
  }

  private createSegment({ issueId, type }: SegmentSpec, rect: Rect): Segment {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ink-seg';
    button.setAttribute('aria-label', `${TYPE_LABELS[type]} suggestion. Activate to review.`);
    button.setAttribute('aria-haspopup', 'dialog');
    const anchor = { ...rect };
    // Preserve the editable's selection on pointer activation. Keyboard users
    // get the button's native Enter and Space activation through click.
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
    button.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onPress(issueId, anchor);
    });
    return { button, anchor };
  }

  clear(): void {
    this.render([]);
  }
}
