// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest';
import { documentText, plainDocument, validateEditorDocument } from '../lib/editor/document';
import { createDocument, updateDocument, getDocument, DocumentConflictError, registerDocumentWriter } from '../lib/storage/documents';
import { collectBackup, restoreBackup } from '../lib/storage/backup';
import { buildDocx } from '../lib/export/docx';
import { extractDocxDocument } from '../lib/import/docx';
import { CURRENT_DATA_CONSENT_VERSION, DEFAULT_SETTINGS } from '../lib/settings/schema';
const state=vi.hoisted(()=>({settings:{} as any,saved:vi.fn()}));
vi.mock('../lib/settings/store',()=>({loadSettings:async()=>state.settings,saveSettings:async(value:unknown)=>state.saved(value)}));
let stored:Record<string,any>;let listener:any;
const set=vi.fn(async(values:Record<string,unknown>)=>{Object.assign(stored,values);});
beforeEach(()=>{
 stored={};set.mockClear();state.saved.mockClear();localStorage.clear();state.settings={...DEFAULT_SETTINGS,dataConsentVersion: CURRENT_DATA_CONSENT_VERSION};
 vi.stubGlobal('chrome',{storage:{local:{get:async(key:string|null)=>key===null?{...stored}:{[key]:stored[key]},set,remove:async()=>{}}},runtime:{id:'test',getURL:(path:string)=>`chrome-extension://test/${path}`,onMessage:{addListener:(fn:any)=>listener=fn}}});
});
it('retains literal UTF16 projection including empty paragraphs and CRLF',()=>{
 for(const text of ['', 'a\r\nb\r😀\n','\n\n'])expect(documentText(validateEditorDocument(plainDocument(text)))).toBe(text);
});
it('rejects invalid ProseMirror structures before persistence',()=>{
 for(const node of [{type:'doc',content:[]},{type:'doc',content:[{type:'bulletList'}]},{type:'doc',content:[{type:'bulletList',content:[{type:'listItem',content:[{type:'blockquote',content:[{type:'paragraph'}]}]}]}]},{type:'doc',content:[{type:'paragraph',text:'hidden'}]},{type:'doc',content:[{type:'heading',attrs:{level:4}}]},{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'x',content:[]}]}]}])expect(()=>validateEditorDocument(node)).toThrow();
});
it('rejects mismatched conflict edits without writes, then preserves formatted recovery',async()=>{
 const original=await createDocument('Draft','first');await updateDocument(original.id,{content:'latest',expectedRevision:0});set.mockClear();
 await expect(updateDocument(original.id,{content:'lie',editorJson:plainDocument('other'),expectedRevision:0})).rejects.toThrow();expect(set).not.toHaveBeenCalled();
 const rich={type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'recovered',marks:[{type:'bold'}]}]}]};
 try{await updateDocument(original.id,{content:'recovered',editorJson:rich,expectedRevision:0});throw new Error('No conflict');}catch(error){expect(error).toBeInstanceOf(DocumentConflictError);const conflict=error as DocumentConflictError;expect(conflict.revision).toBe(0);expect((await getDocument(conflict.recoveryId))?.editorJson).toEqual(rich);}
 expect((await getDocument(original.id))?.content).toBe('latest');expect(set).toHaveBeenCalledTimes(1);
});
it('keeps historical large plain documents readable',async()=>{const doc=await createDocument('Long','x'.repeat(400001));expect((await getDocument(doc.id))?.content.length).toBe(400001);});
it('accepts a backup at 50 MiB and rejects anything larger before reading or writing', async () => {
  const backup = await collectBackup();
  const file = new File([JSON.stringify(backup)], 'backup.json');
  const text = vi.spyOn(file, 'text');
  const limit = 50 * 1024 * 1024;
  const size = vi.spyOn(file, 'size', 'get').mockReturnValue(limit + 1);
  await expect(restoreBackup(file)).rejects.toThrow('50 MiB');
  expect(text).not.toHaveBeenCalled();
  expect(set).not.toHaveBeenCalled();
  expect(state.saved).not.toHaveBeenCalled();
  size.mockReturnValue(limit);
  await expect(restoreBackup(file)).resolves.toBe(0);
  expect(text).toHaveBeenCalledOnce();
});
it('prevalidates the entire backup and preserves current routing and disabled sites',async()=>{
 const doc=await createDocument('Draft','hello');const preferences={...DEFAULT_SETTINGS,disabledSites:['imported.example'],cloudAllowedSites:['bad.example']};
 const file=(documents:any[])=>({size:100,text:async()=>JSON.stringify({format:'inkwell-backup',version:1,documents,preferences})}) as File;
 set.mockClear();await expect(restoreBackup(file([doc,{...doc,content:'mismatch'}]))).rejects.toThrow('Nothing was restored');expect(set).not.toHaveBeenCalled();
 state.settings={...DEFAULT_SETTINGS,disabledSites:['current.example'],pauseUntil:0,dataConsentVersion: CURRENT_DATA_CONSENT_VERSION};
 await restoreBackup(file([doc]));expect(state.saved.mock.calls[0]![0]).toMatchObject({disabledSites:['current.example','imported.example'],pauseUntil:0,dataConsentVersion: CURRENT_DATA_CONSENT_VERSION,provider:DEFAULT_SETTINGS.provider});
});
it('backs up every original and journal and restores them as new copies',async()=>{
 const doc=await createDocument('Draft','hello');stored['inkwell_original_one']=doc;stored['inkwell_original_two']=doc;stored.apiKey='secret';
 localStorage.setItem('inkwell_draft_example_session',JSON.stringify({title:'Unsaved',content:'local',editorJson:plainDocument('local'),expectedRevision:3}));
 const backup=await collectBackup();expect(backup.originals).toHaveLength(2);expect(backup.drafts).toHaveLength(1);expect(JSON.stringify(backup)).not.toContain('secret');
 const count=await restoreBackup({size:100,text:async()=>JSON.stringify(backup)} as File);expect(count).toBe(4);
});
it('checks exact dashboard sender, consent, request bounds and structured conflict responses',async()=>{
 registerDocumentWriter();const respond=vi.fn();listener({t:'documentWrite',op:'create',args:{title:'x',content:'x'}},{id:'test',url:'chrome-extension://test/evil.html'},respond);expect(respond).toHaveBeenCalledWith(expect.objectContaining({ok:false}));
 respond.mockClear();listener({t:'documentWrite',op:'create',args:{title:'x',content:'x'.repeat(400001)}},{id:'test',url:'chrome-extension://test/dashboard.html'},respond);expect(respond).toHaveBeenCalledWith(expect.objectContaining({ok:false}));
 state.settings.dataConsentVersion=0;respond.mockClear();listener({t:'documentWrite',op:'create',args:{title:'x',content:'x'}},{id:'test',url:'chrome-extension://test/dashboard.html'},respond);await vi.waitFor(()=>expect(respond).toHaveBeenCalledWith(expect.objectContaining({ok:false,error:expect.stringContaining('privacy')})));
});
it('roundtrips list continuations, starts, nested lists, marks and safe links',async()=>{
 const p=(text:string)=>({type:'paragraph',content:[{type:'text',text,marks:[{type:'bold'},{type:'italic'},{type:'underline'},{type:'link',attrs:{href:'https://example.com'}}]}]});
 const rich={type:'doc',content:[{type:'heading',attrs:{level:2},content:[{type:'text',text:'Title'}]},{type:'orderedList',attrs:{start:4},content:[{type:'listItem',content:[p('one'),p('continuation'),{type:'bulletList',content:[{type:'listItem',content:[p('nested')]}]},p('after nested')]},{type:'listItem',content:[p('two')]}]},{type:'blockquote',content:[p('quote')]}]};
 const zip=buildDocx(documentText(rich),undefined,rich);const result=await extractDocxDocument(zip.buffer as ArrayBuffer);expect(result).toEqual(rich);
});

it('returns recovery identity across the writer response and keeps metadata small',async()=>{
 const doc=await createDocument('Draft','initial');await updateDocument(doc.id,{content:'other',expectedRevision:0});registerDocumentWriter();const respond=vi.fn();
 listener({t:'documentWrite',op:'update',args:{id:doc.id,updates:{content:'recovered',expectedRevision:0}}},{id:'test',url:'chrome-extension://test/dashboard.html?view=all'},respond);
 await vi.waitFor(()=>expect(respond).toHaveBeenCalledWith(expect.objectContaining({ok:false,recoveryId:expect.any(String),revision:0})));
 expect(stored.inkwell_documents_metadata.every((item:any)=>item.content===undefined && item.editorJson===undefined)).toBe(true);
});
it('validates recovery records before any restore writes',async()=>{
 const doc=await createDocument('Draft','good');const backup=await collectBackup();set.mockClear();
 for(const extra of [{originals:[{key:'original',document:{...doc,content:'bad'}}]},{drafts:[{key:'draft',draft:{title:'draft',content:'bad',editorJson:plainDocument('different')}}]}]){
 await expect(restoreBackup({size:100,text:async()=>JSON.stringify({...backup,...extra})} as File)).rejects.toThrow('Nothing was restored');expect(set).not.toHaveBeenCalled();}
});
it('keeps duplicate legacy originals instead of overwriting the earlier snapshot',async()=>{
 const doc=await createDocument('Legacy','a\r\nb');delete stored['doc_content_'+doc.id].schemaVersion;delete stored['doc_content_'+doc.id].editorJson;
 stored['inkwell_original_'+doc.id]={...doc,title:'Earlier original'};
 await updateDocument(doc.id,{title:'New title'});expect(Object.keys(stored).filter(key=>key.startsWith('inkwell_original_'))).toHaveLength(2);
 expect((await collectBackup()).originals.map(item=>item.document.content)).toEqual(['a\r\nb','a\r\nb']);
});

it('restores oversized historical plain documents via the consent-gated backup RPC only',async()=>{
 const doc=await createDocument('Historical','x'.repeat(400001));registerDocumentWriter();const respond=vi.fn();
 listener({t:'documentWrite',op:'restoreCopy',args:{document:doc}},{id:'test',url:'chrome-extension://test/dashboard.html'},respond);
 await vi.waitFor(()=>expect(respond).toHaveBeenCalledWith(expect.objectContaining({ok:true,value:expect.objectContaining({content:doc.content,revision:0})})));
 const copy=respond.mock.calls[0]![0].value;expect(copy.id).not.toBe(doc.id);expect(copy.editorJson).toBeUndefined();
 respond.mockClear();listener({t:'documentWrite',op:'update',args:{id:copy.id,updates:{content:doc.content}}},{id:'test',url:'chrome-extension://test/dashboard.html'},respond);expect(respond).toHaveBeenCalledWith(expect.objectContaining({ok:false}));
 state.settings.dataConsentVersion=0;respond.mockClear();listener({t:'documentWrite',op:'restoreCopy',args:{document:doc}},{id:'test',url:'chrome-extension://test/dashboard.html'},respond);await vi.waitFor(()=>expect(respond).toHaveBeenCalledWith(expect.objectContaining({ok:false})));
});
