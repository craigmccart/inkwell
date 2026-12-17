import type { Editor } from '@tiptap/core';
import type { Node as ProseNode } from '@tiptap/pm/model';
import { closeHistory } from '@tiptap/pm/history';
import { TextSelection } from '@tiptap/pm/state';
import { documentText, safeLink } from './document';

/** Keep the selected span stable while the native modal owns keyboard focus. */
export function initLinkDialog(editor: Editor, documentId: () => string | null): void {
  const dialog = document.getElementById('link-bar') as HTMLDialogElement;
  const text = document.getElementById('link-text') as HTMLTextAreaElement;
  const url = document.getElementById('link-url') as HTMLInputElement;
  const status = document.getElementById('link-status')!;
  const remove = document.getElementById('btn-remove-link') as HTMLButtonElement;
  const trigger = document.getElementById('btn-link')!;
  let target: { id: string | null; doc: ProseNode; from: number; to: number; original: string } | null = null;

  const open = () => {
    if (dialog.open) return;
    if (editor.state.selection.empty && editor.isActive('link')) editor.commands.extendMarkRange('link');
    // Ctrl+A may select the document node itself. Links need text positions,
    // otherwise replacing the label loses marks and leaves its last letter out.
    const { $from, $to } = editor.state.selection;
    editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between($from, $to)));
    const { from, to } = editor.state.selection;
    const original = editor.state.doc.textBetween(from, to, '\n');
    target = { id: documentId(), doc: editor.state.doc, from, to, original };
    text.value = original;
    url.value = editor.getAttributes('link').href ?? '';
    remove.hidden = !editor.state.doc.rangeHasMark(from, to, editor.schema.marks.link!);
    status.textContent = '';
    url.removeAttribute('aria-invalid');
    dialog.showModal();
    url.focus();
  };
  const current = () => {
    if (!target || target.id !== documentId() || target.doc !== editor.state.doc) {
      status.textContent = 'The document changed. Close this dialog and select the text again.';
      return false;
    }
    return true;
  };
  trigger.addEventListener('click', open);
  url.addEventListener('input', () => { url.removeAttribute('aria-invalid'); status.textContent = ''; });
  trigger.setAttribute('title', 'Link (Ctrl+K)');
  editor.view.dom.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); open(); }
  });
  for (const id of ['btn-close-link', 'btn-cancel-link']) document.getElementById(id)!.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => { target = null; });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return;
    const controls = Array.from(dialog.querySelectorAll<HTMLElement>('button, input, textarea'))
      .filter(control => !control.hidden && !control.hasAttribute('disabled'));
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  });
  document.getElementById('link-form')!.addEventListener('submit', event => {
    event.preventDefault();
    if (!current()) return;
    const href = url.value.trim();
    if (href.length > 2048 || !safeLink(href)) {
      status.textContent = 'Use a complete https://, http:// or mailto: address.';
      url.setAttribute('aria-invalid', 'true'); url.focus(); return;
    }
    const { from, to, original } = target!;
    const label = text.value || href;
    let tr = closeHistory(editor.state.tr);
    // insertText keeps the selected text's surrounding inline formatting.
    if (label !== original) tr = tr.insertText(label, from, to);
    const end = label === original ? to : from + label.length;
    tr.addMark(from, end, editor.schema.marks.link!.create({ href }));
    tr.setSelection(TextSelection.create(tr.doc, from, end));
    if (documentText(tr.doc.toJSON()).length > 400_000) {
      status.textContent = 'This link would exceed the document size limit.'; return;
    }
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.dispatch(closeHistory(editor.state.tr));
    dialog.close(); editor.commands.focus();
  });
  remove.addEventListener('click', () => {
    if (!current()) return;
    const { from, to } = target!;
    editor.view.dispatch(closeHistory(editor.state.tr).removeMark(from, to, editor.schema.marks.link!));
    editor.view.dispatch(closeHistory(editor.state.tr));
    dialog.close(); editor.commands.focus();
  });
}
