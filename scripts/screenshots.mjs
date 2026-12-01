import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import {
  API_ORIGIN,
  ensureServers,
  PLAYWRIGHT_BROWSERS_PATH,
  REPO_ROOT,
  WEB_ORIGIN,
} from './lib/servers.mjs';
import { loginViaUi, registerViaUi, SEED_ENTRIES, seedEntriesViaUi, uniqueEmail } from './lib/seed.mjs';

const args = process.argv.slice(2);
const roundArg = args.find((arg) => arg.startsWith('--round='));
const round = Number(roundArg?.split('=')[1] ?? '1');
if (!Number.isInteger(round) || round < 1) {
  console.error('用法：node scripts/screenshots.mjs [--round=N]');
  process.exit(1);
}

process.env.PLAYWRIGHT_BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH || PLAYWRIGHT_BROWSERS_PATH;
const { chromium } = await import('@playwright/test');

const VIEWPORTS = [
  { name: 'desktop-1440x900', width: 1440, height: 900 },
  { name: 'laptop-1024x768', width: 1024, height: 768 },
  { name: 'tablet-768x1024', width: 768, height: 1024 },
  { name: 'mobile-390x844', width: 390, height: 844 },
];

const outputRoot = path.join(REPO_ROOT, 'screenshots', `round-${round}`);
mkdirSync(outputRoot, { recursive: true });

const servers = await ensureServers();
const browser = await chromium.launch();
const account = uniqueEmail(`shots-r${round}`);
const manifest = {
  round,
  createdAt: new Date().toISOString(),
  baseUrl: WEB_ORIGIN,
  api: API_ORIGIN,
  account,
  seedEntries: SEED_ENTRIES.map((entry) => entry.title),
  viewports: [],
};

async function stabilize(page) {
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
}

async function capture(page, viewport, name) {
  await stabilize(page);
  const horizontalOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth + 1,
  );
  const dir = path.join(outputRoot, viewport.name);
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  const bytes = await page.screenshot({ path: file, animations: 'disabled', fullPage: false });
  const record = {
    name,
    url: page.url(),
    file: path.relative(outputRoot, file).replaceAll('\\', '/'),
    bytes: bytes.byteLength,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    horizontalOverflow,
  };
  const viewportRecord = manifest.viewports.find((item) => item.name === viewport.name);
  viewportRecord.pages.push(record);
  console.log(`[screenshots] ${viewport.name}/${name}.png${horizontalOverflow ? '（检测到横向溢出）' : ''}`);
}

const PAGES = ['journal', 'entry', 'search', 'stats', 'settings', 'login'];

try {
  // 先用桌面视口注册独立账号并创建固定内容
  const seedContext = await browser.newContext({
    baseURL: WEB_ORIGIN,
    viewport: { width: 1440, height: 900 },
  });
  const seedPage = await seedContext.newPage();
  await registerViaUi(seedPage, account);
  await seedEntriesViaUi(seedPage);
  await seedContext.close();

  for (const viewport of VIEWPORTS) {
    manifest.viewports.push({ name: viewport.name, width: viewport.width, height: viewport.height, pages: [] });
    const context = await browser.newContext({
      baseURL: WEB_ORIGIN,
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    await loginViaUi(page, account);

    await page.goto('/#/');
    await page.getByTestId('entry-item').first().waitFor({ state: 'visible' });
    await capture(page, viewport, 'journal');

    await page.getByTestId('entry-item').first().click();
    await page
      .getByTestId('reading-view')
      .or(page.getByTestId('editor-title'))
      .first()
      .waitFor({ state: 'visible' });
    await capture(page, viewport, 'entry');

    await page.goto('/#/search');
    await page.getByTestId('search-input').fill('书桌');
    await capture(page, viewport, 'search');

    await page.goto('/#/stats');
    await page.getByTestId('stats-page').waitFor({ state: 'visible' });
    await capture(page, viewport, 'stats');

    await page.goto('/#/settings');
    await page.getByTestId('settings-page').waitFor({ state: 'visible' });
    await capture(page, viewport, 'settings');
    await context.close();

    const anonymous = await browser.newContext({
      baseURL: WEB_ORIGIN,
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
    });
    const loginPage = await anonymous.newPage();
    await loginPage.goto('/#/login');
    await loginPage.getByTestId('login-email').waitFor({ state: 'visible' });
    await capture(loginPage, viewport, 'login');
    await anonymous.close();
  }
} finally {
  await browser.close();
  await servers.stop();
}

const manifestPath = path.join(outputRoot, 'manifest.json');
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

// 与上一轮对比生成差异清单（按 视口/页面 对比内容哈希）
const previousDir = path.join(REPO_ROOT, 'screenshots', `round-${round - 1}`);
const previousManifestPath = path.join(previousDir, 'manifest.json');
const diff = { round, previousRound: existsSync(previousManifestPath) ? round - 1 : null, added: [], removed: [], changed: [], unchanged: [] };
const keyOf = (viewport, page) => `${viewport}/${page}`;
const currentMap = new Map();
for (const viewport of manifest.viewports) {
  for (const page of viewport.pages) currentMap.set(keyOf(viewport.name, page.name), page);
}
if (diff.previousRound !== null) {
  const previous = JSON.parse(readFileSync(previousManifestPath, 'utf8'));
  const previousMap = new Map();
  for (const viewport of previous.viewports) {
    for (const page of viewport.pages) previousMap.set(keyOf(viewport.name, page.name), page);
  }
  for (const [key, page] of currentMap) {
    const before = previousMap.get(key);
    if (!before) diff.added.push(key);
    else if (before.sha256 !== page.sha256) {
      diff.changed.push({ page: key, previousBytes: before.bytes, currentBytes: page.bytes, previousSha256: before.sha256, currentSha256: page.sha256 });
    } else diff.unchanged.push(key);
  }
  for (const key of previousMap.keys()) {
    if (!currentMap.has(key)) diff.removed.push(key);
  }
} else {
  for (const key of currentMap.keys()) diff.added.push(key);
}
const diffName = diff.previousRound === null ? 'diff-from-none.json' : `diff-from-round-${diff.previousRound}.json`;
writeFileSync(path.join(outputRoot, diffName), JSON.stringify(diff, null, 2));

console.log(`\n[screenshots] 第 ${round} 轮完成：${outputRoot}`);
console.log(`[screenshots] 清单：${manifestPath}`);
console.log(`[screenshots] 差异清单：${path.join(outputRoot, diffName)}`);
console.log('[screenshots] 请实际读图核对视觉与交互问题。');