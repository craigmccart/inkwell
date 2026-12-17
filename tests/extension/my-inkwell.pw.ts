import { chromium, expect, test } from '@playwright/test';
import path from 'node:path';

test('My Inkwell branding and popup follow the system theme without reloading', async ({}, info) => {
  const extensionPath=path.resolve(process.env.INKWELL_EXTENSION_PATH || '.output/chrome-mv3');
  const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const context=await chromium.launchPersistentContext(info.outputPath('profile'),{
    headless:true,...(executablePath?{executablePath}:{channel:'chromium'}),viewport:{width:1440,height:960},
    args:[`--disable-extensions-except=${extensionPath}`,`--load-extension=${extensionPath}`],
  });
  try {
    const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const base=`chrome-extension://${new URL(worker.url()).host}`;
    const options=await context.newPage();await options.goto(base+'/options.html');
    await options.locator('#data-consent').check();await options.locator('button[type=submit]').click();
    await expect(options.locator('#save-result')).toContainText('Offline');await options.close();
    const page=await context.newPage();await page.goto(base+'/dashboard.html');
    await expect(page).toHaveTitle('My Inkwell');
    for(const [title,text] of [
      ['Small things worth noticing','The first cup of tea. A good sentence. That idea you nearly forgot. Some things are worth writing down.'],
      ['A note for tomorrow','There is no need to find the perfect words on the first try. Start with what you mean. The rest can follow.'],
      ['The beginning of something','Every story starts somewhere. This one starts with a little curiosity, a fresh page and a few words of my own.'],
    ]){
      await page.locator('#btn-new-doc-hub').click();await page.locator('#editor-title').fill(title!);
      await page.getByRole('textbox',{name:'Document editor',exact:true}).fill(text!);
      await expect(page.locator('#save-status')).toHaveText('Saved');await page.locator('#btn-back-to-docs').click();
    }
    await page.evaluate(()=>document.fonts.ready);
    await expect(page.locator('.doc-card')).toHaveCount(3);
    await expect(page.locator('.sidebar-wordmark')).toHaveText('My Inkwell');
    expect(await page.evaluate(()=>document.fonts.check('800 24px Nunito'))).toBe(true);
    await page.screenshot({path:info.outputPath('my-inkwell.png'),animations:'disabled'});
    const cards=await page.locator('.doc-card').evaluateAll(items=>items.map(item=>{const r=item.getBoundingClientRect();return {left:r.left,right:r.right};}));
    expect(cards[1]!.left-cards[0]!.right).toBeGreaterThanOrEqual(16);
    await page.setViewportSize({width:390,height:844});
    await expect(page.locator('#btn-new-doc-hub')).toBeInViewport();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:info.outputPath('my-inkwell-narrow.png'),animations:'disabled'});
    await page.setViewportSize({width:1280,height:800});
    await page.locator('.doc-card-title').filter({hasText:'The beginning of something'}).click();
    await page.getByRole('textbox',{name:'Document editor',exact:true}).fill('Every story starts somewhere. This one starts with a little curiosity, a fresh page and a few words of my own.\n\nI would realy like to see where this idea takes me.');
    await expect(page.locator('.suggestion-card')).toContainText('really');
    await page.screenshot({path:info.outputPath('editor.png'),animations:'disabled'});

    await page.emulateMedia({colorScheme:'dark'});
    await page.screenshot({path:info.outputPath('editor-dark.png'),animations:'disabled'});
    await page.emulateMedia({colorScheme:'light'});
    const popup=await context.newPage();await popup.setViewportSize({width:360,height:680});await popup.emulateMedia({colorScheme:'light'});
    await popup.goto(base+'/popup.html');await expect(popup.getByRole('button',{name:'My Inkwell',exact:true})).toBeVisible();
    await popup.evaluate(()=>document.fonts.ready);
    await expect(popup.locator('#pause-checks')).toBeInViewport({ratio:1});
    const light=await popup.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor);
    await popup.screenshot({path:info.outputPath('popup-light.png'),animations:'disabled'});
    await popup.emulateMedia({colorScheme:'dark'});
    await expect.poll(()=>popup.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe('rgb(16, 28, 37)');
    await expect.poll(()=>popup.evaluate(()=>{
      const luminance=(rgb:string)=>{const v=rgb.match(/[\d.]+/g)!.slice(0,3).map(Number).map(n=>{n/=255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;});return .2126*v[0]!+.7152*v[1]!+.0722*v[2]!;};
      return Math.min(...['body','#open-workspace','#quick-dialect'].map(selector=>{const css=getComputedStyle(document.querySelector(selector)!);const a=luminance(css.color),b=luminance(css.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);}));
    })).toBeGreaterThanOrEqual(4.5);
    await popup.screenshot({path:info.outputPath('popup-dark.png'),animations:'disabled'});
    await popup.emulateMedia({colorScheme:'light'});
    await expect.poll(()=>popup.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor)).toBe(light);
    await expect(popup.locator('#toggle-global')).toBeChecked();
  } finally {await context.close();}
});
