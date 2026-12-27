import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { build } from 'esbuild';
import axe from 'axe-core';
import { launchExtension } from '../helpers/extension';

async function checkAccessibility(page: Page, surface: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(axe.source);
  const violations = await page.evaluate(async () => {
    const engine = (window as unknown as { axe: typeof import('axe-core') }).axe;
    const results = await engine.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] },
    });
    return results.violations.map(rule => [rule.id, rule.nodes.map(n => [n.target, n.failureSummary])]);
  });
  expect(violations, surface).toEqual([]);
}

async function tabTo(page: Page, selector: string) {
  const target = page.locator(selector);
  for (let i = 0; i < 30; i++) {
    if (await target.evaluate(el => el === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}

for (const theme of ['light', 'dark'] as const) {
  test('keyboard setup and review in ' + theme + ' mode', async ({}, info) => {
    test.setTimeout(90_000);
    const { context, base } = await launchExtension(info, { viewport: { width: 1280, height: 800 } });
    try {
      const page = await context.newPage();
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.goto(base + '/options.html');
      await expect(page.locator('#privacy-consent-title')).toBeFocused();
      await expect(page.locator('#data-consent')).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#save-btn')).toBeInViewport({ ratio: 1 });
      await checkAccessibility(page, 'First run');
      await page.keyboard.press('Tab');
      await expect(page.locator('#data-consent')).toBeFocused();
      await page.keyboard.press('Space');
      await tabTo(page, '#save-btn');
      await page.keyboard.press('Enter');
      await expect(page.locator('#save-result')).toContainText('Offline');
      await expect(page.locator('#save-btn')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.locator('#open-workspace')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('#btn-new-doc-hub')).toBeVisible();
      await checkAccessibility(page, 'Library');
      await tabTo(page, '#btn-new-doc-hub');
      await page.keyboard.press('Enter');
      await expect(page.locator('#editor-title')).toBeVisible();
      await tabTo(page, '[role=textbox][aria-label="Document editor"]');
      await page.keyboard.type('We should of left. I will recieve it.');
      await expect(page.locator('#review-announcement')).toContainText('2 suggestions');
      await checkAccessibility(page, 'Document with corrections');
      await tabTo(page, '[data-review=suggestions]');
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('[data-review=goals]')).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('[data-review=suggestions]')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.locator('[data-filter=all]')).toBeFocused();
      await page.keyboard.press('End');
      await expect(page.locator('[data-filter=spelling]')).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Accept change from recieve to receive' })).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('textbox', { name: 'Document editor' })).toHaveText('We should of left. I will receive it.');
      await expect(page.locator('#review-announcement')).toHaveText('1 suggestion to review');
      await expect(page.locator('[data-review=suggestions]')).toBeFocused();
      await expect(page.locator('[data-filter=all]')).toHaveAttribute('aria-selected', 'true');
      await page.keyboard.press('Tab');
      await expect(page.locator('[data-filter=all]')).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(page.locator('.btn-accept-suggestion')).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(page.locator('.btn-dismiss-suggestion')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.locator('[data-review=suggestions]')).toBeFocused();
      await expect(page.locator('.suggestion-card')).toHaveCount(0);
      await expect(page.getByRole('textbox', { name: 'Document editor' })).toHaveText('We should of left. I will receive it.');
      await page.locator('#nav-settings').click();
      await checkAccessibility(page, 'Workspace settings');
      await page.goto(base + '/options.html');
      await page.locator('#checking-mode').selectOption('ai-assisted');
      await page.locator('.private-instructions summary').click();
      // Capture the exact text without touching the computer's clipboard.
      await page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true, value: { writeText: async (text: string) => {document.body.dataset.copied = text;} },
        });
      });
      await page.locator('#copy-private-setup').click();
      await expect(page.locator('#private-setup-status')).toContainText('Copied.');
      expect(await page.locator('body').getAttribute('data-copied')).toBe([
        '$env:OLLAMA_NO_CLOUD = "1"', '$env:OLLAMA_HOST = "127.0.0.1:11439"',
        '$env:OLLAMA_ORIGINS = "' + base + '"', 'ollama serve',
      ].join('\n'));
      await page.locator('#private-address').click();
      await expect(page.locator('#base-url')).toHaveValue('http://127.0.0.1:11439');
      await checkAccessibility(page, 'Local model settings');
      await page.setViewportSize({ width: 350, height: 600 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.goto(base + '/popup.html');
      await expect(page.locator('#issue-line')).toBeVisible();
      await expect(page.locator('#site-row')).toBeHidden();
      await checkAccessibility(page, 'Toolbar');
    } finally {
      await context.close();
    }
  });
}

async function accessibleNames(session: CDPSession) {
  const { nodes } = await session.send('Accessibility.getFullAXTree');
  return nodes.filter(n => !n.ignored && n.role?.value === 'button').map(n => String(n.name?.value));
}

async function openReview(page: Page, session: CDPSession) {
  await expect.poll(() => accessibleNames(session)).toContain('Review suggestions');
  await page.keyboard.press('Alt+Shift+g');
  await expect.poll(() => accessibleNames(session)).toContain('Apply change from recieve to receive. Spelt r, e, c, e, i, v, e.');
}

test('a cloud-enabled local service receives no writing and offline review stays useful', async ({}, info) => {
  const { context, base } = await launchExtension(info);
  const requests: string[] = [];
  const bodies: string[] = [];
  const server = createServer((req, res) => {
    requests.push(req.method + ' ' + req.url);
    req.on('data', body => bodies.push(String(body)));
    res.writeHead(200, {'Content-Type': 'application/json', 'Access-Control-Allow-Origin': base});
    res.end(JSON.stringify({cloud: {disabled: false}}));
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test port');
    const page = await context.newPage();
    await page.goto(base + '/options.html');
    await page.locator('#data-consent').check();
    await page.locator('#checking-mode').selectOption('ai-assisted');
    await page.locator('#base-url').fill('http://127.0.0.1:' + address.port);
    await page.locator('#save-btn').click();
    await expect(page.locator('#save-result')).toContainText('OLLAMA_NO_CLOUD');
    const setupRequests = requests.length;
    await page.locator('#open-workspace').click();
    await page.locator('#btn-new-doc-hub').click();
    const editor = page.getByRole('textbox', {name: 'Document editor', exact: true});
    await editor.fill('I will recieve the private notes.');
    await expect(page.locator('.checker-partial')).toContainText('Contextual check incomplete');
    await expect(page.locator('.suggestion-card')).toContainText('receive');
    await expect(page.locator('#writing-pulse')).toHaveAttribute('data-state', 'partial');
    await checkAccessibility(page, 'Offline fallback with a blocked provider');
    await page.locator('.btn-accept-suggestion').click();
    await expect(editor).toHaveText('I will receive the private notes.');
    await expect(page.locator('.checker-partial')).toContainText('OLLAMA_NO_CLOUD');
    await expect(page.locator('#writing-pulse')).toHaveAttribute('data-state', 'partial');
    await expect(page.locator('#suggestions-empty')).toBeHidden();
    expect(requests.length).toBeGreaterThan(setupRequests);
    expect([...new Set(requests)]).toEqual(['GET /api/status']);
    expect(bodies).toEqual([]);
  } finally {
    await context.close();
    server.closeAllConnections();
    server.close();
  }
});

test('HTTP fields, keyboard review and real Lexical history work without a model', async ({}, info) => {
  const { context, base, worker } = await launchExtension(info);
  try {
    const manifest = await worker.evaluate(() => chrome.runtime.getManifest());
    expect(manifest.permissions?.slice().sort()).toEqual(['activeTab', 'storage', 'unlimitedStorage']);
    expect(manifest.host_permissions?.slice().sort()).toEqual(['http://127.0.0.1/*', 'http://localhost/*']);
    expect(manifest.optional_host_permissions ?? []).toEqual([]);
    expect(manifest.content_scripts?.flatMap(script => script.matches ?? []).sort())
      .toEqual(['http://*/*', 'https://*/*']);
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base + '/options.html');
    await page.locator('#data-consent').check();
    await page.locator('#save-btn').click();
    await expect(page.locator('#save-result')).toContainText('Offline');
    const lexical = await build({
      entryPoints: ['tests/fixtures/lexical.ts'], write: false, bundle: true,
      platform: 'browser', minify: true, define: { 'process.env.NODE_ENV': '"production"' },
    });
    await page.route('http://inkwell.test/**', route => route.fulfill({
      contentType: 'text/html',
      body: '<!DOCTYPE html><style>textarea,#composer{display:block;width:520px;height:130px;font:18px/1.5 Arial;padding:12px;margin:4px 0}body{padding:60px}button{height:36px;width:100%}section{width:550px}p{margin:0}</style>' +
        '<section><textarea aria-label="Draft" id="draft"></textarea><button id="save">Save draft</button>' +
        '<div id="composer" contenteditable="true" spellcheck="false" role="textbox"></div>' +
        '<output id="saved"></output></section>' +
        '<div id="settling" contenteditable="true" spellcheck="false" role="textbox" data-lexical-editor="true">' +
        '<p><span data-lexical-text="true">We should of packed the picnic basket</span></p></div>' +
        '<script>' + lexical.outputFiles[0]!.text + '</script>',
    }));
    const session = await context.newCDPSession(page);
    await page.goto('http://inkwell.test/');
    expect(await page.evaluate(() => window.isSecureContext)).toBe(false);
    const draft = page.locator('#draft');
    await draft.click();
    await expect(page.locator('inkwell-overlay')).toBeAttached();
    await draft.evaluate(el => el.addEventListener('input', () => performance.mark('draft-input')));
    await page.keyboard.type('I will recieve it.');
    await expect.poll(() => accessibleNames(session), {intervals:[40]}).toContain('Review suggestions');
    const latency = await page.evaluate(() =>
      Math.round(performance.now() - performance.getEntriesByName('draft-input').at(-1)!.startTime));
    console.log('First offline review available after last input, including pause (ms)', latency);
    expect(latency).toBeGreaterThanOrEqual(450);
    // An injected launcher must not take clicks from either end of a site control.
    expect(await page.locator('#save').evaluate(el => {
      const r = el.getBoundingClientRect();
      return [r.left + 12, r.right - 16].every(x => document.elementFromPoint(x, r.top + 16) === el);
    })).toBe(true);
    // Click the word itself, above the thin underline. Hover alone must
    // leave both focus and the native caret alone.
    const word = await draft.evaluate(el => {
      const style = getComputedStyle(el);
      const canvas = document.createElement('canvas').getContext('2d')!;
      canvas.font = style.fontSize + ' ' + style.fontFamily;
      const r = el.getBoundingClientRect();
      return {
        x: r.x + el.clientLeft + parseFloat(style.paddingLeft) + canvas.measureText('I will rec').width,
        y: r.y + el.clientTop + parseFloat(style.paddingTop) + parseFloat(style.lineHeight) / 2,
      };
    });
    await page.mouse.move(word.x, word.y);
    await page.waitForTimeout(550);
    expect(await accessibleNames(session)).not.toContain('Apply change from recieve to receive. Spelt r, e, c, e, i, v, e.');
    await expect(draft).toBeFocused();
    await page.mouse.click(word.x, word.y);
    await expect.poll(() => accessibleNames(session)).toContain('Apply change from recieve to receive. Spelt r, e, c, e, i, v, e.');
    await page.keyboard.press('Escape');
    await expect(draft).toBeFocused();
    await openReview(page, session);
    await page.keyboard.press('Escape');
    await expect(draft).toBeFocused();
    await openReview(page, session);
    await page.keyboard.press('Enter');
    await expect(draft).toHaveValue('I will receive it.');
    await page.keyboard.press('ControlOrMeta+z');
    await expect(draft).toHaveValue('I will recieve it.');
    await openReview(page, session);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(draft).toBeFocused();
    await expect.poll(() => accessibleNames(session)).not.toContain('Review suggestions');
    await expect(draft).toHaveValue('I will recieve it.');

    // Returning to the same field must not revive a dismissed correction.
    await page.locator('#save').focus();
    await draft.focus();
    await draft.press('ControlOrMeta+End');
    await page.keyboard.type(' Please check teh details.');
    await expect.poll(() => accessibleNames(session)).toContain('Review suggestions');
    await page.keyboard.press('Alt+Shift+g');
    await expect.poll(() => accessibleNames(session)).toContain('Apply change from teh to the. Spelt t, h, e.');
    await page.keyboard.press('Escape');

    const field = page.locator('#composer');
    await field.click();
    await field.press('ControlOrMeta+End');
    await page.keyboard.type('I will recieve it.');
    await expect(page.locator('#saved')).toHaveText('My notes I will recieve it.');
    await openReview(page, session);
    await page.keyboard.press('Enter');
    await expect(page.locator('#saved')).toHaveText('My notes I will receive it.');
    await expect(field.locator('strong')).toHaveText('My notes');
    // Undo after the post-Apply check, when there is no pending typing timer.
    await page.waitForTimeout(650);
    expect(await accessibleNames(session)).not.toContain('Review suggestions');
    await field.press('ControlOrMeta+z');
    await expect(page.locator('#saved')).toHaveText('My notes I will recieve it.');
    await expect(field.locator('strong')).toHaveText('My notes');
    await openReview(page, session);
    await page.keyboard.press('Escape');

    // Simulate an editor committing its model after the browser's trusted input.
    const settling = page.locator('#settling');
    await settling.focus();
    await settling.evaluate(el => el.dispatchEvent(new InputEvent('input', { bubbles: true })));
    await settling.press('ControlOrMeta+z');
    await page.waitForTimeout(650);
    expect(await accessibleNames(session)).not.toContain('Review suggestions');
    await settling.evaluate(el => el.addEventListener('input', () => {
      setTimeout(() => {
        const text = document.createTextNode('I will recieve it. ' + el.textContent);
        el.querySelector('span')!.replaceChildren(text);
        window.getSelection()!.collapse(text, text.data.indexOf(' of ') + 2);
      }, 30);
    }, { once: true }));
    await settling.press('ControlOrMeta+End');
    await page.keyboard.type('.');
    await expect(settling).toHaveText('I will recieve it. We should of packed the picnic basket.');
    await expect.poll(() => accessibleNames(session)).toContain('Review suggestions');
    await page.keyboard.press('Alt+Shift+g');
    await expect.poll(() => accessibleNames(session)).toContain('Apply change from of to have');
    await page.keyboard.press('Enter');
    await expect(settling).toHaveText('I will recieve it. We should have packed the picnic basket.');
    await page.locator('#save').focus();
    await page.waitForTimeout(650);
    expect(await accessibleNames(session)).not.toContain('Review suggestions');
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
