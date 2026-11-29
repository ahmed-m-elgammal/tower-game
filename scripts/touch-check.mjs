/**
 * Touch paint verification: on a fresh page, attempts one-finger channel
 * drags in several screen regions until the sim accepts one (proves the
 * touch → pointer pipeline → channel commit end-to-end), and captures the
 * mid-drag ghost ribbon.
 * Usage: node scripts/touch-check.mjs [baseUrl]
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

// candidate one-finger drag paths: [x0, y0, dx, dy] (CSS px, portrait 390x844)
const DRAGS = [
  [230, 470, 70, 30],
  [150, 520, 80, 20],
  [260, 560, 60, 40],
  [120, 600, 90, 10],
  [200, 700, 80, 15],
  [280, 480, 50, 50],
];

async function main() {
  const browser = await chromium.launch({ args: ['--enable-gpu'] });
  const mob = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  await boot(mob);
  await mob.waitForTimeout(1500);

  const cdp = await mob.context().newCDPSession(mob);
  let painted = false;
  let midShot = false;

  for (const [x0, y0, dx, dy] of DRAGS) {
    // start drag
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: x0, y: y0 }],
    });
    for (let i = 1; i <= 6; i++) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x0 + (dx * i) / 6, y: y0 + (dy * i) / 6 }],
      });
      await mob.waitForTimeout(30);
    }
    if (!midShot) {
      await mob.screenshot({ path: `${OUT}/touch-ghost.png` });
      midShot = true;
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await mob.waitForTimeout(500);
    const flow = await mob.evaluate(() => window.__sumi.flow());
    console.log(`drag (${x0},${y0})+(${dx},${dy}) -> chanTiles ${flow.chanTiles}, stock ${flow.stock[0]}`);
    if (flow.chanTiles > 0) {
      painted = true;
      await mob.screenshot({ path: `${OUT}/touch-channel-ok.png` });
      break;
    }
  }

  console.log(painted ? 'TOUCH PAINT: OK' : 'TOUCH PAINT: no terrain accepted (check drags)');
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
