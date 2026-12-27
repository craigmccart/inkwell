import { expect, test } from '@playwright/test';
import { launchExtension } from '../helpers/extension';

test('keyboard review stays in a focus-trapped composer and follows its scrolling text', async ({}, info) => {
  const { context, base } = await launchExtension(info);
  try {
    const page = await context.newPage();
    await page.goto(base + '/options.html');
    await page.locator('#data-consent').check();
    await page.locator('#save-btn').click();
    await expect(page.locator('#save-result')).toContainText('Offline');

    // A local composer treats any focus outside the dialog as an escape.
    // Its transformed, clipped ancestors also establish a fixed positioning context.
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: `<!doctype html>
      <style>
        section { transform:translate(180px,90px); width:440px; overflow:hidden }
        [role=dialog] { height:210px; overflow:auto; transform:translateZ(0) }
        #editor { font:20px/30px Arial; min-height:400px; margin:65px 20px }
      </style>
      <section><div role="dialog" aria-label="Create post">
        <button id="close">Close</button>
        <div contenteditable="true" role="textbox" id="editor" aria-label="Post"></div>
      </div></section>
      <textarea aria-label="Outside"></textarea>
      <script>
        const dialog = document.querySelector('[role=dialog]');
        const closeButton = document.querySelector('#close');
        document.addEventListener('focusin', event => {
          if (!dialog.hidden && !dialog.contains(event.target)) {
            document.body.dataset.escaped = 'true';
            closeButton.focus();
          }
        }, true);
        closeButton.onclick = () => { dialog.hidden = true; };
      </script>` }));
    await page.goto('https://composer.example.test/');
    const field = page.getByRole('textbox', { name: 'Post' });
    const dialog = page.getByRole('dialog', { name: 'Create post' });
    const cdp = await context.newCDPSession(page);
    const buttons = async () => (await cdp.send('Accessibility.getFullAXTree')).nodes
      .filter(n => !n.ignored && n.role?.value === 'button');
    const focused = async () => (await buttons()).find(n =>
      n.properties?.some(p => p.name === 'focused' && p.value.value))?.name?.value;
    const apply = 'Apply change from recieve to receive. Spelt r, e, c, e, i, v, e.';
    await field.focus();
    await expect(page.locator('inkwell-overlay')).toBeAttached();
    await page.keyboard.type('I will recieve it.');
    await expect.poll(async () => (await buttons()).map(n => n.name?.value)).toContain('Review suggestions');
    await page.keyboard.press('Alt+Shift+g');
    await expect.poll(focused).toBe(apply);
    await page.keyboard.press('Tab');
    await expect.poll(focused).toBe('Dismiss');
    await page.keyboard.press('Escape');
    await expect(field).toBeFocused();
    await expect(field).toHaveText('I will recieve it.');
    expect(await page.locator('inkwell-overlay').evaluate(el => el.shadowRoot)).toBeNull();
    await expect(field.locator('inkwell-overlay')).toHaveCount(0);

    // The first tab stop after the field is its underline. It should remain
    // focused and clickable at the new word position when the modal scrolls.
    await page.keyboard.press('Tab');
    await expect.poll(focused).toBe('Spelling suggestion. Activate to review.');
    await dialog.evaluate(el => { el.scrollTop = 40; });
    await expect.poll(() => field.evaluate(el => {
      const range = document.createRange();
      range.setStart(el.firstChild!, 7);
      range.setEnd(el.firstChild!, 14);
      const rect = range.getBoundingClientRect();
      return document.elementFromPoint(rect.left + 5, rect.bottom - 1)?.localName;
    })).toBe('inkwell-overlay');
    await expect.poll(focused).toBe('Spelling suggestion. Activate to review.');
    await page.keyboard.press('Enter');
    await expect.poll(focused).toBe(apply);
    // Scrolling the anchor out of the clipped area should close the card
    // without abandoning the review or scrolling it back into view.
    await dialog.evaluate(el => { el.scrollTop = 160; });
    await expect(field).toBeFocused();
    await expect.poll(() => dialog.evaluate(el => el.scrollTop)).toBe(160);
    await dialog.evaluate(el => { el.scrollTop = 0; });
    await expect.poll(async () => (await buttons()).map(n => n.name?.value)).toContain('Review suggestions');
    await page.keyboard.press('Alt+Shift+g');
    await expect.poll(focused).toBe(apply);
    await page.keyboard.press('Enter');
    await expect(field).toHaveText('I will receive it.');
    await expect(page.locator('body')).not.toHaveAttribute('data-escaped', 'true');
    await page.getByRole('button', { name: 'Close' }).click();
    const outside = page.getByRole('textbox', { name: 'Outside' });
    await outside.focus();
    await expect(page.locator('html > inkwell-overlay')).toHaveCount(1);
    await page.keyboard.type('I will recieve it.');
    await expect.poll(async () => (await buttons()).map(n => n.name?.value)).toContain('Review suggestions');
    await page.keyboard.press('Alt+Shift+g');
    await expect.poll(focused).toBe(apply);
  } finally {
    await context.close();
  }
});
