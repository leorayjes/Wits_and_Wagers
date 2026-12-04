// Browser tests (ARCHITECTURE AD-11): the real built app, a real server, real browsers.
// Run `npm run test:e2e` (builds first). Set PW_CHANNEL=msedge (or chrome) to use an
// installed browser instead of Playwright's downloaded Chromium.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const PORT = 3457;
// Imported sets from the tests go to a throwaway folder, never the repo's data/.
const dataDir = mkdtempSync(path.join(tmpdir(), 'wits-e2e-'));

export default defineConfig({
  testDir: 'e2e',
  // The betting, queue and Close timers are real (5 to 15 s), so allow for them.
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  workers: process.env.CI ? 2 : undefined,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
    channel: process.env.PW_CHANNEL || undefined,
  },
  webServer: {
    command: 'node packages/server/dist/index.js',
    url: `http://localhost:${PORT}/healthz`,
    // PUBLIC_URL plus this machine's own adapters gives the join-address picker (R-14) at
    // least two addresses to choose from; 127.0.0.1 keeps it one every test browser can open.
    env: { PORT: String(PORT), DATA_DIR: dataDir, PUBLIC_URL: `http://127.0.0.1:${PORT}` },
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
