import { extensionPath, launchExtension } from '../helpers/extension';
import {
  expect,
  test,
  type BrowserContext,
  type CDPSession,
  type Page,
  type Worker,
} from '@playwright/test';
import { existsSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

const fixtureModel = 'inkwell-smoke';

function makeTextPdf(text: string): Buffer {
  const escaped = text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const stream = `BT /F1 18 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(stream, 'ascii')} >>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'ascii');
}

interface FixtureState {
  chatRequests: number;
}

interface CdpNode {
  backendNodeId: number;
  nodeName: string;
  nodeValue?: string;
  attributes?: string[];
  children?: CdpNode[];
  shadowRoots?: CdpNode[];
  contentDocument?: CdpNode;
}

function sendJson(response: ServerResponse, value: unknown, statusCode = 200): void {
  response.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  response.end(JSON.stringify(value));
}

async function requestBody(request: IncomingMessage): Promise<string> {
  let body = '';
  for await (const chunk of request) body += String(chunk);
  return body;
}

async function startFixtureServer(): Promise<{
  server: Server;
  url: string;
  state: FixtureState;
}> {
  const state: FixtureState = { chatRequests: 0 };
  const server = createServer((request, response) => {
    void (async () => {
      if (request.method === 'OPTIONS') {
        sendJson(response, {});
        return;
      }

      const requestUrl = new URL(request.url ?? '/', 'http://127.0.0.1');
      if (requestUrl.pathname === '/api/status') {
        sendJson(response,{cloud:{disabled:true}});
        return;
      }
      if (requestUrl.pathname === '/api/tags') {
        sendJson(response, { models: [fixtureModel, 'alpha:latest', 'beta:small', 'gamma:large', 'delta:instruct'].map(name => ({ name, size: 500 })) });
        return;
      }

      if (requestUrl.pathname === '/api/chat') {
        state.chatRequests += 1;
        const raw = await requestBody(request);
        const parsed = JSON.parse(raw) as { messages?: Array<{ content?: string }> };
        const prompt = parsed.messages?.map((message) => message.content ?? '').join('\n') ?? '';
        if(prompt.includes('You are a writing assistant.')){sendJson(response,{message:{content:JSON.stringify({text:'A clearer sentence.'})}});return;}
        const issues = prompt.includes('Please recieve the parcel. We will recieve another parcel tomorrow.')
          ? [1,2].map(occurrence=>({type:'spelling',original:'recieve',replacement:'receive',explanation:'Correct both misspellings.',occurrence}))
          : prompt.includes('I will recieve the parcel today. She walk to work every day.')
          ? [
              {
                type: 'spelling',
                original: 'recieve',
                replacement: 'receive',
                explanation: 'Correct the misspelling.',
              },
              {
                type: 'grammar',
                original: 'She walk',
                replacement: 'She walks',
                explanation: 'Subject and verb do not agree.',
              },
            ]
          : prompt.includes('This sentence has an obvious punctuation error! !')
            ? [{
                type: 'punctuation',
                original: '! !',
                replacement: '!',
                explanation: 'Remove the duplicate punctuation.',
              }]
            : prompt.includes('Due to the fact that it was raining, we stayed inside.') &&
                prompt.includes('Also report wordiness')
              ? [{
                  type: 'style',
                  original: 'Due to the fact that it was raining, we stayed inside.',
                  replacement: 'Because it was raining, we stayed inside.',
                  explanation: 'Wordy and can be simplified.',
                }]
              : prompt.includes('She walk home.')
                ? [{
                    type: 'grammar',
                    original: 'She walk',
                    replacement: 'She walks',
                    explanation: 'Subject and verb do not agree.',
                  }]
                : [];
        sendJson(response, {
          message: { role: 'assistant', content: JSON.stringify({ issues }) },
          done: true,
        });
        return;
      }

      if (requestUrl.pathname === '/') {
        const fixturePort = (server.address() as AddressInfo).port;
        const crossOriginFrameUrl = `http://localhost:${fixturePort}/frame`;
        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        response.end(`<!doctype html>
          <html lang="en-GB">
            <head>
              <meta charset="utf-8">
              <title>Inkwell smoke fixture</title>
              <style>
                input, textarea, [contenteditable] { display: block; width: 360px; margin: 20px; font: 18px sans-serif; }
                textarea { height: 120px; }
                [contenteditable] { min-height: 100px; padding: 8px; border: 1px solid #777; }
                iframe { width: 480px; height: 220px; border: 1px solid #777; }
                #nested-input { display: inline-block; min-width: 120px; min-height: 1em; }
              </style>
            </head>
            <body>
              <label for="subject">Subject</label><input id="subject" type="text">
              <div id="compose" role="textbox" aria-label="Message Body" aria-multiline="true" contenteditable="true" spellcheck="true"><div>Hi Taylor,</div><div><b>Project notes</b></div></div>
              <input id="search" type="search">
              <label for="draft">Draft</label><textarea id="draft"></textarea>
              <div id="article-editor" role="textbox" aria-label="Article" contenteditable="true" data-lexical-editor="true" spellcheck="false"></div>
              <div id="nested-editor" role="textbox" aria-label="Formatted article" contenteditable="true">
                <p><strong id="format-token">Keep this:</strong> <span id="nested-input"></span></p>
              </div>
              <label for="controlled-draft">Controlled draft</label><textarea id="controlled-draft"></textarea>
              <output id="controlled-state" aria-live="polite"></output>
              <button id="add-dynamic" type="button">Add dynamic editor</button>
              <div id="dynamic-slot"></div>
              <div id="shadow-host"></div>
              <iframe
                id="draft-frame"
                title="Embedded editor"
                srcdoc="<!doctype html><html><body><label for='frame-draft'>Frame draft</label><textarea id='frame-draft' style='width:320px;height:100px;font-size:18px'></textarea></body></html>"
              ></iframe>
              <iframe id="cross-origin-frame" title="Cross-origin editor" src="${crossOriginFrameUrl}"></iframe>
              <script>
                const controlled = document.getElementById('controlled-draft');
                const controlledState = document.getElementById('controlled-state');
                controlled.addEventListener('input', () => {
                  controlledState.textContent = controlled.value;
                  queueMicrotask(() => { controlled.value = controlledState.textContent; });
                });
                document.getElementById('add-dynamic').addEventListener('click', () => {
                  const textarea = document.createElement('textarea');
                  textarea.id = 'dynamic-draft';
                  textarea.setAttribute('aria-label', 'Dynamic draft');
                  document.getElementById('dynamic-slot').replaceChildren(textarea);
                });
                const shadow = document.getElementById('shadow-host').attachShadow({ mode: 'open' });
                const shadowDraft = document.createElement('textarea');
                shadowDraft.id = 'shadow-draft';
                shadowDraft.setAttribute('aria-label', 'Shadow draft');
                shadow.append(shadowDraft);
              </script>
            </body>
          </html>`);
        return;
      }

      if (requestUrl.pathname === '/frame') {
        response.writeHead(200, {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'no-store',
        });
        response.end(`<!doctype html><html><body>
          <label for="cross-frame-draft">Cross-origin draft</label>
          <textarea id="cross-frame-draft" style="width:320px;height:100px;font-size:18px"></textarea>
        </body></html>`);
        return;
      }

      if (requestUrl.pathname === '/favicon.ico') {
        response.writeHead(204, { 'Cache-Control': 'no-store' });
        response.end();
        return;
      }

      sendJson(response, { error: 'Not found' }, 404);
    })().catch((error: unknown) => {
      if (!response.headersSent) sendJson(response, { error: String(error) }, 500);
      else response.destroy(error instanceof Error ? error : new Error(String(error)));
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${address.port}`, state };
}

async function stopFixtureServer(server: Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

function attribute(node: CdpNode, name: string): string | undefined {
  const attributes = node.attributes ?? [];
  const index = attributes.indexOf(name);
  return index === -1 ? undefined : attributes[index + 1];
}

function findNodeByClass(node: CdpNode, className: string): CdpNode | undefined {
  const classes = attribute(node, 'class')?.split(/\s+/) ?? [];
  if (classes.includes(className)) return node;
  const descendants = [
    ...(node.children ?? []),
    ...(node.shadowRoots ?? []),
    ...(node.contentDocument ? [node.contentDocument] : []),
  ];
  for (const child of descendants) {
    const found = findNodeByClass(child, className);
    if (found) return found;
  }
  return undefined;
}

async function closedShadowNode(cdp: CDPSession, className: string): Promise<CdpNode | undefined> {
  const { root } = await cdp.send('DOM.getDocument', { depth: -1, pierce: true });
  return findNodeByClass(root as unknown as CdpNode, className);
}

async function waitForClosedShadowNode(
  cdp: CDPSession,
  className: string,
): Promise<CdpNode> {
  let node: CdpNode | undefined;
  await expect.poll(async () => {
    node = await closedShadowNode(cdp, className);
    return Boolean(node);
  }, {
    message: `Expected .${className} inside Inkwell's closed shadow root`,
    timeout: 15_000,
  }).toBe(true);
  return node!;
}

async function activeTabBadge(worker: Worker): Promise<string | null> {
  return worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id == null) return null;
    return chrome.action.getBadgeText({ tabId: tab.id });
  });
}

async function applySuggestionWithKeyboard(
  cdp: CDPSession,
  page: Page,
  worker: Worker,
): Promise<void> {
  const underline = await waitForClosedShadowNode(cdp, 'ink-seg');
  await expect.poll(() => activeTabBadge(worker), { timeout: 15_000 }).toBe('1');
  await cdp.send('DOM.focus', { backendNodeId: underline.backendNodeId });
  await page.keyboard.press('Enter');

  const applyButton = await waitForClosedShadowNode(cdp, 'ink-card-btn-apply');
  await cdp.send('DOM.focus', { backendNodeId: applyButton.backendNodeId });
  await page.keyboard.press('Enter');
}

test('the installed extension checks and fixes common web editor types', async ({}, testInfo) => {
  test.setTimeout(120_000);
  expect(
    existsSync(path.join(extensionPath, 'manifest.json')),
    `The Chrome extension is missing at ${extensionPath}. Build it or set INKWELL_EXTENSION_PATH to an extracted release archive.`,
  ).toBe(true);

  const { server, url: fixtureUrl, state } = await startFixtureServer();
  let context: BrowserContext | undefined;

  try {
    const installed = await launchExtension(testInfo);
    context = installed.context;
    const { id, worker } = installed;
    expect(id).toMatch(/^[a-p]{32}$/);

    await test.step('fresh install stays off until privacy consent is explicit', async () => {
      const popup = await context!.newPage();
      await popup.goto(`chrome-extension://${id}/popup.html`);
      await expect(popup.getByRole('heading', { name: 'Inkwell', level: 1 })).toBeVisible();
      await expect(popup.locator('#issue-line')).toContainText('privacy setup');
      await popup.close();

      // The install handler opens Settings. A second navigation to the same
      // URL can race it in Edge. Verify the actual first-run tab instead.
      const firstRunPage = () => context!.pages().find(p => p.url() === `chrome-extension://${id}/options.html`);
      await expect.poll(() => Boolean(firstRunPage()), { timeout: 10_000 }).toBe(true);
      const options = firstRunPage()!;
      await expect(options.locator('#data-consent')).not.toBeChecked();
      await options.locator('#checking-mode').selectOption('ai-assisted');
      await options.locator('#base-url').fill(fixtureUrl);
      await options.locator('#data-consent').check();
      await options.getByRole('button', { name: 'Fetch models', exact: true }).click();
      await expect(options.locator('#models-hint')).toContainText('5 models available');
      await expect(options.locator('#model-list option[data-available-model]')).toHaveCount(5);
      await options.getByLabel('Model', { exact: true }).selectOption(fixtureModel);

      await options.getByRole('button', { name: 'Save & test' }).click();
      await expect(options.locator('#save-result')).toContainText('Saved and connected');
      await expect(options.locator('#data-consent')).toBeDisabled();
      await options.close();
      expect(state.chatRequests).toBeGreaterThanOrEqual(1);
    });

    await test.step('workspace loads after consent', async () => {
      const dashboard = await context!.newPage();
      await dashboard.goto(`chrome-extension://${id}/dashboard.html`);
      await expect(dashboard.locator('#hub-heading')).toHaveText('Docs');
      await expect(dashboard.locator('#btn-new-doc-hub')).toBeVisible();
      await dashboard.locator('#nav-settings').click();
      await dashboard.locator('#settings-fetch-models').click();
      await expect(dashboard.locator('#settings-status')).toContainText('5 models available');
      await expect(dashboard.locator('#settings-model-list option[data-available-model]')).toHaveCount(5);
      await dashboard.getByLabel('Model', { exact: true }).selectOption(fixtureModel);
      await dashboard.locator('#settings-save-btn').click();
      await expect(dashboard.locator('#settings-status')).toHaveText('Saved.');
      await dashboard.close();
    });

    await test.step('workspace imports a packaged PDF through the legacy reader bundle', async () => {
      const dashboard = await context!.newPage();
      await dashboard.goto(`chrome-extension://${id}/dashboard.html`);
      await dashboard.locator('#import-file-input').setInputFiles({
        name: 'Browser PDF smoke.pdf',
        mimeType: 'application/pdf',
        buffer: makeTextPdf('PDF import works.'),
      });
      await expect(dashboard.locator('#editor-title')).toHaveValue('Browser PDF smoke');
      await expect(dashboard.locator('#editor-textarea')).toHaveValue('PDF import works.');
      await dashboard.close();
    });

    await test.step('workspace pauses a large local-model check for explicit continuation', async () => {
      const dashboard = await context!.newPage();
      await dashboard.goto(`chrome-extension://${id}/dashboard.html`);
      await dashboard.locator('#document-list').getByText('Browser PDF smoke', { exact: true }).click();
      await dashboard.getByRole('textbox',{name:'Document editor',exact:true}).fill(
        'A useful sentence for a long local document. '.repeat(2500),
      );
      await dashboard.locator('#btn-check-now').click();
      await expect(dashboard.locator('.workspace-check-paused')).toContainText(
        'Checked sections 1 to 60',
      );
      await expect(dashboard.locator('#btn-check-now')).toHaveText('Continue check');
      await dashboard.close();
    });

    await test.step('trusted typing checks flat, rich, controlled, dynamic, shadow and framed editors', async () => {
      const page = await context!.newPage();
      const diagnostics: string[] = [];
      page.on('console', (message) => diagnostics.push(`console ${message.type()}: ${message.text()}`));
      page.on('pageerror', (error) => diagnostics.push(`page error: ${error.message}`));
      const cdp = await context!.newCDPSession(page);
      await cdp.send('DOM.enable');
      cdp.on('Runtime.exceptionThrown', ({ exceptionDetails }) => {
        diagnostics.push(
          `runtime exception: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`,
        );
      });
      await cdp.send('Runtime.enable');

      await page.goto(`${fixtureUrl}/`);
      await page.locator('#draft').click();
      await expect(page.locator('inkwell-overlay')).toBeAttached();
      await page.keyboard.type('She walk home.');
      await applySuggestionWithKeyboard(cdp, page, worker);
      await expect(page.locator('#draft')).toHaveValue('She walks home.');
      expect(state.chatRequests, diagnostics.join(' | ')).toBeGreaterThanOrEqual(2);

      await page.locator('#subject').click();
      await page.keyboard.type('She walk home.');
      await applySuggestionWithKeyboard(cdp, page, worker);
      await expect(page.locator('#subject')).toHaveValue('She walks home.');

      const article = page.locator('#article-editor');
      await article.click();
      await page.keyboard.type('She walk home.');
      await applySuggestionWithKeyboard(cdp, page, worker);
      await expect(article).toHaveText('She walks home.');

      const embedded = page.frameLocator('#draft-frame');
      await embedded.locator('#frame-draft').click();
      await expect(embedded.locator('inkwell-overlay')).toBeAttached();
      await page.keyboard.type('She walk home.');
      await applySuggestionWithKeyboard(cdp, page, worker);
      await expect(embedded.locator('#frame-draft')).toHaveValue('She walks home.');

      const crossOrigin = page.frameLocator('#cross-origin-frame');
      await crossOrigin.locator('#cross-frame-draft').click();
      await page.keyboard.type('She walk home.');
      const crossOriginFrame = page.frames().find(
        (frame) => new URL(frame.url()).hostname === 'localhost',
      );
      expect(crossOriginFrame).toBeDefined();
      const crossOriginCdp = await context!.newCDPSession(crossOriginFrame!);
      await crossOriginCdp.send('DOM.enable');
      await applySuggestionWithKeyboard(crossOriginCdp, page, worker);
      await expect(crossOrigin.locator('#cross-frame-draft')).toHaveValue('She walks home.');

      await page.locator('#nested-input').click();
      await page.keyboard.type('She walk home.');
      await applySuggestionWithKeyboard(cdp, page, worker);
      await expect(page.locator('#nested-input')).toHaveText('She walks home.');
      await expect(page.locator('#format-token')).toHaveText('Keep this:');

      await page.locator('#controlled-draft').click();
      await page.keyboard.type('She walk home.');
      await applySuggestionWithKeyboard(cdp, page, worker);
      await expect(page.locator('#controlled-draft')).toHaveValue('She walks home.');
      await expect(page.locator('#controlled-state')).toHaveText('She walks home.');

      await page.locator('#add-dynamic').click();
      await page.locator('#dynamic-draft').click();
      await page.keyboard.type('She walk home.');
      await applySuggestionWithKeyboard(cdp, page, worker);
      await expect(page.locator('#dynamic-draft')).toHaveValue('She walks home.');

      await page.locator('#shadow-host').locator('#shadow-draft').click();
      await page.keyboard.type('She walk home.');
      await applySuggestionWithKeyboard(cdp, page, worker);
      await expect(page.locator('#shadow-host').locator('#shadow-draft')).toHaveValue('She walks home.');

      // Qualification and the first page check reach the fixture. Later
      // identical passages may be served from the extension's verified cache.
      expect(state.chatRequests).toBeGreaterThanOrEqual(2);
      expect(diagnostics).toEqual([]);

      await page.close();
    });

    await test.step('website selected rewrites require Apply and preserve native undo',async()=>{
      const page=await context!.newPage();await page.goto(`${fixtureUrl}/`);const cdp=await context!.newCDPSession(page);await cdp.send('DOM.enable');
      for(const selector of ['#draft','#article-editor']){
        const field=page.locator(selector);await field.fill('A rather unclear sentence.');await field.press('ControlOrMeta+a');
        expect(await closedShadowNode(cdp,'ink-assist-rewrite-with-ai')).toBeUndefined();
        await field.press('Alt+Shift+r');
        await waitForClosedShadowNode(cdp, 'ink-assist-rewrite-with-ai');
        await page.keyboard.press('Escape');
        await expect(field).toBeFocused();
        expect(await field.evaluate(el => el instanceof HTMLTextAreaElement
          ? el.value.slice(el.selectionStart, el.selectionEnd)
          : window.getSelection()?.toString())).toBe('A rather unclear sentence.');
        await page.keyboard.press('Alt+Shift+r');
        const action=await waitForClosedShadowNode(cdp,'ink-assist-rewrite-with-ai');await cdp.send('DOM.focus',{backendNodeId:action.backendNodeId});await page.keyboard.press('Enter');
        const apply=await waitForClosedShadowNode(cdp,'ink-assist-apply');
        expect(await field.evaluate(el=>(el as HTMLTextAreaElement).value ?? el.textContent)).toBe('A rather unclear sentence.');
        await cdp.send('DOM.focus',{backendNodeId:apply.backendNodeId});await page.keyboard.press('Enter');
        await expect.poll(()=>field.evaluate(el=>(el as HTMLTextAreaElement).value ?? el.textContent)).toBe('A clearer sentence.');
        await field.press('ControlOrMeta+z');await expect.poll(()=>field.evaluate(el=>(el as HTMLTextAreaElement).value ?? el.textContent)).toBe('A rather unclear sentence.');
      }
      await page.close();
    });
    await test.step('an HTTP page can review rewrites even without clipboard support', async () => {
      const page = await context!.newPage();
      await page.route('http://inkwell.test/**', route => route.fulfill({
        contentType: 'text/html', body: '<textarea aria-label="Letter" rows="5" cols="40"></textarea>',
      }));
      await page.goto('http://inkwell.test/letter');
      const cdp = await context!.newCDPSession(page);
      await cdp.send('DOM.enable');
      expect(await page.evaluate(() => !!navigator.clipboard)).toBe(false);
      const field = page.locator('textarea');
      await field.fill('A rather unclear sentence.');
      await field.press('ControlOrMeta+a');
      await field.press('Alt+Shift+r');
      await waitForClosedShadowNode(cdp, 'ink-assist-rewrite-with-ai');
      await page.keyboard.press('Enter');
      const copy = await waitForClosedShadowNode(cdp, 'ink-assist-copy');
      await cdp.send('DOM.focus', {backendNodeId: copy.backendNodeId});
      await page.keyboard.press('Enter');
      await expect.poll(async () => {
        const tree = await cdp.send('Accessibility.getFullAXTree');
        return tree.nodes.some(n => String(n.name?.value).includes('Clipboard unavailable'));
      }).toBe(true);
      await expect(field).toHaveValue('A rather unclear sentence.');
      await page.screenshot({path: testInfo.outputPath('rewrite-review.png')});
      await page.keyboard.press('Escape');
      await expect(field).toBeFocused();
      await page.close();
    });
    await test.step('Lexical-style fields offer an offline review bubble that follows scrolling', async () => {
      await worker.evaluate(async () => {
        const { settings } = await chrome.storage.local.get('settings');
        await chrome.storage.local.set({ settings: { ...settings, checkingMode: 'offline' } });
      });
      const requestsBefore = state.chatRequests;
      const page = await context!.newPage();
      await page.goto(`${fixtureUrl}/`);
      const cdp = await context!.newCDPSession(page);
      await cdp.send('DOM.enable');
      const field = page.locator('#article-editor');
      const original = 'I recieve teh parcel.';
      await field.fill(original);
      const launcher = await waitForClosedShadowNode(cdp, 'ink-status-review');
      await cdp.send('DOM.focus', { backendNodeId: launcher.backendNodeId });
      await page.keyboard.press('Enter');
      const card = await waitForClosedShadowNode(cdp, 'ink-card');
      const before = await cdp.send('DOM.getBoxModel', { backendNodeId: card.backendNodeId });
      await page.evaluate(() => window.scrollBy(0, 100));
      await expect.poll(async () => {
        const after = await cdp.send('DOM.getBoxModel', { backendNodeId: card.backendNodeId });
        return Math.round(before.model.border[1]! - after.model.border[1]!);
      }).toBe(100);
      await page.screenshot({ path: testInfo.outputPath('lexical-suggestion-card.png') });
      await page.keyboard.press('Escape');
      await expect.poll(() => closedShadowNode(cdp, 'ink-card')).toBeUndefined();
      // Escape restores keyboard focus to the same launcher, even after scroll.
      await page.keyboard.press('Enter');
      const apply = await waitForClosedShadowNode(cdp, 'ink-card-btn-apply');
      await cdp.send('DOM.focus', { backendNodeId: apply.backendNodeId });
      await page.keyboard.press('Enter');
      await expect(field).not.toHaveText(original);
      await field.press('ControlOrMeta+z');
      await expect(field).toHaveText(original);
      const nextLauncher = await waitForClosedShadowNode(cdp, 'ink-status-review');
      await cdp.send('DOM.focus', { backendNodeId: nextLauncher.backendNodeId });
      await page.keyboard.press('Enter');
      const dismiss = await waitForClosedShadowNode(cdp, 'ink-card-btn-dismiss');
      await cdp.send('DOM.focus', { backendNodeId: dismiss.backendNodeId });
      await page.keyboard.press('Enter');
      await expect(field).toHaveText(original);
      await expect.poll(async () => {
        const status = await closedShadowNode(cdp, 'ink-status');
        return status && attribute(status, 'hidden') === undefined;
      }).toBe(true);
      expect(state.chatRequests).toBe(requestsBefore);
      await page.screenshot({ path: testInfo.outputPath('lexical-offline-review.png') });
      await page.close();
    });

    await test.step('Gmail-style nested compose preserves formatting, checks after a pause and supports undo', async () => {
      const page = await context!.newPage();
      await page.goto(fixtureUrl + '/');
      const cdp = await context!.newCDPSession(page);
      await cdp.send('DOM.enable');
      const body = page.getByRole('textbox', { name: 'Message Body' });
      await body.click();
      // Settings arrive asynchronously. Edits made before the watcher starts
      // are treated as prefilled text and must stay unchecked.
      await expect(page.locator('inkwell-overlay')).toBeAttached();
      await body.press('ControlOrMeta+End');
      await body.press('Enter');
      await page.keyboard.type('I will recieve the notes.');
      expect(await closedShadowNode(cdp, 'ink-card')).toBeUndefined();
      const segment = await waitForClosedShadowNode(cdp, 'ink-seg');
      expect(await closedShadowNode(cdp, 'ink-card')).toBeUndefined();
      const { model } = await cdp.send('DOM.getBoxModel', { backendNodeId: segment.backendNodeId });
      await page.mouse.click(model.border[0]! + 2, model.border[1]! + 1);
      const button = await waitForClosedShadowNode(cdp, 'ink-card-btn-apply');
      await cdp.send('DOM.focus', { backendNodeId: button.backendNodeId });
      await page.keyboard.press('Enter');
      await expect(body).toContainText('I will receive the notes.');
      await expect(body.locator('b').first()).toHaveText('Project notes');
      await body.press('ControlOrMeta+z');
      await expect(body).toContainText('I will recieve the notes.');
      await page.locator('#search').fill('recieve');
      await expect.poll(() => closedShadowNode(cdp, 'ink-seg')).toBeUndefined();
      await page.close();
    });

    await test.step('disabling the top site also disables its cross-origin child editor', async () => {
      const topHost = new URL(fixtureUrl).hostname;
      await worker.evaluate(async (host) => {
        const stored = await chrome.storage.local.get('settings');
        const settings = stored.settings as Record<string, unknown>;
        await chrome.storage.local.set({
          settings: { ...settings, disabledSites: [host] },
        });
      }, topHost);

      const page = await context!.newPage();
      await page.goto(`${fixtureUrl}/`);
      const crossOrigin = page.frameLocator('#cross-origin-frame');
      await crossOrigin.locator('#cross-frame-draft').click();
      await page.keyboard.type('She walk home.');
      await page.waitForTimeout(1_200);
      await expect(crossOrigin.locator('inkwell-overlay')).toHaveCount(0);
      await page.close();

      await worker.evaluate(async () => {
        const stored = await chrome.storage.local.get('settings');
        const settings = stored.settings as Record<string, unknown>;
        await chrome.storage.local.set({
          settings: { ...settings, disabledSites: [] },
        });
      });
    });
  } finally {
    await context?.close();
    await stopFixtureServer(server);
  }
});
