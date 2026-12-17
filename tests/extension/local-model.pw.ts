import { chromium, expect, test } from '@playwright/test';
import path from 'node:path';

// Explicit live gate. Always use a disposable profile and synthetic test text.
test('installed extension qualifies the local Ollama model', async ({}, testInfo) => {
  test.skip(process.env.RUN_REAL_MODELS !== '1', 'Requires an explicitly requested local model run.');
  test.setTimeout(180_000);
  const extensionPath = path.resolve(process.env.INKWELL_EXTENSION_PATH || '.output/chrome-mv3');
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
    headless: true,
    ...(executablePath ? { executablePath } : { channel: 'chromium' }),
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
    const id = new URL(worker.url()).host;
    const options = await context.newPage();
    await options.goto(`chrome-extension://${id}/options.html`);
    await options.locator('#checking-mode').selectOption('ai-assisted');
    await options.locator('#base-url').fill(process.env.INKWELL_TEST_URL || 'http://localhost:11434');
    await options.locator('#data-consent').check();
    await options.getByRole('button', { name: 'Fetch models', exact: true }).click();
    const model = process.env.INKWELL_TEST_MODEL || 'qwen2.5:7b-instruct';
    await expect(options.locator('#model-list option[data-available-model]').filter({ hasText: model })).toHaveCount(1);
    await options.getByLabel('Model', { exact: true }).selectOption(model);
    await options.getByRole('button', { name: 'Save & test' }).click();
    await expect(options.locator('#save-result')).toHaveAttribute('data-tone', /ok|error/, { timeout: 150_000 });
    await expect(options.locator('#save-result')).toContainText('Saved and connected');
    const dashboard = await context.newPage();
    await dashboard.goto(`chrome-extension://${id}/dashboard.html`);
    await dashboard.locator('#btn-new-doc-hub').click();
    const editor = dashboard.getByRole('textbox', { name: 'Document editor', exact: true });
    await editor.fill('She walk home each evening.');
    const card = dashboard.locator('.suggestion-card').filter({ hasText: 'walks' });
    await expect(card).toBeVisible({ timeout: 60_000 });
    await card.locator('.btn-accept-suggestion').click();
    await expect(editor).toHaveText('She walks home each evening.');
    await dashboard.locator('#btn-undo').click();
    await expect(editor).toHaveText('She walk home each evening.');
    await dashboard.locator('#nav-settings').click();
    await dashboard.locator('#settings-test-btn').click();
    await expect(dashboard.locator('#settings-status')).toHaveText('Connected and ready.', { timeout: 150_000 });
  } finally {
    await context.close();
  }
});
