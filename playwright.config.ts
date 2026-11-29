import { defineConfig } from '@playwright/test';

/**
 * Playwright smoke configuration (Session 2): boots the Vite dev server and
 * walks the flow-economy basics in Chromium. Full cross-browser replay-hash
 * CI arrives with Session 6 (GDD §18.2).
 */
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  retries: 0,
  use: {
    baseURL: 'http://localhost:5173',
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: 'npm run dev -- --port 5173 --strictPort',
    port: 5173,
    reuseExistingServer: true,
    timeout: 60_000,
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
