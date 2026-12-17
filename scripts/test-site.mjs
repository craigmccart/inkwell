import { chromium, expect } from '@playwright/test';
import axe from 'axe-core';
import { pathToFileURL } from 'node:url';
import { readdir } from 'node:fs/promises';

const folder = '.output/site/';
const url = pathToFileURL(folder);
const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'chromium' });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 950 } });
  const problems = [];
  page.on('pageerror', error => problems.push(error.message));
  page.on('requestfailed', request => problems.push(request.url()));
  await page.route(/^https?:/, route => {
    problems.push(route.request().url());
    return route.abort();
  });
  await page.goto(new URL('index.html',url).href);
  const sample = page.locator('#sample');
  await expect(page.locator('#status')).toHaveText('1 of 2');
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: '.output/site-desktop.png' });
  await page.locator('#next').click();
  await expect(page.locator('#after')).toHaveText('have');
  await page.locator('#dismiss').click();
  await page.locator('#accept').focus();
  await page.keyboard.press('Enter');
  await expect(sample).toHaveValue(/receive/);
  await expect(page.locator('#clear')).toBeVisible();
  await page.locator('#undo').click();
  await expect(sample).toHaveValue(/recieve/);
  await page.locator('#undo').click();
  await expect(page.locator('#status')).toHaveText('2 of 2');
  await expect(page.locator('#accept')).toBeFocused();
  // Test two widely separated marks. A review action should reveal the
  // chosen word in the text box without dragging the entire web page.
  const paragraph = 'Thank you for your help with the report.\n';
  const longText = 'Please recieve the report.\n' + paragraph.repeat(40) + 'We should of left.';
  await sample.fill(longText);
  await expect(page.locator('#status')).toHaveText('1 of 2');
  await sample.press('ControlOrMeta+Home');
  await sample.press('Alt+Shift+g');
  await expect(page.locator('#accept')).toBeFocused();
  await expect(page.locator('#highlights mark.active')).toHaveText('recieve');
  await page.locator('#next').click();
  await expect(page.locator('#highlights mark.active')).toHaveText('of');
  expect(await page.locator('#highlights mark.active').evaluate(mark => {
    const area = mark.parentElement.getBoundingClientRect();
    const word = mark.getBoundingClientRect();
    return word.top >= area.top && word.bottom <= area.bottom;
  })).toBe(true);
  await page.locator('#accept').click();
  await expect(sample).toHaveValue(longText.replace('should of', 'should have'));
  await page.locator('#undo').click();
  await expect(sample).toHaveValue(longText);
  await expect(page.locator('#status')).toHaveText('2 of 2');
  await sample.fill('She dont know if youre ready.');
  await expect(page.locator('#after')).toHaveText("doesn't");
  await page.locator('#accept').click();
  await page.locator('#accept').click();
  await expect(sample).toHaveValue("She doesn't know if you're ready.");
  await sample.fill('We should of left by now.');
  await expect(page.locator('#after')).toHaveText('have');
  await page.locator('#accept').click();
  await expect(sample).toHaveValue('We should have left by now.');
  await sample.fill('Email teh@example.com for details.');
  await expect(page.locator('#status')).toHaveText('Offline check complete');
  await page.locator('#reset').click();
  await expect(page.locator('#status')).toHaveText('1 of 2');
  for (const colorScheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize(colorScheme === 'dark' ? { width: 390, height: 844 } : { width: 1440, height: 950 });
    for (const name of (await readdir(folder)).filter(f => f.endsWith('.html'))) {
      await page.goto(new URL(name,url).href);
      await page.evaluate(() => document.fonts.ready);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name).toBe(true);
      expect(await page.evaluate(() => [...document.images].every(img => img.naturalWidth > 0 || img.loading === 'lazy')),name).toBe(true);
      if (name === 'index.html' && colorScheme === 'dark') {
        await page.locator('#try').scrollIntoViewIfNeeded();
        await page.screenshot({ path: '.output/site-mobile.png' });
      }
      await page.evaluate(axe.source);
      const violations = await page.evaluate(async () => {
        const result = await window.axe.run(document, {
          // The page already loaded its stylesheet. Browsers block a second
          // JavaScript fetch of file:// CSS from the audit tool.
          preload: false,
          runOnly: {type: 'tag', values: ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice']},
        });
        return result.violations.map(v => [v.id, v.nodes.map(n => [n.target, n.failureSummary])]);
      });
      expect(violations, name + ' in ' + colorScheme).toEqual([]);
    }
  }
  expect(problems).toEqual([]);
  console.log('Offline demo, long samples, edits, undo, keyboard and light/dark accessibility checks passed without remote requests.');
} finally {
  await browser.close();
}
