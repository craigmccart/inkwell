import { chromium, expect } from '@playwright/test';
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
  await sample.fill('We should of left by now.');
  await expect(page.locator('#after')).toHaveText('have');
  await page.locator('#accept').click();
  await expect(sample).toHaveValue('We should have left by now.');
  await sample.fill('Email teh@example.com for details.');
  await expect(page.locator('#status')).toHaveText('Offline check complete');
  await page.locator('#reset').click();
  await expect(page.locator('#status')).toHaveText('1 of 2');
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.setViewportSize({width: 390, height: 844});
  for (const name of (await readdir(folder)).filter(f => f.endsWith('.html'))) {
    await page.goto(new URL(name,url).href);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name).toBe(true);
    expect(await page.evaluate(() => [...document.images].every(img => img.naturalWidth > 0 || img.loading === 'lazy')),name).toBe(true);
    if (name === 'index.html') {
      await page.locator('#try').scrollIntoViewIfNeeded();
      await page.screenshot({ path: '.output/site-mobile.png' });
    }
  }
  expect(problems).toEqual([]);
  console.log('Offline demo, edits, undo, dismissal, keyboard, reset and narrow pages passed without remote requests.');
} finally {
  await browser.close();
}
