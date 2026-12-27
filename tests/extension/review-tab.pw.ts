import { expect, test } from '@playwright/test';
import { launchExtension } from '../helpers/extension';

test('Tab reaches a marked word before a site control, even when the badge has no space', async ({}, info) => {
  const { context, base } = await launchExtension(info, { viewport: { width: 420, height: 360 } });
  try {
    const page = await context.newPage();
    await page.goto(base + '/options.html');
    await page.locator('#data-consent').check();
    await page.locator('#save-btn').click();
    await expect(page.locator('#save-result')).toContainText('Offline');
    // A full-width field with controls immediately above/below leaves no safe
    // gap for a badge. A page listener reserves the normal review shortcut.
    await page.route('http://inkwell.test/**', route => route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><html lang="en"><style>
        body { margin:0 } button, textarea { display:block; box-sizing:border-box; width:100%; height:48px }
        textarea { font:20px/28px Arial; height:154px }
        #site { position:fixed; inset:auto 0 0 auto }
        </style>
        <button>Back</button><textarea aria-label="Draft"></textarea><button>Continue</button>
        <div popover="manual" id="site">Site notice</div>
        <script>
          document.getElementById('site').showPopover();
          document.addEventListener('keydown', event => {
            if (event.code === 'KeyG' && event.altKey && event.shiftKey) event.preventDefault();
          }, true);
        </script>`,
    }));
    await page.goto('http://inkwell.test/review');
    const field = page.getByRole('textbox', { name: 'Draft' });
    const next = page.getByRole('button', { name: 'Continue' });
    const cdp = await context.newCDPSession(page);
    const tree = async () => (await cdp.send('Accessibility.getFullAXTree')).nodes.filter(n => !n.ignored);
    const focused = async () => (await tree()).find(n =>
      n.role?.value === 'button' && n.properties?.some(p => p.name === 'focused' && p.value.value))?.name?.value;
    await field.focus();
    await expect(page.locator('inkwell-overlay')).toBeAttached();
    await page.keyboard.type('I will recieve it.');
    await expect.poll(async () => (await tree()).filter(n => n.role?.value === 'StaticText')
      .map(n => n.name?.value)).toContain('Check complete. 1 suggestion. Offline dictionary and rules only.');
    await page.keyboard.press('Alt+Shift+g');
    await expect(field).toBeFocused();
    await page.keyboard.press('Tab');
    await expect.poll(focused).toBe('Spelling suggestion. Activate to review.');
    await page.keyboard.press('Space');
    await expect.poll(focused).toBe('Apply change from recieve to receive. Spelt r, e, c, e, i, v, e.');
    await page.keyboard.press('Escape');
    await expect.poll(focused).toBe('Spelling suggestion. Activate to review.');
    await page.keyboard.press('Shift+Tab');
    await expect(field).toBeFocused();
    // Windows assistive input can report the letter without a physical key code.
    // The site above reserves physical KeyG. Do not steal other keys or modifiers.
    const sendKey = async (key: string, code: string, modifiers: number) => {
      await cdp.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, modifiers });
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers });
    };
    const altShift = 1 | 8;
    await sendKey('G', 'KeyH', altShift);
    await sendKey('G', '', altShift | 2);
    await sendKey('H', '', altShift);
    await expect(field).toBeFocused();
    await sendKey('G', '', altShift);
    await expect.poll(focused).toBe('Apply change from recieve to receive. Spelt r, e, c, e, i, v, e.');
    await page.keyboard.press('Escape');
    await expect(field).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await expect(next).toBeFocused();
    await expect(page.locator('#site')).toBeVisible();
    await expect(field).toHaveValue('I will recieve it.');
  } finally {
    await context.close();
  }
});
