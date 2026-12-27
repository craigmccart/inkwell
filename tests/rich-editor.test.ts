// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WritingEditor, projectDocument } from '../lib/editor/workspace';
import { documentText, plainDocument } from '../lib/editor/document';
import { parseMarkdown } from '../lib/editor/markdown';

let editor:WritingEditor|undefined;
function setup(text=''){
  const host=document.createElement('div');document.body.append(host);
  editor=new WritingEditor(host,()=>{});editor.load(text);return editor;
}
afterEach(()=>{editor?.destroy();document.body.replaceChildren();});
describe('Rich document editing',()=>{
  it('connects clicks and keyboard caret movement to the precise decorated issue',()=>{
    const host=document.createElement('div');document.body.append(host);
    const selected=vi.fn();editor=new WritingEditor(host,()=>{},selected);editor.load('recieve and recieve');
    const first={id:'first',type:'spelling',start:0,end:7,original:'recieve',replacement:'receive'};
    const second={...first,id:'second',start:12,end:19};
    editor.decorate([first,second],'second');
    host.querySelector<HTMLElement>('[data-issue-id=second]')!.click();expect(selected).toHaveBeenLastCalledWith('second');
    expect(host.querySelector('[data-issue-id=second]')!.classList.contains('is-active')).toBe(true);
    editor.editor.commands.setTextSelection(3);expect(selected).toHaveBeenLastCalledWith('first');
    editor.selectIssue(second);expect(editor.selection().text).toBe('recieve');
    expect(editor.text).toBe('recieve and recieve');
    editor.decorate([]);expect(host.querySelector('.inkwell-mark')).toBeNull();
  });
  it('formats words without inserting markup into checked text',()=>{
    const e=setup('A useful draft.');
    e.editor.commands.setTextSelection({from:3,to:9});e.editor.commands.toggleBold();e.editor.commands.toggleUnderline();
    expect(e.text).toBe('A useful draft.');
    expect(e.json.content![0]!.content![1]!.marks).toEqual(expect.arrayContaining([{type:'bold'},{type:'underline'}]));
  });
  it('projects Unicode and nested blocks into stable correction positions',()=>{
    const e=setup();e.load('',{type:'doc',content:[{type:'heading',attrs:{level:2},content:[{type:'text',text:'Hello 👋'}]},{type:'bulletList',content:[{type:'listItem',content:[{type:'paragraph',content:[{type:'text',text:'A recieve typo.',marks:[{type:'italic'}]}]}]}]}]});
    const p=projectDocument(e.editor.state.doc);expect(p.text).toBe(documentText(e.json));
    const start=p.text.indexOf('recieve');expect(e.apply([{start,end:start+7,original:'recieve',replacement:'receive'}])).toBe(1);
    expect(e.text).toBe('Hello 👋\nA receive typo.');expect(JSON.stringify(e.json)).toContain('italic');
    e.undo();expect(e.text).toContain('recieve');
  });
  it('rejects stale edits and applies a non-overlapping batch as one undo step',()=>{
    const e=setup('recieve and recieve');
    expect(e.apply([{start:0,end:7,original:'missing',replacement:'wrong'}])).toBe(0);
    expect(e.apply([{start:0,end:7,original:'recieve',replacement:'receive'},{start:12,end:19,original:'recieve',replacement:'receive'}])).toBe(2);
    expect(e.text).toBe('receive and receive');e.undo();expect(e.text).toBe('recieve and recieve');
  });
  it('keeps literal Markdown until conversion is explicitly requested',()=>{
    const e=setup('**Keep these characters**');expect(e.text).toBe('**Keep these characters**');expect(e.json).toEqual(plainDocument('**Keep these characters**'));
    e.convertMarkdown();expect(e.text).toBe('Keep these characters');expect(JSON.stringify(e.json)).toContain('bold');
  });
  it('parses Markdown headings and lists without changing their words',()=>{
    const rich=parseMarkdown('# Heading\n\nA **bold** word.\n\n- First\n- Second');
    const e=setup();e.load('',rich);expect(e.text).toBe('Heading\nA bold word.\nFirst\nSecond');
    expect(e.markdown).toContain('**bold**');
  });
  it('round-trips underline, bold and safe links through Markdown',()=>{
    const e=setup('Underlined link');e.editor.commands.selectAll();e.editor.commands.toggleUnderline();e.editor.commands.toggleBold();e.editor.commands.setLink({href:'https://example.com/'});
    const markdown=e.markdown;const rich=parseMarkdown(markdown);expect(documentText(rich)).toBe('Underlined link');
    const marks=rich.content![0]!.content![0]!.marks;expect(marks).toEqual(expect.arrayContaining([{type:'underline'},{type:'bold'},expect.objectContaining({type:'link'})]));
  });
  it('separates an immediate accepted rewrite from the preceding typing',()=>{
    const e=setup();e.editor.commands.insertContent('A rather unclear sentence.');
    e.apply([{start:0,end:e.text.length,original:e.text,replacement:'A clearer sentence.'}]);
    e.undo();expect(e.text).toBe('A rather unclear sentence.');
  });
  it('refuses oversized archived content without replacing the current editor',()=>{
    const e=setup('Previous draft');expect(()=>e.load('x'.repeat(400001))).toThrow(/archived/);expect(e.text).toBe('Previous draft');
  });
  it('clears undo history between documents',()=>{
    const e=setup('First');e.editor.commands.insertContent('changed');e.load('Second');e.undo();expect(e.text).toBe('Second');
  });
});
