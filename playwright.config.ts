import path from 'node:path';
import { defineConfig } from '@playwright/test';
import {
  API_ORIGIN,
  PLAYWRIGHT_BROWSERS_PATH,
  serverLaunchSpec,
  toShellCommand,
  WEB_ORIGIN,
  webLaunchSpec,
} from './scripts/lib/servers.mjs';

process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || PLAYWRIGHT_BROWSERS_PATH;

const apiSpec = serverLaunchSpec();

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: './test-results/playwright',
  timeout: 90000,
  expect: { timeout: 20000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [
    ['list'],
    ['json', { outputFile: path.join('test-results', 'playwright-report.json') }],
  ],
  use: {
    baseURL: WEB_ORIGIN,
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: toShellCommand(webLaunchSpec()),
      url: WEB_ORIGIN,
      reuseExistingServer: true,
      timeout: 120000,
    },
    {
      command: apiSpec.shell ? apiSpec.command : toShellCommand(apiSpec),
      url: `${API_ORIGIN}/api/health`,
      reuseExistingServer: true,
      timeout: 240000,
      env: {
        CARGO_HOME: apiSpec.env.CARGO_HOME,
        RUSTUP_HOME: apiSpec.env.RUSTUP_HOME,
        PATH: apiSpec.env.PATH,
      },
    },
  ],
});