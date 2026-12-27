import { chromium, type BrowserContext, type TestInfo, type Worker } from '@playwright/test';
import path from 'node:path';

export const extensionPath = path.resolve(process.env.INKWELL_EXTENSION_PATH?.trim() || '.output/chrome-mv3');

interface LaunchOptions {
  directory?: string;
  viewport?: { width: number; height: number } | null;
}

/** Load the same unpacked build in Chromium, stable Chrome and Edge. Never
 * attach to a running browser or use a real profile for extension testing. */
export async function launchExtension(
  info: TestInfo,
  { directory = extensionPath, viewport = { width: 1440, height: 960 } }: LaunchOptions = {},
): Promise<{ context: BrowserContext; worker: Worker; id: string; base: string }> {
  const executablePath = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim();
  // Let Playwright own and remove the temporary profile when the context
  // closes. Keep only intentional diagnostics in the test output directory.
  const context = await chromium.launchPersistentContext('', {
    headless: true,
    ...(executablePath ? { executablePath } : { channel: 'chromium' }),
    viewport,
    acceptDownloads: true,
    // Stable Chrome no longer honours --load-extension. The Extensions
    // protocol uses Playwright's private pipe for this test process only.
    ignoreDefaultArgs: ['--disable-extensions'],
    args: ['--enable-unsafe-extension-debugging'],
  });
  try {
    const browser = context.browser()!;
    info.annotations.push({ type: 'browser version', description: browser.version() });
    const session = await browser.newBrowserCDPSession();
    const { id } = await session.send('Extensions.loadUnpacked', { path: directory });
    await session.detach();
    const base = `chrome-extension://${id}`;
    const isOurWorker = (worker: Worker) => worker.url() === `${base}/background.js`;
    const worker = context.serviceWorkers().find(isOurWorker)
      ?? await context.waitForEvent('serviceworker', { predicate: isOurWorker, timeout: 10_000 });
    return { context, worker, id, base };
  } catch (error) {
    await context.close();
    throw error;
  }
}
