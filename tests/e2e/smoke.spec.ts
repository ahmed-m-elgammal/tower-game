/**
 * Session 2 smoke test: the Panel boots, the flow sim runs in a worker, a
 * scripted demo network (B) lays channels and seats machines, drops start
 * flowing, and Vat stock accumulates. Drives the same __sumi hooks the
 * nightly bots will use.
 */

import { expect, test, type Page } from '@playwright/test';

async function waitForBoot(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => Boolean((window as never as { __sumi?: unknown }).__sumi), null, {
    timeout: 30_000,
  });
  await page.waitForFunction(
    () => Boolean((window as never as { __sumi: { mapHash(): string } }).__sumi.mapHash()),
    null,
    { timeout: 30_000 },
  );
}

async function flowState(page: Page): Promise<{
  drops: number;
  machines: number;
  puddles: number;
  stock: number[];
  tickMs: number;
  mode: string;
  hash: string | null;
}> {
  return page.evaluate(() => {
    return (window as never as { __sumi: { flow(): unknown } }).__sumi.flow() as never;
  });
}

test('panel boots and the flow sim ticks', async ({ page }) => {
  await waitForBoot(page);
  const ticks1 = await page.evaluate(() => (window as never as { __sumi: { tickCount(): number } }).__sumi.tickCount());
  await page.waitForTimeout(1000);
  const ticks2 = await page.evaluate(() => (window as never as { __sumi: { tickCount(): number } }).__sumi.tickCount());
  expect(ticks2).toBeGreaterThan(ticks1);

  const state = await flowState(page);
  expect(state.machines).toBeGreaterThanOrEqual(1); // Inkstone starter Vat
  expect(state.mode).toBe('worker');
});

test('demo build produces a working ink factory', async ({ page }) => {
  await waitForBoot(page);
  await page.evaluate(() => {
    (window as never as { __sumi: { buildDemo(): void } }).__sumi.buildDemo();
  });

  // Machines land (kiln + grinder + vat on top of the starter Inkstone Vat).
  await page.waitForFunction(
    () => {
      const s = (window as never as { __sumi: { flow(): { machines: number } } }).__sumi.flow();
      return s.machines >= 4;
    },
    null,
    { timeout: 15_000 },
  );

  // The kiln burns and the grinder pairs — Black ink must accumulate.
  await page.waitForFunction(
    () => {
      const s = (window as never as { __sumi: { flow(): { stock: number[] } } }).__sumi.flow();
      return s.stock[0] > 0;
    },
    null,
    { timeout: 30_000 },
  );

  // Drops exist in flight at some point during the run.
  let sawDrops = false;
  for (let i = 0; i < 20; i++) {
    const s = await flowState(page);
    if (s.drops > 0) {
      sawDrops = true;
      break;
    }
    await page.waitForTimeout(500);
  }
  expect(sawDrops).toBe(true);
});

test('damage + patch cycle leaves no puddles behind', async ({ page }) => {
  await waitForBoot(page);
  await page.evaluate(() => {
    (window as never as { __sumi: { buildDemo(): void } }).__sumi.buildDemo();
  });
  await page.waitForFunction(
    () => {
      const s = (window as never as { __sumi: { flow(): { machines: number } } }).__sumi.flow();
      return s.machines >= 4;
    },
    null,
    { timeout: 15_000 },
  );

  await page.evaluate(() => {
    (window as never as { __sumi: { damageRandomChannel(): void } }).__sumi.damageRandomChannel();
  });
  await page.waitForFunction(
    () => {
      const s = (window as never as { __sumi: { flow(): { puddles: number } } }).__sumi.flow();
      return s.puddles >= 1;
    },
    null,
    { timeout: 10_000 },
  );

  // Patch the leak through the sim API (same command path the P tool uses).
  await page.evaluate(() => {
    (window as never as { __sumi: { patchFirstPuddle(): void } }).__sumi.patchFirstPuddle();
  });

  await page.waitForFunction(
    () => {
      const s = (window as never as { __sumi: { flow(): { puddles: number } } }).__sumi.flow();
      return s.puddles === 0;
    },
    null,
    { timeout: 10_000 },
  );
});
