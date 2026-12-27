import { expect, test } from '@playwright/test';
import { launchExtension } from '../helpers/extension';

test('only the Gmail message body may opt out of native spelling and still get review', async ({}, info) => {
  const { context, base } = await launchExtension(info);
  try {
    const page = await context.newPage();
    await page.goto(base + '/options.html');
    await page.locator('#data-consent').check();
    await page.locator('#save-btn').click();
    await expect(page.locator('#save-result')).toContainText('Offline');

    // Serve a local fixture for both origins. No Google account or live site.
    const attrs = 'role="textbox" g_editable="true" contenteditable="true" spellcheck="false"';
    const fixture = `<!doctype html><meta charset="utf-8">
      <div ${attrs} aria-label="To recipients"></div>
      <div ${attrs} aria-multiline="true" aria-label="Security code"></div>
      <div data-inkwell-disable><div ${attrs} aria-multiline="true" aria-label="Excluded"></div></div>
      <div ${attrs} aria-multiline="true" aria-label="Message Body"><div><b>Blue picnic notes</b></div><div><br></div></div>`;
    await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: fixture }));
    const body = page.getByRole('textbox', { name: 'Message Body' });
    await page.goto('https://mail.google.com.example.test/compose');
    await body.click();
    await expect(page.locator('inkwell-overlay')).toHaveCount(0);
    await page.goto('https://mail.google.com/mail/compose');
    for (const name of ['To recipients', 'Security code', 'Excluded']) {
      await page.getByRole('textbox', { name }).click();
      await expect(page.locator('inkwell-overlay')).toHaveCount(0);
    }
    await body.evaluate(el => {
      // The composer consumes its own events before bubble listeners can run.
      el.addEventListener('input', event => event.stopImmediatePropagation());
      el.addEventListener('keydown', event => event.stopImmediatePropagation());
    });
    await body.click();
    await expect(page.locator('inkwell-overlay')).toBeAttached();
    await body.press('ControlOrMeta+End');
    await page.keyboard.type('Did you recieve the blue map?');
    const cdp = await context.newCDPSession(page);
    const names = async () => (await cdp.send('Accessibility.getFullAXTree')).nodes.map(n => n.name?.value);
    await expect.poll(names).toContain('Review suggestions');
    await body.press('Alt+Shift+g');
    await expect.poll(names).toContain('Apply change from recieve to receive. Spelt r, e, c, e, i, v, e.');
    await page.keyboard.press('Enter');
    await expect(body).toContainText('Did you receive the blue map?');
    await expect(body.locator('b')).toHaveText('Blue picnic notes');
    await body.press('ControlOrMeta+z');
    await expect(body).toContainText('Did you recieve the blue map?');
    await expect(body.locator('b')).toHaveText('Blue picnic notes');
    await expect.poll(names).toContain('Review suggestions');
    await body.press('Alt+Shift+g');
    await expect.poll(names).toContain('Apply change from recieve to receive. Spelt r, e, c, e, i, v, e.');
    await page.keyboard.press('Enter');
    await expect(body).toContainText('Did you receive the blue map?');
    await body.press('ControlOrMeta+End');
    await page.keyboard.type(' We should of left.');
    await expect.poll(names).toContain('Review suggestions');
    await body.press('Alt+Shift+g');
    await expect.poll(names).toContain('Apply change from of to have');
    await page.keyboard.press('Enter');
    await expect(body).toContainText('Did you receive the blue map? We should have left.');
    await expect(body.locator('b')).toHaveText('Blue picnic notes');
  } finally {
    await context.close();
  }
});
