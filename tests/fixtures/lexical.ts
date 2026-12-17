import { $createParagraphNode, $createTextNode, $getRoot, createEditor } from 'lexical';
import { createEmptyHistoryState, registerHistory } from '@lexical/history';
import { registerRichText } from '@lexical/rich-text';

// An actual Lexical state tree, history stack and DOM reconciliation. The
// output mirrors what an autosave listener sees, independently of the DOM.
const editor = createEditor({
  namespace: 'Inkwell fixture',
  onError(error) { throw error; },
});
editor.setRootElement(document.getElementById('composer'));
registerRichText(editor);
registerHistory(editor, createEmptyHistoryState(), 300);
editor.registerUpdateListener(({ editorState }) => editorState.read(() => {
  document.getElementById('saved')!.textContent = $getRoot().getTextContent();
}));
editor.update(() => {
  $getRoot().append(
    $createParagraphNode().append($createTextNode('My notes').toggleFormat('bold')),
    $createParagraphNode(),
  );
});
