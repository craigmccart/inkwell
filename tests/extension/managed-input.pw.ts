import { expect, test } from '@playwright/test';
import { launchExtension } from '../helpers/extension';

test('managed editors can commit text without input but cannot trigger review from intent alone', async ({}, info) => {
  const { context, base } = await launchExtension(info);
  try {
    const page = await context.newPage();
    await page.goto(base + '/options.html');
    await page.locator('#data-consent').check();
    await page.locator('#save-btn').click();
    await expect(page.locator('#save-result')).toContainText('Offline');
    await page.route('http://inkwell.test/**', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta charset="utf-8">
        <div id="editor" contenteditable="true" role="textbox" spellcheck="false"></div>
        <button>Leave editor</button>`,
    }));
    await page.goto('http://inkwell.test/managed');
    const field = page.getByRole('textbox');
    const session = await context.newCDPSession(page);
    const names = async () => (await session.send('Accessibility.getFullAXTree')).nodes
      .filter(n => !n.ignored && n.role?.value === 'button').map(n => n.name?.value);

    await field.focus();
    await expect(page.locator('inkwell-overlay')).toHaveCount(0);
    await field.evaluate(el => {
      // Editors can finish mounting after focus. Use a real browser insertion
      // instead of reading or writing the computer's clipboard.
      el.setAttribute('data-lexical-editor', 'true');
      el.addEventListener('beforeinput', event => {
        event.preventDefault();
        event.stopImmediatePropagation();
        const value = (event as InputEvent).data;
        if (value === 'cancel') return;
        if (!value) return;
        const text = document.createTextNode(value === 'unrelated' ? 'I will recieve it.' : value);
        el.replaceChildren(text);
        window.getSelection()!.collapse(text, text.length);
      });
    });
    await page.keyboard.insertText('cancel');
    await field.evaluate(el => {
      el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true }));
      el.dispatchEvent(new InputEvent('beforeinput', {
        bubbles: true, inputType: 'insertText', data: 'I will recieve it.',
      }));
      el.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });
    await page.waitForTimeout(650);
    expect(await names()).not.toContain('Review suggestions');
    await field.evaluate(el => el.replaceChildren());
    await page.keyboard.insertText('unrelated');
    await page.waitForTimeout(650);
    expect(await names()).not.toContain('Review suggestions');
    // A prefilled field still needs a native edit even if a page handles
    // a trusted intent and replaces its text nodes at the same caret.
    await page.keyboard.insertText('I will recieve another draft.');
    await page.waitForTimeout(650);
    expect(await names()).not.toContain('Review suggestions');
    await field.evaluate(el => el.replaceChildren());
    await page.keyboard.insertText('We should of left.');
    await expect(field).toHaveText('We should of left.');
    await expect.poll(names).toContain('Review suggestions');
    await field.press('Alt+Shift+g');
    await expect.poll(names).toContain('Apply change from of to have');
    await page.keyboard.press('Escape');
    await page.keyboard.insertText('I will recieve it.');
    await expect(field).toHaveText('I will recieve it.');
    await expect.poll(names).toContain('Review suggestions');
    await field.press('Alt+Shift+g');
    await expect.poll(names).toContain('Apply change from recieve to receive. Spelt r, e, c, e, i, v, e.');
    await page.keyboard.press('Escape');
    await page.keyboard.insertText('I will recieve the parcel.');
    await page.getByRole('button', { name: 'Leave editor' }).focus();
    await page.waitForTimeout(650);
    expect(await names()).not.toContain('Review suggestions');
  } finally {
    await context.close();
  }
});
