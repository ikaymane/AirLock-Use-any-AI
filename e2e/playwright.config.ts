// Screen tests: the real app in a real browser, every call to Google answered here. Run: npm run e2e
import { defineConfig } from '@playwright/test';

const PORT = 5199;

export default defineConfig({
  testDir: '.',
  testMatch: '*.e2e.ts', // not *.test.ts: those belong to vitest
  outputDir: '../node_modules/.e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  workers: 2,
  retries: 0, // a test that passes on the second try is a bug to look at
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1280, height: 800 }, locale: 'en-US', trace: 'retain-on-failure' },
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    cwd: '..',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 60_000,
    // Invented values: they win over .env.local, so a test can never reach the real project
    env: {
      VITE_FIREBASE_API_KEY: 'e2e-not-a-key',
      VITE_FIREBASE_AUTH_DOMAIN: 'e2e.invalid',
      VITE_FIREBASE_PROJECT_ID: 'e2e-project',
      VITE_FIREBASE_APP_ID: '1:1:web:e2e',
      VITE_RECAPTCHA_ENTERPRISE_KEY: '',
      VITE_APPCHECK_DEBUG: '',
      APPCHECK_DEBUG_TOKEN: '',
      VITE_APPCHECK_DEBUG_TOKEN: '',
      VITE_CLOUD_MODEL: 'gemini-e2e',
    },
  },
});
