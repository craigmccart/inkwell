import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';
import path from 'node:path';
import { createServer } from 'node:http';

const extensionPath=path.resolve(process.env.INKWELL_EXTENSION_PATH?.trim() || '.output/chrome-mv3');
let context:BrowserContext;let worker:Worker;let base:string;
test.beforeEach(async({},info)=>{
  context=await chromium.launchPersistentContext(info.outputPath('profile'),{...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:'chromium'}),headless:true,args:[`--disable-extensions-except=${extensionPath}`,`--load-extension=${extensionPath}`],viewport:{width:1440,height:960}});
  worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');base=`chrome-extension://${new URL(worker.url()).host}`;
});
test.afterEach(async()=>{await context?.close();});
async function consent(){const options=await context.newPage();await options.goto(base+'/options.html');await options.locator('#data-consent').check();await options.locator('button[type=submit]').click();await expect(options.locator('#save-result')).toContainText('Offline');await options.close();}
async function workspace(){const page=await context.newPage();await page.goto(base+'/dashboard.html');await page.locator('#btn-new-doc-hub').click();return page;}
async function docs(){return worker.evaluate(async()=>Object.entries(await chrome.storage.local.get(null)).filter(([key])=>key.startsWith('doc_content_')).map(([,doc])=>doc));}

test('fresh offline workspace checks, formats, saves, reloads and undoes without network',async()=>{
  let providerRequests=0;context.on('request',request=>{if(/^https?:/.test(request.url()))providerRequests++;});await consent();
  const page=await workspace();const editor=page.getByRole('textbox',{name:'Document editor',exact:true});
  await editor.fill('I will recieve the parcel tomorrow.');
  await expect(page.locator('.suggestion-card')).toContainText('receive');
  await page.locator('.btn-accept-suggestion').click();await expect(editor).toHaveText('I will receive the parcel tomorrow.');
  await page.locator('#btn-undo').click();await expect(editor).toHaveText('I will recieve the parcel tomorrow.');
  await editor.press('ControlOrMeta+a');await page.locator('#btn-bold').click();await page.locator('#btn-underline').click();
  await expect(editor.locator('strong')).toHaveText('I will recieve the parcel tomorrow.');await expect(editor.locator('u')).toHaveText('I will recieve the parcel tomorrow.');
  await expect(page.locator('#save-status')).toHaveText('Saved');
  const saved=await docs();expect(saved[0].content).toBe('I will recieve the parcel tomorrow.');expect(saved[0].editorJson).toBeTruthy();
  await page.reload();await page.locator('#document-list').getByText('Untitled Document',{exact:true}).click();await expect(editor.locator('strong')).toHaveText('I will recieve the parcel tomorrow.');
  expect(providerRequests).toBe(0);
});

test('underlines select review cards across filters and narrow layouts; dictionary survives reload',async({},info)=>{
  await consent();const page=await workspace();const editor=page.getByRole('textbox',{name:'Document editor',exact:true});
  await page.locator('#editor-title').fill('A clearer first draft');
  await editor.fill('So, i was walking with ollama. I will recieve the parcel tomorrow.');
  const pronoun=page.locator('.suggestion-card').filter({hasText:'Capitalise the personal pronoun'});
  await expect(pronoun).toBeVisible();
  const id=await pronoun.getAttribute('data-id');
  await page.locator('[data-filter=spelling]').click();
  await page.locator(`[data-issue-id="${id}"]`).click();
  await expect(pronoun).toHaveClass(/highlighted/);
  await expect(pronoun).toHaveAttribute('aria-current','true');
  await expect(page.locator('[data-filter=all]')).toHaveAttribute('aria-selected','true');
  await page.locator('[data-review=goals]').click();
  await page.locator(`[data-issue-id="${id}"]`).click();
  await expect(page.locator('[data-review=suggestions]')).toHaveAttribute('aria-selected','true');
  await expect(editor).toHaveText('So, i was walking with ollama. I will recieve the parcel tomorrow.');
  await pronoun.locator('.btn-locate-suggestion').click();
  await expect.poll(()=>page.evaluate(()=>window.getSelection()?.toString())).toBe('i');
  await page.screenshot({path:info.outputPath('workspace-desktop.png'),animations:'disabled'});
  await page.setViewportSize({width:900,height:800});
  await page.locator('#btn-close-review').click();
  await page.locator(`[data-issue-id="${id}"]`).click();
  await expect(pronoun).toBeVisible();await expect(page.locator('#btn-review-toggle')).toHaveAttribute('aria-expanded','true');
  await expect(pronoun.locator('.btn-accept-suggestion')).toBeInViewport();
  await page.screenshot({path:info.outputPath('workspace-narrow.png'),animations:'disabled'});
  await page.locator('#btn-close-review').click();await page.setViewportSize({width:1440,height:960});
  const word=page.locator('.suggestion-card').filter({has:page.locator('.suggestion-original del',{hasText:/^ollama$/})});
  await word.locator('.btn-add-dictionary').click();await expect(word).toHaveCount(0);
  await expect(page.locator('#save-status')).toHaveText('Saved');
  await page.reload();await page.locator('#document-list').getByText('A clearer first draft',{exact:true}).click();
  await expect(page.locator('.suggestion-card').filter({hasText:'receive'})).toBeVisible();await expect(word).toHaveCount(0);
  const stored=await worker.evaluate(async()=>(await chrome.storage.local.get('settings')).settings.personalDictionary);
  expect(stored).toContain('ollama');
  const popup=await context.newPage();await popup.goto(base+'/popup.html');await popup.setViewportSize({width:360,height:680});
  await expect(popup.locator('#toggle-global')).toBeChecked();
  await popup.screenshot({path:info.outputPath('popup.png'),animations:'disabled'});
});

test('reload recovers the last edit including formatting without waiting for a debounce',async()=>{
  await consent();const page=await workspace();const editor=page.getByRole('textbox',{name:'Document editor',exact:true});
  await editor.fill('This is my latest draft.');await editor.press('ControlOrMeta+a');await page.locator('#btn-bold').click();
  page.on('dialog',dialog=>dialog.accept());await page.reload();
  if(!await editor.isVisible())await page.getByText('Untitled Document',{exact:true}).first().click();
  await expect(editor).toHaveText('This is my latest draft.');await expect(editor.locator('strong')).toHaveText('This is my latest draft.');
});

test('stale tab saves a recovery copy instead of overwriting another tab',async()=>{
  await consent();const first=await workspace();const editor1=first.getByRole('textbox',{name:'Document editor',exact:true});
  await editor1.fill('Original draft.');await expect(first.locator('#save-status')).toHaveText('Saved');
  const second=await context.newPage();await second.goto(base+'/dashboard.html');await second.locator('#document-list').getByText('Untitled Document',{exact:true}).click();
  await editor1.fill('The first tab changed this.');await expect(first.locator('#save-status')).toHaveText('Saved');
  await second.getByRole('textbox',{name:'Document editor',exact:true}).fill('The second tab has different work.');
  await expect.poll(async()=> (await docs()).map(d=>d.content)).toEqual(expect.arrayContaining(['The first tab changed this.','The second tab has different work.']));
  await second.locator('#btn-back-to-docs').click();await expect(second.locator('#hub-heading')).toBeVisible();
  await second.locator('#document-list').getByText('Untitled Document',{exact:true}).click();
  await second.getByRole('textbox',{name:'Document editor',exact:true}).fill('A deliberate new edit to the original.');
  await expect.poll(async()=> (await docs()).map(d=>d.content)).toEqual(expect.arrayContaining(['A deliberate new edit to the original.','The second tab has different work.']));
});

test('saving failure keeps text editable, blocks navigation and allows retry',async()=>{
  await consent();const page=await workspace();const editor=page.getByRole('textbox',{name:'Document editor',exact:true});
  // Simulate the background persistence boundary failing, without touching user storage.
  await page.evaluate(()=>{const original=chrome.runtime.sendMessage.bind(chrome.runtime);(window as any).__restoreSend=()=>chrome.runtime.sendMessage=original;chrome.runtime.sendMessage=((message:any,...args:any[])=>message?.t==='documentWrite'?Promise.resolve({ok:false,error:'Storage is unavailable.'}):(original as any)(message,...args)) as typeof chrome.runtime.sendMessage;});
  await editor.fill('Keep this unsaved text.');await expect(page.locator('#save-status')).toContainText('Couldn’t save');
  await page.locator('#btn-back-to-docs').click();await expect(editor).toBeVisible();await expect(editor).toHaveText('Keep this unsaved text.');
  await page.evaluate(()=>(window as any).__restoreSend());await page.locator('#btn-retry-save').click();await expect(page.locator('#save-status')).toHaveText('Saved');
});

test('selected rewrite and tone use separate review results and discard stale responses',async()=>{
  await consent();
  const server=createServer(async(req,res)=>{
    if(req.url==='/api/status' || req.url==='/api/tags'){
      res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});
      res.end(JSON.stringify(req.url==='/api/status'?{cloud:{disabled:true}}:{models:[{name:'fixture',size:100}]}));
      return;
    }
    let body='';for await(const chunk of req)body+=chunk;
    const prompt=body;const result=prompt.includes('requested action: tone')?{label:'Friendly',explanation:'The wording is warm and direct.'}:{text:'A clearer sentence.'};
    const response=prompt.includes('writing assistant')?result:{issues:[]};
    res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});res.end(JSON.stringify({message:{content:JSON.stringify(response)}}));
  });await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    const address=server.address() as {port:number};await worker.evaluate(async url=>{const {settings}=await chrome.storage.local.get('settings');await chrome.storage.local.set({settings:{...settings,checkingMode:'ai-assisted',provider:{kind:'ollama',baseUrl:url,model:'fixture'}}});},`http://127.0.0.1:${address.port}`);
    const page=await workspace();const editor=page.getByRole('textbox',{name:'Document editor',exact:true});await editor.fill('A rather unclear sentence.');await editor.press('ControlOrMeta+a');
    await page.locator('#rewrite-panel summary').click();await page.locator('#btn-rewrite').click();await expect(page.locator('.rewrite-proposal')).toHaveText('A clearer sentence.');await expect(editor).toHaveText('A rather unclear sentence.');
    await page.locator('#assistance-result').getByRole('button',{name:'Apply',exact:true}).click();await expect(editor).toHaveText('A clearer sentence.');
    await page.locator('#btn-undo').click();await expect(editor).toHaveText('A rather unclear sentence.');
    await page.locator('[data-review=tone]').click();await page.locator('#btn-tone').click();await expect(page.locator('#tone-result')).toContainText('Estimated tone: Friendly');
    await editor.fill('An edited passage.');await expect(page.locator('#tone-result')).toBeEmpty();
  }finally{await new Promise<void>(resolve=>server.close(()=>resolve()));}
});

test('200% zoom preserves writing width and moves keyboard focus into the review panel',async()=>{
  await consent();const page=await workspace();const editor=page.getByRole('textbox',{name:'Document editor',exact:true});
  const tabId=await page.evaluate(async()=>{const tab=await chrome.tabs.getCurrent();if(!tab?.id)throw new Error('Dashboard tab is unavailable');return tab.id;});await page.evaluate(async id=>chrome.tabs.setZoom(id,2),tabId);
  await expect.poll(()=>page.evaluate(()=>innerWidth)).toBe(720);
  await editor.fill('A readable writing surface.');expect((await editor.boundingBox())!.width).toBeGreaterThan(400);
  await expect(page.locator('#suggestions-panel')).not.toBeVisible();await page.locator('#btn-review-toggle').focus();await page.keyboard.press('Enter');
  await expect(page.locator('#suggestions-panel')).toBeVisible();await expect(page.locator('#btn-close-review')).toBeFocused();
  await page.keyboard.press('Escape');await expect(page.locator('#btn-review-toggle')).toBeFocused();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('navigation also waits for edits typed while an earlier save is pending',async()=>{
  await consent();const page=await workspace();const editor=page.getByRole('textbox',{name:'Document editor',exact:true});
  await page.evaluate(()=>{const original=chrome.runtime.sendMessage.bind(chrome.runtime);let count=0;(window as any).__restoreSend=()=>chrome.runtime.sendMessage=original;chrome.runtime.sendMessage=(async(message:any,...args:any[])=>{if(message?.t==='documentWrite'){count++;if(count===1)await new Promise<void>(resolve=>(window as any).__releaseSave=resolve);if(count===2)return {ok:false,error:'Second save failed.'};}return (original as any)(message,...args);}) as typeof chrome.runtime.sendMessage;});
  await editor.fill('The first pending save.');await expect.poll(()=>page.evaluate(()=>typeof (window as any).__releaseSave)).toBe('function');
  await page.locator('#btn-back-to-docs').click();await editor.fill('New typing while navigation waits.');await page.evaluate(()=>(window as any).__releaseSave());
  await expect(page.locator('#save-status')).toContainText('Couldn’t save');await expect(editor).toBeVisible();await expect(editor).toHaveText('New typing while navigation waits.');
  await page.evaluate(()=>(window as any).__restoreSend());await page.locator('#btn-retry-save').click();await expect(page.locator('#save-status')).toHaveText('Saved');
});

test('dismissed edits stay dismissed after typing and disappear on document change', async () => {
  await consent();
  const page = await workspace();
  const editor = page.getByRole('textbox', { name: 'Document editor', exact: true });
  await editor.fill('I will recieve it.');
  await page.locator('.btn-dismiss-suggestion').click();
  await editor.press('Control+Home');
  await page.keyboard.type('Today ');
  await page.locator('#btn-check-now').click();
  await expect(page.locator('#writing-pulse')).toHaveText('Offline check complete');
  await expect(page.locator('.suggestion-card')).toHaveCount(0);
  await page.locator('#btn-back-to-docs').click();
  await page.locator('#btn-new-doc-hub').click();
  await editor.fill('Today I will recieve it.');
  await expect(page.locator('.suggestion-card')).toContainText('receive');
});
