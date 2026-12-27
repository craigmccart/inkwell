// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { WritingEditor } from '../lib/editor/workspace';
import { initLinkDialog } from '../lib/editor/linkDialog';

let writing: WritingEditor;
afterEach(()=>{writing?.destroy();document.body.replaceChildren();vi.restoreAllMocks();});
function setup(){
  const html=new DOMParser().parseFromString(readFileSync('entrypoints/dashboard/index.html','utf8'),'text/html');
  document.body.append(html.querySelector('#link-bar')!,html.querySelector('#btn-link')!);
  const host=document.createElement('div');document.body.append(host);
  writing=new WritingEditor(host,()=>{});writing.load('Original words');writing.editor.commands.setTextSelection({from:1,to:15});
  const dialog=document.querySelector('dialog')!;
  vi.spyOn(dialog,'showModal').mockImplementation(()=>{dialog.setAttribute('open','');});
  vi.spyOn(dialog,'close').mockImplementation(()=>{dialog.removeAttribute('open');dialog.dispatchEvent(new Event('close'));});
  let id='first';initLinkDialog(writing.editor,()=>id);
  document.getElementById('btn-link')!.click();
  (document.getElementById('link-url') as HTMLInputElement).value='https://example.com';
  return {dialog,switchDocument:()=>id='second',apply:()=>document.getElementById('link-form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))};
}
it('refuses a link replacement after the source document changes',()=>{
  const {apply,dialog}=setup();writing.editor.commands.insertContentAt(1,'New ');apply();
  expect(writing.text).toBe('New Original words');expect(writing.editor.getHTML()).not.toContain('<a');
  expect(document.getElementById('link-status')!.textContent).toContain('document changed');expect(dialog.open).toBe(true);
});
it('refuses a link removal after navigation to another document',()=>{
  const {switchDocument,dialog}=setup();switchDocument();document.getElementById('btn-remove-link')!.click();
  expect(writing.text).toBe('Original words');expect(document.getElementById('link-status')!.textContent).toContain('document changed');expect(dialog.open).toBe(true);
});
it('keeps paragraphs and mixed marks when linking an unchanged multiline selection',()=>{
  setup();(document.querySelector('dialog')!).close();
  writing.load('Bold\nPlain',{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Bold',marks:[{type:'bold'}]}]},{type:'paragraph',content:[{type:'text',text:'Plain'}]}]});
  writing.editor.commands.selectAll();document.getElementById('btn-link')!.click();
  expect((document.getElementById('link-text') as HTMLTextAreaElement).value).toBe('Bold\nPlain');
  (document.getElementById('link-url') as HTMLInputElement).value='https://example.com';
  document.getElementById('link-form')!.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
  expect(writing.json.content).toHaveLength(2);expect(writing.text).toBe('Bold\nPlain');
  expect(writing.json.content![0]!.content![0]!.marks?.map(m=>m.type)).toContain('bold');
  expect(writing.json.content![1]!.content![0]!.marks?.map(m=>m.type)).toEqual(['link']);
});
