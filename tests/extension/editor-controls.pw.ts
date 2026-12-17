import { chromium, expect, test, type TestInfo } from '@playwright/test';
import path from 'node:path';

async function start(info: TestInfo) {
  const extensionPath=path.resolve(process.env.INKWELL_EXTENSION_PATH || '.output/chrome-mv3');
  const context=await chromium.launchPersistentContext(info.outputPath('profile'),{
    headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:'chromium'}),
    viewport:{width:1440,height:960},args:[`--disable-extensions-except=${extensionPath}`,`--load-extension=${extensionPath}`],
  });
  const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const base=`chrome-extension://${new URL(worker.url()).host}`;
  const page=await context.newPage();await page.goto(base+'/options.html');
  await page.locator('#data-consent').check();await page.locator('button[type=submit]').click();
  await expect(page.locator('#save-result')).toContainText('Offline');
  await page.goto(base+'/dashboard.html');await page.locator('#btn-new-doc-hub').click();
  return {context,page,base,editor:page.getByRole('textbox',{name:'Document editor',exact:true})};
}

test('quotes, italic and toolbar undo/redo survive automatic saves and reloads',async({},info)=>{
  const {context,page,editor}=await start(info);
  try {
    await page.locator('#editor-title').fill('A quotation worth keeping');
    await editor.fill('A little curiosity goes a long way.');await editor.press('ControlOrMeta+a');
    await page.locator('#btn-italic').click();await page.locator('#btn-quote').click();
    await expect(editor.locator('blockquote em')).toHaveText('A little curiosity goes a long way.');
    await expect(page.locator('#btn-quote')).toHaveAttribute('aria-pressed','true');
    await expect(page.locator('#save-status')).toHaveText('Saved');
    await page.reload();await page.getByRole('button',{name:'A quotation worth keeping',exact:true}).click();
    await expect(editor.locator('blockquote em')).toHaveText('A little curiosity goes a long way.');
    await editor.click();await page.locator('#btn-quote').click();await expect(editor.locator('blockquote')).toHaveCount(0);
    await page.locator('.formatting-bar #btn-undo').click();await expect(editor.locator('blockquote')).toHaveCount(1);
    await page.locator('#btn-redo').click();await expect(editor.locator('blockquote')).toHaveCount(0);
    await expect(page.locator('#save-status')).toHaveText('Saved');
    await page.reload();await page.getByRole('button',{name:'A quotation worth keeping',exact:true}).click();
    await expect(editor.locator('blockquote')).toHaveCount(0);await expect(editor.locator('em')).toHaveText('A little curiosity goes a long way.');
  } finally {await context.close();}
});

test('link dialog preserves selection and formatting, rejects unsafe URLs, edits and removes links',async({},info)=>{
  const {context,page,editor}=await start(info);
  try {
    await page.locator('#editor-title').fill('Links to explore');await editor.fill('A useful link');await editor.press('ControlOrMeta+a');
    await page.locator('#btn-bold').click();await editor.press('ControlOrMeta+k');
    const dialog=page.getByRole('dialog',{name:'Link',exact:true});await expect(dialog).toBeVisible();
    await expect(page.locator('#link-text')).toHaveValue('A useful link');await expect(page.locator('#link-url')).toBeFocused();
    await page.locator('#link-url').fill('javascript:alert(1)');await page.locator('#link-url').press('Enter');
    await expect(page.locator('#link-status')).toContainText('complete');await expect(editor.locator('a')).toHaveCount(0);
    await page.locator('#link-text').fill('Read the notes');await page.locator('#link-url').fill('https://example.com/notes');
    await page.screenshot({path:info.outputPath('link-dialog.png'),animations:'disabled'});
    await page.locator('#btn-apply-link').click();await expect(dialog).not.toBeVisible();
    await expect(editor.locator('strong a, a strong')).toHaveText('Read the notes');
    await expect(editor.locator('a')).toHaveAttribute('href','https://example.com/notes');
    await page.locator('#btn-undo').click();await expect(editor).toHaveText('A useful link');await expect(editor.locator('a')).toHaveCount(0);
    await page.locator('#btn-redo').click();await expect(editor.locator('a')).toHaveText('Read the notes');
    await editor.locator('a').click();await page.locator('#btn-link').click();
    await expect(page.locator('#link-text')).toHaveValue('Read the notes');await expect(page.locator('#link-url')).toHaveValue('https://example.com/notes');
    await page.locator('#link-url').fill('https://example.com/revised');await page.locator('#link-url').press('Enter');
    await expect(editor.locator('a')).toHaveAttribute('href','https://example.com/revised');
    await expect(page.locator('#save-status')).toHaveText('Saved');await page.reload();
    await page.getByRole('button',{name:'Links to explore',exact:true}).click();await expect(editor.locator('a')).toHaveAttribute('href','https://example.com/revised');
    await editor.locator('a').click();await page.locator('#btn-link').click();await page.locator('#btn-remove-link').click();
    await expect(editor.locator('a')).toHaveCount(0);await expect(editor.locator('strong')).toHaveText('Read the notes');
    await page.locator('#btn-undo').click();await expect(editor.locator('a')).toHaveCount(1);
    await page.locator('#btn-link').click();await page.locator('#link-text').fill('Cancelled change');await page.locator('#link-text').press('Escape');
    await expect(dialog).not.toBeVisible();await expect(editor).toHaveText('Read the notes');
  } finally {await context.close();}
});

test('suggestions lead with the reason; link dialog fits narrow screens and traps keyboard focus',async({},info)=>{
  const {context,page,editor}=await start(info);
  try {
    await page.locator('#editor-title').fill('A clearer first draft');await editor.fill('I will recieve the parcel tomorrow.');
    const card=page.locator('.suggestion-card').filter({hasText:'receive'});await expect(card).toBeVisible();
    const reason=card.locator('strong.suggestion-explanation');await expect(reason).not.toBeEmpty();
    expect((await reason.boundingBox())!.y).toBeLessThan((await card.locator('.suggestion-original').boundingBox())!.y);
    await page.screenshot({path:info.outputPath('suggestions.png'),animations:'disabled'});
    await page.setViewportSize({width:390,height:844});if(await page.locator('#btn-close-review').isVisible())await page.locator('#btn-close-review').click();
    await editor.click();await editor.press('ControlOrMeta+End');await editor.press('ControlOrMeta+k');
    await expect(page.locator('#link-text')).toHaveValue('');
    const modal=page.locator('#link-bar');await expect(modal).toBeInViewport();
    for(let n=0;n<8;n++){await page.keyboard.press('Tab');expect(await modal.evaluate(el=>el.contains(document.activeElement))).toBe(true);}
    await page.screenshot({path:info.outputPath('link-dialog-narrow.png'),animations:'disabled'});
    await page.locator('#link-text').fill('Contact');await page.locator('#link-url').fill('mailto:hello@example.com');await page.locator('#btn-apply-link').click();
    await expect(editor.locator('a')).toHaveText('Contact');await expect(editor).toContainText('I will recieve the parcel tomorrow.');
  } finally {await context.close();}
});

test('installed PDF export opens a branded print view with a locally embedded logo',async({},info)=>{
  const {context,page,editor}=await start(info);
  try {
    // Keep the print preview inspectable without opening the operating system dialog.
    await context.addInitScript(()=>{window.print=()=>{};});
    await page.locator('#editor-title').fill('Made with Inkwell');await editor.fill('My words, with a quiet signature.');
    await page.locator('#btn-export').click();const opened=context.waitForEvent('page');await page.locator('[data-format=pdf]').click();
    const print=await opened;await print.waitForLoadState('load');
    await expect(print.locator('.export-signature')).toHaveText('Made with Inkwell');
    expect(await print.locator('.export-signature img').evaluate((el:HTMLImageElement)=>el.complete && el.naturalWidth>0)).toBe(true);
    await print.pdf({path:info.outputPath('installed-export.pdf'),preferCSSPageSize:true,displayHeaderFooter:false});
  } finally {await context.close();}
});
