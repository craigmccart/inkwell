import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import { launchExtension } from '../helpers/extension';

test('a scrolling Lexical dialog keeps review, undo and dismissal inside its focus trap', async ({}, info) => {
  const { context, base } = await launchExtension(info, { viewport: { width: 1449, height: 598 } });
  try {
    const page = await context.newPage();
    await page.goto(base + '/options.html');
    await page.locator('#data-consent').check();
    await page.locator('#save-btn').click();
    await expect(page.locator('#save-result')).toContainText('Offline');
    const lexical = await build({
      entryPoints: ['tests/fixtures/lexical.ts'], bundle: true, write: false,
      platform: 'browser', minify: true, define: { 'process.env.NODE_ENV': '"production"' },
    });
    await page.route('http://inkwell.test/**', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8">
        <style>
          [role=dialog] { position:fixed;left:50%;top:85px;transform:translateX(-50%);width:500px;overflow:hidden }
          #scroll { height:154px;overflow:hidden auto;margin:12px 0 }
          #composer { margin:4px 16px;font:20px/28px Arial;white-space:pre-wrap;word-break:break-word }
          p { margin:0 0 12px }
        </style>
        <section role="dialog" aria-modal="true" aria-label="Create post">
          <button id="close">Close</button>
          <div id="scroll">
            <div id="composer" role="textbox" contenteditable="true" aria-label="Post" spellcheck="false"></div>
          </div>
        </section>
        <output hidden id="saved"></output>
        <script>
          const dialog = document.querySelector('[role=dialog]');
          document.addEventListener('focusin', event => {
            if (!dialog.contains(event.target)) {
              dialog.dataset.escaped = 'true';
              document.getElementById('close').focus();
            }
          }, true);
        </script>
        <script>${lexical.outputFiles[0]!.text}</script>`,
    }));
    await page.goto('http://inkwell.test/lexical-modal');
    const field = page.getByRole('textbox', { name: 'Post' });
    const scroller = page.locator('#scroll');
    const saved = page.locator('#saved');
    const cdp = await context.newCDPSession(page);
    const buttons = async () => (await cdp.send('Accessibility.getFullAXTree')).nodes
      .filter(n => !n.ignored && n.role?.value === 'button');
    const focused = async () => (await buttons()).find(n =>
      n.properties?.some(p => p.name === 'focused' && p.value.value))?.name?.value;
    const hasMark = async () => (await buttons()).some(n =>
      n.name?.value === 'Grammar suggestion. Activate to review.');
    const review = async () => {
      await expect.poll(hasMark).toBe(true);
      await page.keyboard.press('Alt+Shift+g');
      await expect.poll(focused).toBe('Apply change from of to have');
    };

    await expect(field.locator('strong')).toHaveText('My notes');
    await field.focus();
    await expect(page.locator('[role=dialog] > inkwell-overlay')).toBeAttached();
    await page.keyboard.press('ControlOrMeta+End');
    const paragraphs = Array(8).fill('We took a walk by the river and stopped for lunch.');
    for (const line of paragraphs) {
      await page.keyboard.insertText(line);
      await page.keyboard.press('Enter');
    }
    const draft = ['My notes', ...paragraphs, 'We should of packed the picnic basket.'].join('\n\n');
    await page.keyboard.type('We should of packed the picnic basket.');
    await expect(saved).toHaveText(draft);
    await scroller.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await expect.poll(() => scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(154);
    await expect.poll(hasMark).toBe(true);
    await scroller.evaluate(el => { el.scrollTop = 0; });
    await expect.poll(hasMark).toBe(false);
    await scroller.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await review();
    await page.keyboard.press('Enter');
    await expect(saved).toHaveText(draft.replace('should of', 'should have'));
    await expect(field).toBeFocused();
    await expect.poll(hasMark).toBe(false);

    // Let the post-Apply debounce finish before exercising Lexical's own history.
    await page.waitForTimeout(650);
    await page.keyboard.press('ControlOrMeta+z');
    await expect(saved).toHaveText(draft);
    await review();
    await page.keyboard.press('Tab');
    await expect.poll(focused).toBe('Dismiss');
    await page.keyboard.press('Enter');
    await expect(field).toBeFocused();
    await expect.poll(hasMark).toBe(false);
    await expect(saved).toHaveText(draft);
    await expect(field.locator('strong')).toHaveText('My notes');
    await expect(field.locator('p')).toHaveCount(paragraphs.length + 2);
    await expect(page.getByRole('dialog', { name: 'Create post' })).not.toHaveAttribute('data-escaped', 'true');
  } finally {
    await context.close();
  }
});
