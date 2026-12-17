import { Editor, Extension, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { Plugin, PluginKey, EditorState } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type { Node as ProseNode } from '@tiptap/pm/model';
import { plainDocument, safeLink, validateEditorDocument } from './document';

export interface LocatedEdit { start:number; end:number; original:string; replacement:string; id?:string; type?:string }
const issueKey = new PluginKey('inkwell-issues');

/** Plain text and UTF-16 positions must use the exact same projection. */
export function projectDocument(doc: ProseNode): {text:string; starts:number[]; ends:number[]} {
  let text = ''; const starts:number[] = []; const ends:number[] = [];
  let previousEnd = 0; let blockCount = 0;
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (blockCount++) { text += '\n'; starts.push(previousEnd); ends.push(pos + 1); }
    node.descendants((child, offset) => {
      const value = child.isText ? child.text! : child.type.name === 'hardBreak' ? '\n' : '';
      for (let i=0;i<value.length;i++) { text += value[i]; starts.push(pos + 1 + offset + i); ends.push(pos + 1 + offset + i + 1); }
    });
    previousEnd = pos + node.nodeSize - 1;
    return false;
  });
  return {text, starts, ends};
}

function plainText(doc:ProseNode):string {
  const blocks:string[]=[];
  doc.descendants(node=>{if(!node.isTextblock)return true;let text='';node.descendants(child=>{text+=child.isText?child.text:child.type.name==='hardBreak'?'\n':'';});blocks.push(text);return false;});
  return blocks.join('\n');
}
export class WritingEditor {
  readonly editor: Editor;
  private issues: LocatedEdit[] = [];
  constructor(element: HTMLElement, private changed: () => void, private selectedIssue?: (id: string | null) => void) {
    this.editor = new Editor({
      element,
      extensions: [StarterKit.configure({trailingNode:false,heading:{levels:[1,2,3]},code:false,codeBlock:false,horizontalRule:false,link:{openOnClick:false,autolink:false,isAllowedUri:url=>safeLink(url)}}), Markdown,
        Extension.create({name:'inkwellDecorations',addProseMirrorPlugins:()=>[new Plugin({
          key:issueKey,
          filterTransaction:tr=>{
            if(tr.docChanged && plainText(tr.doc).length>400_000){element.dispatchEvent(new CustomEvent('inkwell-editor-limit',{bubbles:true}));return false;}
            return true;
          },
          state:{init:()=>DecorationSet.empty,apply:(tr,old)=>tr.getMeta(issueKey) ?? (tr.docChanged ? DecorationSet.empty : old)},
          props:{decorations:state=>issueKey.getState(state)},
        })]})],
      content: plainDocument(''),
      editorProps:{attributes:{role:'textbox','aria-label':'Document editor','aria-multiline':'true',spellcheck:'false'},
        handleDOMEvents:{click:(_view,event)=>{
          const target=event.target instanceof Element ? event.target.closest<HTMLElement>('[data-issue-id]') : null;
          this.selectedIssue?.(target?.dataset.issueId || null);
          return false; // Keep ordinary caret placement and text selection.
        }},
        handlePaste:(_view,event)=>{ if ((event.clipboardData?.getData('text/plain').length ?? 0) > 400_000) { event.preventDefault(); return true; } return false; }},
      onUpdate:()=>{this.issues=[];this.changed();},
      onSelectionUpdate:()=>{
        const {from,to}=this.editor.state.selection;
        if(from!==to)return;
        const p=projectDocument(this.editor.state.doc);
        const issue=this.issues.find(i=>from>=p.starts[i.start]! && from<p.ends[i.end-1]!);
        this.selectedIssue?.(issue?.id ?? null);
      },
    });
  }
  get text(): string { return plainText(this.editor.state.doc); }
  get json(): JSONContent { return this.editor.getJSON(); }
  get markdown(): string { return this.editor.getMarkdown(); }
  load(content: string, json?: JSONContent): void {
    this.issues=[];
    if(content.length>400_000)throw new Error('This archived document exceeds the editor limit. Export its complete text or backup instead.');
    this.editor.commands.setContent(json ? validateEditorDocument(json) : plainDocument(content), {emitUpdate:false,errorOnInvalidContent:true});
    // Each document gets an independent undo history.
    const state = this.editor.state;
    this.editor.view.updateState(EditorState.create({schema:state.schema,doc:state.doc,plugins:state.plugins}));
  }
  selection(): {start:number;end:number;text:string} {
    const {from,to} = this.editor.state.selection;
    const projection = projectDocument(this.editor.state.doc);
    const start = projection.starts.findIndex(pos=>pos>=from);
    let end = projection.ends.findIndex(pos=>pos>to);
    if (end === -1) end=projection.text.length;
    return {start:Math.max(0,start),end,text:start<0?'':projection.text.slice(start,end)};
  }
  apply(edits: LocatedEdit[]): number {
    const projection = projectDocument(this.editor.state.doc);
    const valid = edits.filter(e=>e.start>=0 && e.end>e.start && projection.text.slice(e.start,e.end)===e.original).sort((a,b)=>a.start-b.start);
    const accepted:LocatedEdit[]=[];
    for (const edit of valid) if (!accepted.length || edit.start>=accepted[accepted.length-1]!.end) accepted.push(edit);
    let tr = closeHistory(this.editor.state.tr);
    for (const edit of [...accepted].reverse()) tr=tr.insertText(edit.replacement,projection.starts[edit.start],projection.ends[edit.end-1]);
    if (accepted.length) {this.editor.view.dispatch(tr.scrollIntoView());this.editor.view.dispatch(closeHistory(this.editor.state.tr));}
    return accepted.length;
  }
  decorate(issues: LocatedEdit[], activeId: string | null = null): void {
    this.issues=issues;
    if(!issues.length){this.editor.view.dispatch(this.editor.state.tr.setMeta(issueKey,DecorationSet.empty));return;}
    const p=projectDocument(this.editor.state.doc);
    const decorations=issues.filter(i=>p.text.slice(i.start,i.end)===i.original).map(i=>Decoration.inline(p.starts[i.start]!,p.ends[i.end-1]!,{class:`inkwell-mark ${i.type ?? ''}${i.id===activeId?' is-active':''}`,'data-issue-id':i.id ?? '',title:`${i.original} → ${i.replacement}`}));
    this.editor.view.dispatch(this.editor.state.tr.setMeta(issueKey,DecorationSet.create(this.editor.state.doc,decorations)));
  }
  selectIssue(issue: LocatedEdit): void {
    const p=projectDocument(this.editor.state.doc);
    if(p.text.slice(issue.start,issue.end)!==issue.original)return;
    this.editor.chain().focus().setTextSelection({from:p.starts[issue.start]!,to:p.ends[issue.end-1]!}).scrollIntoView().run();
  }
  find(query:string, after=0): boolean {
    if (!query) return false;
    const p=projectDocument(this.editor.state.doc); let start=p.text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase(),after);
    if(start<0)start=p.text.toLocaleLowerCase().indexOf(query.toLocaleLowerCase());
    if(start<0)return false;
    this.editor.commands.setTextSelection({from:p.starts[start]!,to:p.ends[start+query.length-1]!});
    this.editor.commands.scrollIntoView(); return true;
  }
  convertMarkdown(): void { this.editor.commands.setContent(this.text,{contentType:'markdown'}); }
  undo(): void { this.editor.commands.undo(); }
  redo(): void { this.editor.commands.redo(); }
  destroy(): void { this.editor.destroy(); }
}
