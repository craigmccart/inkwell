import { chromium, expect, test, type CDPSession } from '@playwright/test';
import path from 'node:path';
import { DEFAULT_SETTINGS, CURRENT_DATA_CONSENT_VERSION } from '../../lib/settings/schema';

type PopupMeasurements = {
  body: { width: number; height: number };
  root: { width: number; height: number };
  popup: { width: number; height: number } | null;
  inner: { width: number; height: number };
};

async function sendToTarget<T>(
  cdp: CDPSession,
  sessionId: string,
  id: number,
  method: string,
  params: Record<string, unknown> = {},
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onMessage = ({ sessionId: receivedSessionId, message }: { sessionId: string; message: string }) => {
      if (receivedSessionId !== sessionId) return;
      const response = JSON.parse(message) as { id?: number; result?: T; error?: unknown };
      if (response.id !== id) return;
      cdp.off('Target.receivedMessageFromTarget', onMessage);
      if (response.error) reject(new Error(JSON.stringify(response.error)));
      else resolve(response.result as T);
    };
    cdp.on('Target.receivedMessageFromTarget', onMessage);
    void cdp.send('Target.sendMessageToTarget', {
      sessionId,
      message: JSON.stringify({ id, method, params }),
    }).catch((error) => {
      cdp.off('Target.receivedMessageFromTarget', onMessage);
      reject(error);
    });
  });
}

test('popup actions stay visible while long settings content scrolls',async({},info)=>{
  const extensionPath=path.resolve(process.env.INKWELL_EXTENSION_PATH || '.output/chrome-mv3');
  const context=await chromium.launchPersistentContext(info.outputPath('profile'),{headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{channel:'chromium'}),args:[`--disable-extensions-except=${extensionPath}`,`--load-extension=${extensionPath}`]});
  try{
    const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const base=`chrome-extension://${new URL(worker.url()).host}`;
    await worker.evaluate(async settings=>chrome.storage.local.set({settings}),{...DEFAULT_SETTINGS,dataConsentVersion:CURRENT_DATA_CONSENT_VERSION,checkingMode:'ai-assisted',provider:{kind:'ollama',baseUrl:'http://localhost:11434',model:'A configured model with a longer display name'}});
    const page=await context.newPage();
    await page.addInitScript(()=>{
      const original=chrome.runtime.sendMessage.bind(chrome.runtime);
      chrome.runtime.sendMessage=((message:any,...args:any[])=>message?.t==='getTabState'?Promise.resolve({host:'example.com',siteDisabled:false,checkPhase:'partial',issueCount:2,checkHint:'Some parts of this draft still need checking. Open My Inkwell to keep writing, or open Settings to review your provider.'}):(original as any)(message,...args)) as typeof chrome.runtime.sendMessage;
    });
    await page.goto(base+'/popup.html');await expect(page.locator('#pause-checks')).toBeVisible();await page.evaluate(()=>document.fonts.ready);
    for(const theme of ['light','dark'] as const){
      await page.emulateMedia({colorScheme:theme});
      for(const size of [{width:360,height:600},{width:360,height:480},{width:320,height:360}]){
        await page.setViewportSize(size);
        const footer=page.locator('.popup-footer');const content=page.locator('.popup-content');
        await expect(page.locator('#open-workspace')).toBeInViewport({ratio:1});await expect(page.locator('#open-settings')).toBeInViewport({ratio:1});
        const before=await footer.boundingBox();expect(before!.y+before!.height).toBeLessThanOrEqual(size.height);
        await content.focus();await content.press('End');
        await expect.poll(()=>content.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
        expect((await footer.boundingBox())!.y).toBe(before!.y);
        await page.locator('#pause-checks').focus();await expect(page.locator('#pause-checks')).toBeInViewport({ratio:1});
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await content.evaluate(el=>el.scrollTop=0);
      }
    }
    await page.screenshot({path:info.outputPath('popup-short-dark.png'),animations:'disabled'});
    await page.setViewportSize({width:360,height:600});
    const opened=context.waitForEvent('page');await page.locator('#open-workspace').click();const home=await opened;await expect(home).toHaveURL(base+'/dashboard.html');
  }finally{await context.close();}
});

test('browser action popup opens at its intended native size', async ({}, info) => {
  const extensionPath = path.resolve(process.env.INKWELL_EXTENSION_PATH || '.output/chrome-mv3');
  const context = await chromium.launchPersistentContext(info.outputPath('native-profile'), {
    headless: true,
    viewport: null,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : { channel: 'chromium' }),
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
    ],
  });

  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const workerUrl = new URL(worker.url());
    const extensionOrigin = `${workerUrl.protocol}//${workerUrl.host}`;
    await worker.evaluate(
      async (settings) => chrome.storage.local.set({ settings }),
      { ...DEFAULT_SETTINGS, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION },
    );

    const existingOptions = context.pages().find((page) => page.url() === `${extensionOrigin}/options.html`);
    const installOptions = existingOptions || await context.waitForEvent('page', {
      predicate: (page) => page.url() === `${extensionOrigin}/options.html`,
      timeout: 2_000,
    }).catch(() => null);
    await installOptions?.close();

    const host = await context.newPage();
    await host.goto('data:text/html,<title>Inkwell popup host</title>');
    const cdp = await context.newCDPSession(host);
    await worker.evaluate(async () => chrome.action.openPopup());

    await expect.poll(async () => {
      const { targetInfos } = await cdp.send('Target.getTargets');
      return targetInfos.some(({ url }) => url === `${extensionOrigin}/popup.html`);
    }).toBe(true);

    const { targetInfos } = await cdp.send('Target.getTargets');
    const popupTarget = targetInfos.find(({ url }) => url === `${extensionOrigin}/popup.html`);
    expect(popupTarget, 'Chrome should create the real extension action popup target').toBeDefined();
    const { sessionId } = await cdp.send('Target.attachToTarget', {
      targetId: popupTarget!.targetId,
      flatten: false,
    });

    const evaluated = await sendToTarget<{ result: { value: PopupMeasurements } }>(
      cdp,
      sessionId,
      1,
      'Runtime.evaluate',
      {
        expression: `document.fonts.ready.then(() => {
          const rect = (selector) => {
            const box = document.querySelector(selector)?.getBoundingClientRect();
            return box ? { width: box.width, height: box.height } : null;
          };
          const body = document.body.getBoundingClientRect();
          const root = document.documentElement.getBoundingClientRect();
          return {
            body: { width: body.width, height: body.height },
            root: { width: root.width, height: root.height },
            popup: rect('.popup'),
            inner: { width: innerWidth, height: innerHeight },
          };
        })`,
        awaitPromise: true,
        returnByValue: true,
      },
    );
    const measurements = evaluated.result.value;
    await info.attach('toolbar-native-popup-dimensions.json', {
      body: Buffer.from(JSON.stringify(measurements, null, 2)),
      contentType: 'application/json',
    });
    const screenshot = await sendToTarget<{ data: string }>(cdp, sessionId, 2, 'Page.captureScreenshot', {
      format: 'png',
    });
    await info.attach('toolbar-native-popup.png', {
      body: Buffer.from(screenshot.data, 'base64'),
      contentType: 'image/png',
    });

    expect(measurements.root).toEqual({ width: 360, height: 600 });
    expect(measurements.body.width).toBe(360);
    expect(measurements.body.height).toBeGreaterThanOrEqual(480);
    expect(measurements.body.height).toBeLessThanOrEqual(600);
    expect(measurements.popup).toEqual(measurements.body);
    expect(measurements.inner.width).toBeGreaterThanOrEqual(measurements.body.width);
    expect(measurements.inner.width).toBeLessThanOrEqual(measurements.body.width + 20);
    expect(measurements.inner.height).toBe(measurements.body.height);
  } finally {
    await context.close();
  }
});
