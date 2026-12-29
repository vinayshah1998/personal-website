import { defineConfig, devices } from '@playwright/test';

// Design lock only: `URL=http://127.0.0.1:3000 npx playwright test -c playwright.lock.config.ts`.
export default defineConfig({
  testDir: 'tests/design-lock',
  timeout: 60_000,
  workers: 2,
  reporter: 'list',
  snapshotPathTemplate: '{testDir}/snapshots/{arg}{ext}',
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
