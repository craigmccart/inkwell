import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { CURRENT_DATA_CONSENT_VERSION, DEFAULT_SETTINGS } from '../../lib/settings/schema';
import { launchExtension } from '../helpers/extension';

test('an upgrade preserves drafts, offers backup and starts checks on open pages only after renewed consent', async ({}, info) => {
  const { context, base, worker } = await launchExtension(info);
  try {
    const prior = {
      ...DEFAULT_SETTINGS, dataConsentVersion: 1, disabledSites: ['private.example'], personalDictionary: ['Inkwell'],
    };
    const doc = await worker.evaluate(async settings => {
      const now = Date.now();
      const meta = { id: crypto.randomUUID(), title: 'Before upgrade', createdAt: now, updatedAt: now, inTrash: false };
      const draft = { ...meta, content: 'A local draft.' };
      await chrome.storage.local.set({
        settings, inkwell_documents_metadata: [{ ...meta, snippet: draft.content }], ['doc_content_' + meta.id]: draft,
      });
      return draft;
    }, prior);
    const stored = () => worker.evaluate(async id => chrome.storage.local.get(['settings', 'doc_content_' + id]), doc.id);

    const web = await context.newPage();
    await web.route('https://writing.example/**', route => route.fulfill({
      contentType: 'text/html', body: '<!doctype html><label>Letter<textarea></textarea></label>',
    }));
    await web.goto('https://writing.example/sample');
    const field = web.getByRole('textbox', { name: 'Letter' });
    await field.focus();
    await web.keyboard.type('I will recieve it.');
    const options = await context.newPage();
    await options.goto(base + '/options.html');
    await expect(options.locator('#data-consent')).not.toBeChecked();
    const download = options.waitForEvent('download');
    await options.getByRole('button', { name: 'Download backup' }).click();
    const copy = JSON.parse(await readFile(await (await download).path(), 'utf8'));
    expect(copy.documents).toEqual([doc]);
    expect((await stored()).settings).toEqual(prior);
    await expect(web.locator('inkwell-overlay')).toHaveCount(0);

    await options.locator('#data-consent').check();
    await options.locator('#save-btn').click();
    await expect(options.locator('#save-result')).toContainText('Offline');
    const state = await stored();
    expect(state.settings).toMatchObject({ ...prior, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION });
    expect(state['doc_content_' + doc.id]).toEqual(doc);
    await expect(options.locator('#upgrade-backup')).toBeHidden();
    await web.bringToFront();
    await field.focus();
    await web.keyboard.press('End');
    await web.keyboard.type(' More text.');
    const session = await context.newCDPSession(web);
    await expect.poll(async () => (await session.send('Accessibility.getFullAXTree')).nodes
      .filter(node => !node.ignored).map(node => node.name?.value)).toContain('Review suggestions');
  } finally {
    await context.close();
  }
});
