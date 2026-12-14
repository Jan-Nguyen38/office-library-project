// Signs the tests in as an existing admin without Google: backend/scripts/e2e-session.ts reads the admin from
// MongoDB (no writes) and prints an access token, which goes into the browser state as the access_token cookie.
// The token lasts 15 minutes (ACCESS_TTL_SEC), long enough for a run; no refresh token is created.
import { execFileSync } from 'child_process';
import { mkdirSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import type { FullConfig } from '@playwright/test';
import { STORAGE_STATE } from './playwright.config';

export default function globalSetup(config: FullConfig) {
  const baseURL = new URL(config.projects[0].use.baseURL ?? 'http://localhost:3000');
  const backend = join(__dirname, '..', 'backend');
  const token = execFileSync('npx', ['ts-node', '--transpile-only', 'scripts/e2e-session.ts'], {
    cwd: backend,
    encoding: 'utf8',
    shell: process.platform === 'win32', // npx is npx.cmd on Windows
    stdio: ['ignore', 'pipe', 'inherit'],
  }).trim();
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new Error('backend/scripts/e2e-session.ts did not print a token');

  const state = {
    cookies: [
      {
        name: 'access_token',
        value: token,
        domain: baseURL.hostname,
        path: '/',
        expires: Math.floor(Date.now() / 1000) + 15 * 60,
        httpOnly: true,
        secure: baseURL.protocol === 'https:',
        sameSite: 'Lax' as const,
      },
    ],
    origins: [],
  };
  const file = join(__dirname, STORAGE_STATE);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(state));
}
