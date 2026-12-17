import { chromium, expect, test, type BrowserContext, type Worker, type Page } from '@playwright/test';
import path from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
const extensionPath=path.resolve(process.env.INKWELL_EXTENSION_PATH?.trim() || '.output/chrome-mv3');
let context:BrowserContext;let worker:Worker;let base:string;
// Huge editor snapshots can truncate Playwright trace streams during context teardown.
// Keep real assertions, failure screenshots and standalone timing/download artifacts.
test.use({trace:'off'});
test.beforeEach(async({},info)=>{
 context=await chromium.launchPersistentContext(info.outputPath('profile'),{...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:'chromium'}),headless:true,args:[`--disable-extensions-except=${extensionPath}`,`--load-extension=${extensionPath}`],viewport:{width:1440,height:960},acceptDownloads:true});
 worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');base=`chrome-extension://${new URL(worker.url()).host}`;
 const options=await context.newPage();await options.goto(base+'/options.html');await options.locator('#data-consent').check();await options.locator('button[type=submit]').click();await expect(options.locator('#save-result')).toContainText('Offline');await options.close();
});
test.afterEach(async()=>{await context?.close();});
async function dashboard(){const page=await context.newPage();await page.goto(base+'/dashboard.html');return page;}
async function seed(title:string,content:string,editorJson?:unknown){return worker.evaluate(async({title,content,editorJson})=>{
 const id=crypto.randomUUID(),now=Date.now();const doc={id,title,content,createdAt:now,updatedAt:now,inTrash:false,...(editorJson?{schemaVersion:2,revision:0,editorJson}:{})};
 const {inkwell_documents_metadata:index=[]}=await chrome.storage.local.get('inkwell_documents_metadata');await chrome.storage.local.set({['doc_content_'+id]:doc,inkwell_documents_metadata:[...index,{id,title,snippet:content.slice(0,100),createdAt:now,updatedAt:now,inTrash:false}]});return doc;
 },{title,content,editorJson});}
async function all(){return worker.evaluate(async()=>await chrome.storage.local.get(null));}
async function open(page:Page,title:string){await page.locator('#document-list').getByText(title,{exact:true}).click();return page.getByRole('textbox',{name:'Document editor',exact:true});}
async function failSaves(page:Page){await page.evaluate(()=>{const send=chrome.runtime.sendMessage.bind(chrome.runtime);chrome.runtime.sendMessage=((message:any,...args:any[])=>message?.t==='documentWrite'?Promise.resolve({ok:false,error:'Disposable storage failure.'}):(send as any)(message,...args)) as typeof chrome.runtime.sendMessage;});}

for(const [label,text] of [['plain','A simple historic draft.'],['CRLF','First line.\r\nSecond line.\rThird line.'],['Markdown literal','# Literal heading\n\n**Keep these stars** and [literal](https://example.com).']]){
 test(`legacy ${label} loads literally and migration retains the original`,async()=>{
 const doc=await seed(`Legacy ${label}`,text!);const page=await dashboard();const editor=await open(page,doc.title);
 await expect(editor).toBeVisible();expect(await editor.locator('h1,strong,a').count()).toBe(0);
 expect(await editor.evaluate(el=>el.textContent)).toBe(text!.split('\n').join(''));
 await page.locator('#editor-title').fill(`Migrated ${label}`);await expect(page.locator('#save-status')).toHaveText('Saved');
 await expect.poll(async()=> (await all())['doc_content_'+doc.id]?.title).toBe(`Migrated ${label}`);
 const state=await all();expect(state['inkwell_original_'+doc.id]).toEqual(doc);expect(state['doc_content_'+doc.id].editorJson).toBeTruthy();
 });
}

test('revisionless old journal becomes a recovery copy and never overwrites its document',async()=>{
 const original=await seed('Journal original','The saved document is newer.');const page=await dashboard();
 await page.evaluate(({id})=>localStorage.setItem('inkwell_draft_'+id,JSON.stringify({title:'Journal original',content:'The older unsaved journal.'})),original);
 await page.reload();await page.getByRole('button',{name:'Recover unsaved drafts',exact:true}).click();
 await expect.poll(async()=>Object.entries(await all()).filter(([key])=>key.startsWith('doc_content_')).length).toBe(2);
 const state=await all();expect(state['doc_content_'+original.id]).toEqual(original);expect(Object.entries(state).filter(([key])=>key.startsWith('doc_content_')).map(([,doc])=>doc.content)).toContain('The older unsaved journal.');
 expect(await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.startsWith('inkwell_draft_')))).toEqual([]);
});

test('oversized legacy draft refuses the editor and downloads every original character',async({},info)=>{
 const text='The garden is quiet.\r\n'.repeat(20000);const doc=await seed('Large archive',text);const page=await dashboard();await open(page,doc.title);
 await expect(page.getByRole('textbox',{name:'Document editor',exact:true})).not.toBeVisible();await expect(page.locator('#import-status')).toContainText('400,000-character editor limit');
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Download complete text'}).click();const download=await pending;const filename=info.outputPath('complete-archive.txt');await download.saveAs(filename);
 expect(await readFile(filename,'utf8')).toBe(text);expect((await all())['doc_content_'+doc.id]).toEqual(doc);
});

test('opener child loads only with extension APIs, otherwise fails closed',async({},info)=>{
 const doc=await seed('Two tabs','Saved original.');const first=await dashboard();await open(first,doc.title);
 const firstSession=await first.evaluate(()=>sessionStorage.getItem('inkwell_journal_session'));
 const opened=context.waitForEvent('page');await first.evaluate(()=>window.open('dashboard.html','_blank'));const second=await opened;const errors:string[]=[];second.on('pageerror',error=>errors.push(error.message));second.on('console',message=>{if(message.type()==='error')errors.push(message.text());});await second.waitForURL(base+'/dashboard.html');await second.waitForLoadState('load');await info.attach('opener-errors.json',{body:JSON.stringify(errors),contentType:'application/json'});await info.attach('opener-state.json',{body:JSON.stringify(await second.evaluate(async()=>({url:location.href,storage:typeof chrome.storage,runtime:typeof chrome.runtime,session:sessionStorage.getItem('inkwell_journal_session'),settings:chrome.storage?await chrome.storage.local.get('settings'):null})),null,2),contentType:'application/json'});if(await second.evaluate(()=>!!chrome.storage && !!chrome.runtime)){await expect(second.locator('#document-list')).toBeVisible();await expect(second.locator('#setup-required')).not.toBeVisible();}else{await expect(second.locator('#setup-required')).toBeVisible();await expect(second.locator('#document-list')).not.toBeVisible();}expect((await all())['doc_content_'+doc.id]).toEqual(doc);
});

test('Chrome Duplicate tab produces independent failed-save journals',async({},info)=>{
 const doc=await seed('Two tabs','Saved original.');const first=await dashboard();await open(first,doc.title);
 const firstSession=await first.evaluate(()=>sessionStorage.getItem('inkwell_journal_session'));
 const tabId=await first.evaluate(async()=>{const tab=await chrome.tabs.getCurrent();if(tab?.id===undefined)throw new Error('Dashboard tab missing');return tab.id;});const opened=context.waitForEvent('page');await worker.evaluate(async id=>{await chrome.tabs.duplicate(id);},tabId);const second=await opened;await second.waitForURL(base+'/dashboard.html');await second.waitForLoadState('load');await open(second,doc.title);
 const secondSession=await second.evaluate(()=>sessionStorage.getItem('inkwell_journal_session'));expect(secondSession).toBeTruthy();expect(secondSession).not.toBe(firstSession);
 await failSaves(first);await failSaves(second);await first.getByRole('textbox',{name:'Document editor',exact:true}).fill('First tab unsaved words.');await second.getByRole('textbox',{name:'Document editor',exact:true}).fill('Second tab unsaved words.');
 await expect(first.locator('#save-status')).toContainText('Couldn’t save');await expect(second.locator('#save-status')).toContainText('Couldn’t save');
 const journals=await first.evaluate(()=>Object.entries(localStorage).filter(([key])=>key.startsWith('inkwell_draft_')).map(([key,value])=>({key,...JSON.parse(value)})));
 expect(journals).toHaveLength(2);expect(journals.map(item=>item.content).sort()).toEqual(['First tab unsaved words.','Second tab unsaved words.']);expect(new Set(journals.map(item=>item.key)).size).toBe(2);expect((await all())['doc_content_'+doc.id]).toEqual(doc);
});

for(const format of ['docx','md'])test(`formatted ${format} downloads and reimports supported structure`,async({},info)=>{
 const rich={type:'doc',content:[{type:'heading',attrs:{level:2},content:[{type:'text',text:'A garden report'}]},{type:'paragraph',content:[{type:'text',text:'Bright flowers',marks:[{type:'bold'},{type:'italic'}]}]},{type:'bulletList',content:[{type:'listItem',content:[{type:'paragraph',content:[{type:'text',text:'Water the plants.'}]}]},{type:'listItem',content:[{type:'paragraph',content:[{type:'text',text:'Enjoy the garden.'}]}]}]}]};
 const text='A garden report\nBright flowers\nWater the plants.\nEnjoy the garden.';const doc=await seed('Roundtrip',text,rich);const page=await dashboard();await open(page,doc.title);await page.locator('#btn-export').click();
 const pending=page.waitForEvent('download');await page.locator(`[data-format=${format}]`).click();const download=await pending;const filename=info.outputPath(`roundtrip.${format}`);await download.saveAs(filename);
 await page.locator('#btn-back-to-docs').click();await page.locator('#import-file-input').setInputFiles(filename);
 const editor=page.getByRole('textbox',{name:'Document editor',exact:true});await expect(editor.locator('h2')).toHaveText('A garden report');await expect(editor.locator('strong')).toHaveText('Bright flowers');await expect(editor.locator('em')).toHaveText('Bright flowers');await expect(editor.locator('ul > li')).toHaveCount(2);
 await expect.poll(async()=>Object.entries(await all()).filter(([key])=>key.startsWith('doc_content_')).length).toBe(2);
 const imported=Object.entries(await all()).filter(([key])=>key.startsWith('doc_content_')).map(([,record])=>record).find(record=>record.id!==doc.id);expect(imported.content).toBe(text);expect(imported.editorJson).toBeTruthy();
 await info.attach(`formatted-${format}`,{path:filename,contentType:format==='md'?'text/markdown':'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
});

for(const size of ['10000-words','400000-characters'])test(`typing and complete offline checks at ${size}`,async({},info)=>{
 test.setTimeout(180000);let network=0;context.on('request',request=>{if(/^https?:/.test(request.url()))network++;});
 const sentence='The garden looks calm and the flowers smell very sweet. ';let text=size==='10000-words'?Array.from({length:10000},(_,i)=>sentence.trim().split(' ')[i%sentence.trim().split(' ').length]).join(' '):sentence.repeat(Math.ceil(400000/sentence.length)).slice(0,399999)+'.';
 const page=await dashboard();await page.locator('#btn-new-doc-hub').click();const editor=page.getByRole('textbox',{name:'Document editor',exact:true});
 const started=Date.now();await editor.fill(text);const inserted=Date.now();
 // A real keyboard mutation follows bulk entry while retaining exactly the boundary size.
 await editor.press('ControlOrMeta+End');await editor.press('Backspace');await editor.press('.');const typed=Date.now();
 const pulse=page.locator('#writing-pulse');let continuations=0;
 while(true){await expect(pulse).toHaveAttribute('data-state',/^(clear|review|partial|error)$/,{timeout:120000});const state=await pulse.getAttribute('data-state');
  if(state==='partial' && await page.locator('#btn-check-now').textContent()==='Continue check'){continuations++;await page.locator('#btn-check-now').click();continue;}
  expect(state).not.toBe('partial');expect(state).not.toBe('error');break;
 }
 const complete=Date.now();await expect(page.locator('#save-status')).toHaveText('Saved');await expect(page.locator('#check-provenance')).toBeVisible();
 expect(await page.locator('#editor-textarea').inputValue()).toHaveLength(text.length);await expect(page.locator('.checker-partial-title')).toHaveCount(0);
 if(await pulse.getAttribute('data-state')==='clear')await expect(pulse).toHaveText('Offline check complete');expect(network).toBe(0);
 const timing=JSON.stringify({size,characters:text.length,words:text.split(/\s+/).filter(Boolean).length,bulkEntryMs:inserted-started,keyboardEditMs:typed-inserted,completeCheckAfterTypingMs:complete-typed,totalMs:complete-started,continuations,state:await pulse.getAttribute('data-state'),providerRequests:network},null,2);const timingPath=info.outputPath('offline-timing.json');await writeFile(timingPath,timing,'utf8');await info.attach('offline-timing.json',{path:timingPath,contentType:'application/json'});console.log(timing);
});
