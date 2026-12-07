// Playwright E2E tests for the web app. They run against real servers:
//   frontend http://localhost:3000 (npm run dev in frontend/) and backend http://localhost:8080 (npm run start:dev
//   in backend/, with its .env: MongoDB, JWT_SECRET and, for the scan tests, Azure Document Intelligence).
// Servers already running are reused; otherwise Playwright starts them.
// Sign-in: global-setup.ts mints a session for an existing admin (read-only on MongoDB), no Google login.
// The scan tests call Azure for real (one request per file on the F0 tier): run them on demand, not in CI.
import { defineConfig } from '@playwright/test';

export const STORAGE_STATE = '.auth/admin.json';

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1, // one admin, and the backend allows 10 scans per minute per admin
  retries: 0,
  timeout: 90_000,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    channel: 'chrome', // the installed Chrome, as scripts/scan-corpus uses: no browser download
    storageState: STORAGE_STATE,
    trace: 'retain-on-failure',
  },
  webServer: [
    { command: 'npm run start:dev', cwd: '../backend', url: 'http://localhost:8080/templates/scan/enabled', reuseExistingServer: true, timeout: 120_000 },
    { command: 'npm run dev', cwd: '../frontend', url: 'http://localhost:3000/login', reuseExistingServer: true, timeout: 120_000 },
  ],
});
