import { extensionPath, launchExtension } from '../helpers/extension';
import { expect, test, type BrowserContext, type Worker } from '@playwright/test';
import { cp, readdir, readFile, rename } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { DEFAULT_SETTINGS, CURRENT_DATA_CONSENT_VERSION } from '../../lib/settings/schema';
import { buildDocx } from '../../lib/export/docx';

let context: BrowserContext, worker: Worker, base: string, extension: string;
test.beforeEach(async ({}, info) => {
  extension = info.outputPath('extension');
  await cp(extensionPath, extension, { recursive: true });
  ({ context, worker, base } = await launchExtension(info, { directory: extension }));
  await worker.evaluate(async settings => chrome.storage.local.set({ settings }), { ...DEFAULT_SETTINGS, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION });
});
test.afterEach(async () => context?.close());

test('selection rewrite shows a reviewed proposal, reading-ease meter and cancellable loading feedback', async ({}, info) => {
  const requests: string[] = [];
  const server = createServer(async (req, res) => {
    if(req.url==='/api/status' || req.url==='/api/tags'){
      res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});
      res.end(JSON.stringify(req.url==='/api/status'?{cloud:{disabled:true}}:{models:[{name:'fixture',size:100}]}));
      return;
    }
    let body = ''; for await (const chunk of req) body += chunk;
    requests.push(body);
    await new Promise(resolve => setTimeout(resolve, 1000));
    res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
    res.end(JSON.stringify({ message: { content: body.includes('You are a writing assistant') ? '{"text":"A clearer sentence."}' : '{"issues":[]}' } }));
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address() as { port: number };
    await worker.evaluate(async url => { const { settings } = await chrome.storage.local.get('settings'); await chrome.storage.local.set({ settings: { ...settings, checkingMode: 'ai-assisted', provider: { kind: 'ollama', baseUrl: url, model: 'fixture' } } }); }, `http://127.0.0.1:${address.port}`);
    const page = await context.newPage(); await page.goto(base + '/dashboard.html'); await page.locator('#btn-new-doc-hub').click();
    const editor = page.getByRole('textbox', { name: 'Document editor', exact: true });
    await editor.fill('A rather unclear sentence.');
    await expect(page.locator('#review-loading')).toBeVisible();
    await expect(page.locator('#reading-ease-value')).toHaveText('Not enough text');
    await expect(page.locator('#reading-ease-meter')).not.toBeVisible();
    await expect(page.locator('#review-loading')).not.toBeVisible();
    await editor.press('ControlOrMeta+a');
    const rewrite = page.getByRole('button', { name: 'Rewrite with AI', exact: true });
    await expect(rewrite).toBeInViewport({ ratio: 1 });
    await rewrite.click();
    await expect(page.locator('#review-loading')).toBeVisible();
    await expect(editor).toHaveText('A rather unclear sentence.');
    await expect(page.locator('.rewrite-proposal')).toHaveText('A clearer sentence.');
    await expect(page.locator('#review-loading')).not.toBeVisible();
    await page.locator('#assistance-result').getByRole('button', { name: 'Apply', exact: true }).click();
    await expect(editor).toHaveText('A clearer sentence.');
    await page.locator('#btn-undo').click(); await expect(editor).toHaveText('A rather unclear sentence.');
    const body = JSON.parse(requests.find(request => request.includes('You are a writing assistant'))!);
    expect(body.messages[0].content).toContain('Keep the author’s voice');
    expect(JSON.parse(body.messages[1].content).source).toBe('A rather unclear sentence.');
    const long = 'We took a walk in the park and saw the trees. '.repeat(10).trim();
    await editor.fill(long); await expect(page.locator('#reading-ease-meter')).toBeVisible();
    await expect(page.locator('#reading-ease-value')).toHaveText(/\d+ \/ 100/);
    await page.locator('#rewrite-panel summary').click();
    await editor.press('ControlOrMeta+a');
    await page.screenshot({ path: info.outputPath('selected-rewrite-and-meter.png'), animations: 'disabled' });
    await rewrite.click(); await expect(page.locator('#btn-cancel-assistance')).toBeVisible();
    await page.locator('#btn-cancel-assistance').click(); await expect(page.locator('.rewrite-proposal')).toHaveCount(0);
    await expect(editor).toHaveText(long);
    await expect(page.locator('#review-loading')).not.toBeVisible();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await page.locator('.loading-ring').evaluate(el => getComputedStyle(el).animationName)).toBe('none');
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); }
});

test('Word text resembling HTML stays literal in the editor after a reload', async () => {
  const requests: string[] = [];
  context.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  const page = await context.newPage();
  await page.goto(base + '/dashboard.html');
  const text = 'Write <strong>A & B</strong> and <a href="https://example.org/">a link</a> as plain text.';
  await page.locator('#import-file-input').setInputFiles({
    name: 'Literal text.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: Buffer.from(buildDocx(text)),
  });
  const editor = page.getByRole('textbox', { name: 'Document editor', exact: true });
  for (const reload of [false, true]) {
    if (reload) {
      await page.reload();
      await page.locator('#document-list').getByText('Literal text', { exact: true }).click();
    }
    await expect(editor).toHaveText(text);
    await expect(editor.locator('a, strong')).toHaveCount(0);
  }
  expect(requests).toEqual([]);
});

test('imports PDF, Word, Markdown and text using only bundled readers', async () => {
  const print = await context.newPage(); await print.setContent('<p>A locally imported PDF.</p>');
  const pdf = await print.pdf(); await print.close();
  let network = 0; context.on('request', request => { if (/^https?:/.test(request.url())) network++; });
  const page = await context.newPage(); await page.goto(base + '/dashboard.html');
  for (const [name, mimeType, buffer, text] of [
    ['PDF sample.pdf', 'application/pdf', pdf, 'A locally imported PDF.'],
    ['Word sample.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', Buffer.from(buildDocx('A locally imported Word document.', 'Word sample')), 'A locally imported Word document.'],
    ['Markdown sample.md', 'text/markdown', Buffer.from('# A heading\n\nA **formatted** paragraph.'), 'A formatted paragraph.'],
    ['Plain sample.txt', 'text/plain', Buffer.from('A plain text document.'), 'A plain text document.'],
  ] as const) {
    await page.locator('#import-file-input').setInputFiles({ name, mimeType, buffer });
    await expect(page.getByRole('textbox', { name: 'Document editor', exact: true })).toContainText(text);
    if (name.endsWith('.md')) await expect(page.locator('#rich-editor strong')).toHaveText('formatted');
    await page.locator('#btn-back-to-docs').click();
  }
  expect(network).toBe(0); await expect(page.locator('.doc-card')).toHaveCount(4);
});

test('a missing reader offers save and reload, retains the draft and imports after recovery', async () => {
  const print = await context.newPage(); await print.setContent('<p>The PDF reader is ready again.</p>'); const pdf = await print.pdf(); await print.close();
  const page = await context.newPage(); await page.goto(base + '/dashboard.html'); await page.locator('#btn-new-doc-hub').click();
  const editor = page.getByRole('textbox', { name: 'Document editor', exact: true }); await page.locator('#editor-title').fill('Safe original'); await editor.fill('Keep this draft through an update.');
  // Remove only a reader in this test's disposable extension copy, after the
  // dashboard has loaded. This reproduces an old tab requesting a retired chunk.
  const chunks = path.join(extension, 'chunks');
  const readers = (await readdir(chunks)).filter(file => /^pdf-.*\.js$/.test(file));
  const reader = (await Promise.all(readers.map(async file => ({ file, size: (await readFile(path.join(chunks, file))).length })))).find(item => item.size < 20000)!;
  expect(reader).toBeTruthy();
  const original = path.resolve(chunks, reader.file), parked = original + '.unavailable';
  expect(original.startsWith(path.resolve(extension) + path.sep)).toBe(true);
  await rename(original, parked);
  try {
    await page.locator('#import-file-input').setInputFiles({ name: 'Recovered PDF.pdf', mimeType: 'application/pdf', buffer: pdf });
    await expect(page.locator('#import-status')).toContainText('couldn’t load its file reader');
    await expect(page.locator('#import-status')).toBeInViewport(); await expect(editor).toHaveText('Keep this draft through an update.');
  } finally { await rename(parked, original); }
  await page.getByRole('button', { name: 'Save and reload', exact: true }).click();
  await page.locator('.doc-card-title').filter({ hasText: 'Safe original' }).click(); await expect(editor).toHaveText('Keep this draft through an update.');
  await page.locator('#import-file-input').setInputFiles({ name: 'Recovered PDF.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(editor).toHaveText('The PDF reader is ready again.');
});
