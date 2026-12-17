import { chromium, expect, test, type BrowserContext, type Worker } from '@playwright/test';
import path from 'node:path';
import { DEFAULT_SETTINGS, CURRENT_DATA_CONSENT_VERSION } from '../../lib/settings/schema';

let context: BrowserContext, worker: Worker, base: string;
test.beforeEach(async ({}, info) => {
  const extension = path.resolve(process.env.INKWELL_EXTENSION_PATH || '.output/chrome-mv3');
  context = await chromium.launchPersistentContext(info.outputPath('profile'), {
    headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : { channel: 'chromium' }),
    viewport: { width: 1440, height: 960 }, args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  base = `chrome-extension://${new URL(worker.url()).host}`;
  await worker.evaluate(async settings => chrome.storage.local.set({ settings }), { ...DEFAULT_SETTINGS, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION });
});
test.afterEach(async () => context?.close());

test('sidebar switches saved drafts, follows headings and updates browser tab titles', async ({}, info) => {
  const page = await context.newPage(); await page.goto(base + '/dashboard.html');
  await page.locator('#btn-new-doc-hub').click();
  const editor = page.getByRole('textbox', { name: 'Document editor', exact: true });
  await page.locator('#editor-title').fill('A little curiosity');
  await expect(page).toHaveTitle('A little curiosity | My Inkwell');
  await editor.fill('The beginning'); await editor.press('ControlOrMeta+Home');
  await page.locator('#block-style').selectOption('1');
  await editor.press('End'); await editor.press('Enter'); await editor.press('ControlOrMeta+Alt+0');
  await editor.pressSequentially('A few words to get us started.');
  await editor.press('Enter'); await editor.pressSequentially('What comes next');
  await page.locator('#block-style').selectOption('2');
  await expect(page.locator('.sidebar-heading')).toHaveText(['The beginning', 'What comes next']);
  await page.locator('.sidebar-heading').first().click();
  await expect(page.locator('#block-style')).toHaveValue('1'); await expect(editor).toBeFocused();
  await page.locator('#btn-sidebar-new-doc').click();
  await expect(editor).toBeEmpty(); await page.locator('#editor-title').fill('Another idea');
  await editor.fill('This draft should survive switching immediately.');
  await page.locator('.sidebar-document').filter({ hasText: 'A little curiosity' }).click();
  await expect(editor).toContainText('A few words to get us started.');
  await expect(page.locator('.sidebar-document[aria-current=page]')).toHaveText('A little curiosity');
  await page.locator('.sidebar-document').filter({ hasText: 'Another idea' }).click();
  await expect(editor).toHaveText('This draft should survive switching immediately.');
  await page.locator('#editor-title').fill(''); await expect(page).toHaveTitle('Untitled document | My Inkwell');
  await page.locator('#editor-title').fill('Another idea');
  await page.locator('.sidebar-document').filter({ hasText: 'A little curiosity' }).click();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: info.outputPath('sidebar-desktop.png'), animations: 'disabled' });
  const expanded = (await editor.boundingBox())!.width;
  await page.locator('#btn-editor-sidebar').click();
  await expect(page.locator('.sidebar-documents')).not.toBeVisible();
  expect((await editor.boundingBox())!.width).toBeGreaterThan(expanded);
  await page.reload(); await expect(page.locator('#btn-sidebar-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.locator('#btn-sidebar-toggle').click();
  await page.locator('.sidebar-document').filter({ hasText: 'A little curiosity' }).click();
  await expect(page).toHaveTitle('A little curiosity | My Inkwell');
  await expect(page.locator('.sidebar-heading')).toHaveCount(2);
  for (const [nav, title] of [['nav-trash', 'Trash | My Inkwell'], ['nav-settings', 'Settings | My Inkwell'], ['nav-active-docs', 'My Inkwell']]) {
    await page.locator('#' + nav).click(); await expect(page).toHaveTitle(title!);
  }
  await page.locator('#nav-settings').click();
  await page.locator('.sidebar-document').filter({ hasText: 'A little curiosity' }).click();
  await expect(page.locator('#nav-active-docs')).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('#nav-settings')).not.toHaveAttribute('aria-current');
});

test('narrow drawer keeps keyboard focus contained and failed saves block document switching', async ({}, info) => {
  const page = await context.newPage(); await page.goto(base + '/dashboard.html');
  await page.locator('#btn-new-doc-hub').click(); await page.locator('#editor-title').fill('First draft');
  await page.locator('#btn-sidebar-new-doc').click(); await page.locator('#editor-title').fill('Second draft');
  const editor = page.getByRole('textbox', { name: 'Document editor', exact: true });
  await expect(page.locator('#save-status')).toHaveText('Saved');
  await page.evaluate(() => {
    const original = chrome.runtime.sendMessage.bind(chrome.runtime);
    (window as any).__restoreSend = () => chrome.runtime.sendMessage = original;
    chrome.runtime.sendMessage = ((message: any, ...args: any[]) => message?.t === 'documentWrite' ? Promise.resolve({ ok: false, error: 'Storage unavailable.' }) : (original as any)(message, ...args)) as typeof chrome.runtime.sendMessage;
  });
  await editor.fill('Keep these words safe.'); await expect(page.locator('#save-status')).toContainText('Couldn’t save');
  await page.locator('.sidebar-document').filter({ hasText: 'First draft' }).click();
  await expect(page).toHaveTitle('Second draft | My Inkwell'); await expect(editor).toHaveText('Keep these words safe.');
  await page.evaluate(() => (window as any).__restoreSend()); await page.locator('#btn-retry-save').click();
  await expect(page.locator('#save-status')).toHaveText('Saved');
  for (const size of [{ width: 720, height: 480 }, { width: 390, height: 700 }]) {
    await page.setViewportSize(size); await expect(page.locator('.sidebar-documents')).not.toBeVisible();
    await page.locator('#btn-editor-sidebar').click();
    await expect(page.getByRole('dialog', { name: 'Document navigation' })).toBeVisible();
    expect(await page.locator('.main-area').evaluate(el => (el as HTMLElement).inert)).toBe(true);
    await expect(page.locator('#btn-sidebar-toggle')).toBeFocused(); await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => !!document.activeElement?.closest('#document-sidebar'))).toBe(true);
    await page.keyboard.press('Tab'); await expect(page.locator('#btn-sidebar-toggle')).toBeFocused();
    await page.keyboard.press('Escape'); await expect(page.locator('#btn-editor-sidebar')).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.keyboard.press('ControlOrMeta+Backslash'); await expect(page.locator('.sidebar-documents')).toBeVisible();
    await page.screenshot({ path: info.outputPath(`sidebar-${size.width}.png`), animations: 'disabled' });
    await page.locator('.sidebar-document').filter({ hasText: 'First draft' }).click();
    await expect(page).toHaveTitle('First draft | My Inkwell'); await expect(page.locator('#sidebar-backdrop')).not.toBeVisible();
  }
});

test('popup recognises its own editor and returns to it without duplicating tabs', async ({}, info) => {
  const page = await context.newPage(); await page.goto(base + '/dashboard.html');
  await page.locator('#btn-new-doc-hub').click(); await page.locator('#editor-title').fill('My open draft');
  const editorTabId = await page.evaluate(async () => { const tab = await chrome.tabs.getCurrent(); await chrome.tabs.update(tab!.id!, { active: true }); return tab!.id!; });
  await expect.poll(async () => worker.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id)).toBe(editorTabId);
  // A real popup does not become the active tab. Keep the dashboard active and
  // load the popup in an inactive extension tab to exercise the real tabs API.
  const popupTab = await worker.evaluate(async url => chrome.tabs.create({ url, active: false }), base + '/popup.html');
  await expect.poll(() => context.pages().find(candidate => candidate.url() === base + '/popup.html')).toBeTruthy();
  const popup = context.pages().find(candidate => candidate.url() === base + '/popup.html')!;
  await popup.setViewportSize({ width: 360, height: 410 });
  await expect(popup.locator('#editor-notice')).toBeVisible(); await expect(popup.locator('#page-controls')).not.toBeVisible();
  await expect(popup.locator('#editor-notice-copy')).toContainText('review panel');
  for (const theme of ['light', 'dark'] as const) {
    await popup.emulateMedia({ colorScheme: theme }); await popup.evaluate(() => document.fonts.ready);
    await expect(popup.locator('#open-workspace')).toBeInViewport({ ratio: 1 }); await expect(popup.locator('#open-settings')).toBeInViewport({ ratio: 1 });
    await popup.screenshot({ path: info.outputPath(`editor-popup-${theme}.png`), animations: 'disabled' });
  }
  const count = context.pages().length;
  await popup.locator('#open-workspace').click();
  await expect.poll(async () => worker.evaluate(async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id)).toBe(editorTabId);
  expect(context.pages().length).toBeLessThanOrEqual(count);
  await expect(page).toHaveTitle('My open draft | My Inkwell');
  if (popupTab.id && !popup.isClosed()) await popup.close();
});
