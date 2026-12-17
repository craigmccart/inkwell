import type { WritingEditor } from './workspace';
import type { DocumentMetadata } from '../storage/documents';

/** Document navigation shares the editor's save-before-navigation callbacks. */
export class DocumentSidebar {
  private readonly shell = document.getElementById('dashboard-shell')!;
  private readonly sidebar = document.getElementById('document-sidebar')!;
  private readonly main = document.querySelector<HTMLElement>('.main-area')!;
  private readonly backdrop = document.getElementById('sidebar-backdrop')!;
  private readonly media = matchMedia('(max-width: 1100px)');
  private readonly events = new AbortController();
  private collapsed = false;
  private drawerOpen = false;
  private returnFocus: HTMLElement | null = null;
  private currentId: string | null = null;
  private documents: DocumentMetadata[] = [];
  private documentSignature = '';
  private outlineTimer: ReturnType<typeof setTimeout> | undefined;
  private navigating = false;

  constructor(private editor: WritingEditor, actions: {
    select: (id: string) => Promise<void>;
    create: () => Promise<void>;
    home: () => Promise<void>;
  }) {
    try { this.collapsed = localStorage.getItem('inkwell_sidebar_collapsed') === 'true'; } catch { /* UI preference is optional. */ }
    const on = (id: string, action: () => void) => document.getElementById(id)?.addEventListener('click', action, { signal: this.events.signal });
    on('btn-sidebar-toggle', () => this.toggle());
    on('btn-editor-sidebar', () => this.toggle());
    on('btn-sidebar-new-doc', () => void this.navigate(actions.create));
    on('btn-sidebar-all-docs', () => void this.navigate(actions.home));
    for (const id of ['nav-active-docs', 'nav-trash', 'nav-settings']) on(id, () => this.closeDrawer());
    this.backdrop.addEventListener('click', () => this.closeDrawer(), { signal: this.events.signal });
    document.getElementById('sidebar-document-list')!.addEventListener('click', event => {
      const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-document-id]');
      if (button?.dataset.documentId) void this.navigate(() => actions.select(button.dataset.documentId!));
    }, { signal: this.events.signal });
    document.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.code === 'Backslash') {
        event.preventDefault(); this.toggle();
      } else if (this.drawerOpen && event.key === 'Escape') {
        event.preventDefault(); this.closeDrawer();
      } else if (this.drawerOpen && event.key === 'Tab') {
        const focusable = [...this.sidebar.querySelectorAll<HTMLElement>('button:not([disabled])')].filter(el => el.getClientRects().length > 0);
        const first = focusable[0], last = focusable.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    }, { signal: this.events.signal });
    this.media.addEventListener('change', () => { this.closeDrawer(); this.updateLayout(); }, { signal: this.events.signal });
    this.editor.editor.on('transaction', this.onTransaction);
    this.updateLayout();
  }

  private async navigate(action: () => Promise<void>) {
    if (this.navigating) return;
    this.navigating = true;
    this.closeDrawer();
    try { await action(); } finally { this.navigating = false; }
  }

  private toggle() {
    if (this.media.matches) {
      if (this.drawerOpen) { this.closeDrawer(); return; }
      this.returnFocus = document.activeElement as HTMLElement;
      this.drawerOpen = true;
      this.updateLayout();
      document.getElementById('btn-sidebar-toggle')?.focus();
    } else {
      this.collapsed = !this.collapsed;
      try { localStorage.setItem('inkwell_sidebar_collapsed', String(this.collapsed)); } catch { /* Optional preference. */ }
      this.updateLayout();
    }
  }

  private closeDrawer() {
    const wasOpen = this.drawerOpen;
    this.drawerOpen = false;
    this.updateLayout();
    if (wasOpen && this.returnFocus?.isConnected) this.returnFocus.focus();
    this.returnFocus = null;
  }

  private updateLayout() {
    const compact = this.media.matches ? !this.drawerOpen : this.collapsed;
    this.shell.classList.toggle('sidebar-compact', compact);
    this.shell.classList.toggle('sidebar-open', this.drawerOpen);
    this.backdrop.hidden = !this.drawerOpen;
    this.main.inert = this.drawerOpen;
    this.sidebar.setAttribute('role', this.drawerOpen ? 'dialog' : 'navigation');
    this.sidebar.setAttribute('aria-label', this.drawerOpen ? 'Document navigation' : 'Primary navigation');
    if (this.drawerOpen) this.sidebar.setAttribute('aria-modal', 'true');
    else this.sidebar.removeAttribute('aria-modal');
    for (const id of ['btn-sidebar-toggle', 'btn-editor-sidebar']) {
      const button = document.getElementById(id);
      button?.setAttribute('aria-expanded', String(!compact));
      button?.setAttribute('aria-label', compact ? 'Show document sidebar' : 'Collapse document sidebar');
    }
  }

  setCurrent(id: string | null) {
    this.currentId = id;
    this.shell.classList.toggle('has-open-document', id !== null);
    this.renderDocuments();
    clearTimeout(this.outlineTimer);
    this.renderOutline();
  }

  updateDocuments(documents: DocumentMetadata[]) {
    this.documents = documents.filter(doc => !doc.inTrash).sort((a, b) => b.updatedAt - a.updatedAt);
    this.renderDocuments();
  }

  private renderDocuments() {
    const recent = this.documents.slice(0, 20);
    // Keep an older open draft reachable even if there are more than 20 drafts.
    const current = this.documents.find(doc => doc.id === this.currentId);
    if (current && !recent.includes(current)) recent.unshift(current);
    const signature = JSON.stringify([this.currentId, recent.map(doc => [doc.id, doc.title])]);
    if (signature === this.documentSignature) return;
    this.documentSignature = signature;
    const list = document.getElementById('sidebar-document-list')!;
    const focusedId = (document.activeElement as HTMLElement | null)?.dataset.documentId;
    list.replaceChildren();
    for (const doc of recent) {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'sidebar-document'; button.dataset.documentId = doc.id;
      button.textContent = doc.title.trim() || 'Untitled document'; button.title = button.textContent;
      button.setAttribute('aria-label', `Open ${button.textContent}`);
      if (doc.id === this.currentId) button.setAttribute('aria-current', 'page');
      list.append(button);
      if (doc.id === focusedId) button.focus({ preventScroll: true });
    }
    document.getElementById('sidebar-documents-empty')!.hidden = recent.length > 0;
  }

  private onTransaction = ({ transaction }: { transaction: { docChanged: boolean } }) => {
    if (!transaction.docChanged) return;
    clearTimeout(this.outlineTimer);
    this.outlineTimer = setTimeout(() => this.renderOutline(), 150);
  };

  private renderOutline() {
    document.getElementById('sidebar-outline')!.hidden = this.currentId === null;
    const list = document.getElementById('sidebar-heading-list')!;
    list.replaceChildren();
    if (!this.currentId) return;
    let count = 0;
    this.editor.editor.state.doc.descendants((node, pos) => {
      if (node.type.name !== 'heading' || count >= 100) return;
      count++;
      const text = node.textContent;
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'sidebar-heading'; button.dataset.level = String(node.attrs.level);
      button.textContent = text.trim() || 'Untitled heading'; button.title = button.textContent;
      button.addEventListener('click', () => {
        const current = this.editor.editor.state.doc.nodeAt(pos);
        if (current?.type.name !== 'heading' || current.textContent !== text) { this.renderOutline(); return; }
        this.closeDrawer();
        this.editor.editor.chain().focus().setTextSelection(pos + 1).scrollIntoView().run();
      });
      list.append(button);
    });
    document.getElementById('sidebar-outline-empty')!.hidden = count > 0;
  }

  destroy() {
    this.closeDrawer();
    this.events.abort();
    clearTimeout(this.outlineTimer);
    this.editor.editor.off('transaction', this.onTransaction);
  }
}
