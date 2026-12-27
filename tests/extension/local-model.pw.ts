import { launchExtension } from '../helpers/extension';
import { expect, test } from '@playwright/test';

// Explicit live gate. Always use a disposable profile and synthetic test text.
test('installed extension qualifies the local Ollama model', async ({}, testInfo) => {
  test.skip(process.env.RUN_REAL_MODELS !== '1', 'Requires an explicitly requested local model run.');
  test.setTimeout(180_000);
  const { context, id } = await launchExtension(testInfo);
  try {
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
    const paragraph = 'Hi Sam, thanks for all your help with the arrangements for next week. I will recieve the tickets tomorrow and send you a copy before lunch.';
    await editor.fill(paragraph);
    const edited = performance.now();
    await expect.poll(() => dashboard.locator('.suggestion-card').filter({hasText: 'receive'}).isVisible(),
      {intervals: [40], timeout: 10_000}).toBe(true);
    console.log('First paragraph suggestion with AI enabled, including pause (ms)', Math.round(performance.now() - edited));
    // This correction needs contextual checking. Basic subject pronoun
    // agreement is also caught offline and would conceal a broken AI path.
    await editor.fill('The meeting start at nine.');
    const card = dashboard.locator('.suggestion-card').filter({ hasText: 'starts' });
    await expect(card).toBeVisible({ timeout: 60_000 });
    await card.locator('.btn-accept-suggestion').click();
    await expect(editor).toHaveText('The meeting starts at nine.');
    await dashboard.locator('#btn-undo').click();
    await expect(editor).toHaveText('The meeting start at nine.');
    await dashboard.locator('#nav-settings').click();
    await dashboard.locator('#settings-test-btn').click();
    await expect(dashboard.locator('#settings-status')).toHaveText('Connected and ready.', { timeout: 150_000 });
  } finally {
    await context.close();
  }
});
