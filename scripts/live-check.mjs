/** Final live-site screenshot for the delivery report. */
import { chromium } from '@playwright/test';

const BASE = 'https://ahmed-m-elgammal.github.io/tower-game/';

async function main() {
  const browser = await chromium.launch({ args: ['--enable-gpu'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__sumi), null, { timeout: 45000 });
  await page.waitForFunction(() => Boolean(window.__sumi.mapHash()), null, { timeout: 45000 });
  await page.evaluate(() => window.__sumi.buildDemo());
  await page.waitForTimeout(7000);
  const flow = await page.evaluate(() => window.__sumi.flow());
  console.log('live flow:', JSON.stringify(flow));
  await page.screenshot({ path: '/tmp/render/live-deployed.png' });
  await browser.close();
  console.log('live screenshot saved');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
