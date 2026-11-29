/**
 * Visual verification: boots the game, builds the demo works, lets ink flow,
 * and captures desktop + mobile (touch) screenshots for the feel-pass check.
 * Usage: node scripts/visual-check.mjs [baseUrl]
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:5199';
const OUT = '/tmp/render';
mkdirSync(OUT, { recursive: true });

async function boot(page) {
  await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__sumi), null, { timeout: 30000 });
  await page.waitForFunction(() => Boolean(window.__sumi.mapHash()), null, { timeout: 30000 });
}

async function main() {
  const browser = await chromium.launch({ args: ['--enable-gpu'] });

  // --- desktop ----------------------------------------------------------------
  const desktop = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await boot(desktop);
  await desktop.evaluate(() => window.__sumi.buildDemo());
  await desktop.waitForTimeout(6000); // drops flowing + FX accumulating
  await desktop.screenshot({ path: `${OUT}/desktop-flow.png` });
  const flow = await desktop.evaluate(() => window.__sumi.flow());
  console.log('desktop flow state:', JSON.stringify(flow));

  // --- mobile (touch, Pixel-ish) ------------------------------------------------
  const mobile = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 2,
  });
  await boot(mobile);
  await mobile.evaluate(() => window.__sumi.buildDemo());
  await mobile.waitForTimeout(5000);
  await mobile.screenshot({ path: `${OUT}/mobile-flow.png` });

  const mobBar = await mobile.evaluate(() => {
    const el = document.querySelector('.hud-mobile');
    if (!el) return 'missing';
    return getComputedStyle(el).display;
  });
  console.log('mobile bar display:', mobBar);
  const help = await mobile.evaluate(() => document.querySelector('.hud-help')?.textContent ?? '');
  console.log('touch help strip:', help);

  // --- landscape mobile -----------------------------------------------------------
  const land = await browser.newPage({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
  });
  await boot(land);
  await land.waitForTimeout(2500);
  await land.screenshot({ path: `${OUT}/mobile-landscape.png` });

  await browser.close();
  console.log('screenshots written to', OUT);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
