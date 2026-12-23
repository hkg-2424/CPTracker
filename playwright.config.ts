import { defineConfig } from '@playwright/test';

const browserExecutable = process.env.TRACKER_TEST_CHROMIUM;
const reuseExistingServer = process.env.TRACKER_TEST_REUSE_SERVERS === '1';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: 'http://127.0.0.1:3210',
    trace: 'retain-on-failure',
    launchOptions: browserExecutable ? { executablePath: browserExecutable } : undefined,
  },
  webServer: [
    {
      command: 'node --import tsx tests/e2e/backend.ts',
      url: 'http://127.0.0.1:3211/health',
      timeout: 60000,
      reuseExistingServer,
    },
    {
      command: 'npm run dev -- --hostname 127.0.0.1 --port 3210',
      url: 'http://127.0.0.1:3210',
      timeout: 120000,
      reuseExistingServer,
      env: {
        NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:3211',
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'practice-log-browser-test-key',
      },
    },
  ],
});
