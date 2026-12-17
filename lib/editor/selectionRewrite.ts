import type { WritingEditor } from './workspace';

/** Keep the action in the toolbar so ordinary selections never open a panel. */
export function initSelectionRewrite(editor: WritingEditor, rewrite: () => void): void {
  const button = document.getElementById('btn-selection-rewrite') as HTMLButtonElement;
  const update = () => { button.disabled = editor.editor.state.selection.empty; };
  editor.editor.on('selectionUpdate', update);
  editor.editor.on('update', update);
  update();
  button.addEventListener('mousedown', event => event.preventDefault());
  button.addEventListener('click', rewrite);
  editor.editor.view.dom.addEventListener('keydown', event => {
    if (event.altKey && event.shiftKey && event.code === 'KeyR' && !button.disabled && !event.repeat) {
      event.preventDefault();
      rewrite();
    }
  });
}
