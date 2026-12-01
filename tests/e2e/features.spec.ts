import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { expect, test } from '@playwright/test';
import {
  createEntryViaUi,
  loginViaUi,
  registerViaUi,
  SEED_ENTRIES,
  seedEntriesViaUi,
  uniqueEmail,
} from '../../scripts/lib/seed.mjs';

async function savedPath(download: import('@playwright/test').Download): Promise<string> {
  const path = await download.path();
  if (!path) throw new Error('下载文件不可用');
  return path;
}

async function pngBase64(page: import('@playwright/test').Page, width = 4, height = 4) {
  return page.evaluate(({ width, height }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#b86b36';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#f7e7c6';
    context.fillRect(0, 0, Math.max(1, width / 2), Math.max(1, height / 2));
    return canvas.toDataURL('image/png').split(',')[1]!;
  }, { width, height });
}

async function waitForImageWidth(image: ReturnType<import('@playwright/test').Page['locator']>, width: number) {
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(width);
}

test('删除日记需要确认并同步到其他客户端', async ({ browser, page }) => {
  const email = uniqueEmail('e2e-delete');
  const other = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    await registerViaUi(page, email);
    await createEntryViaUi(page, { title: '准备删除的日记', markdown: '删除后不应在其他客户端复活。' });
    const entryId = await page.getByTestId('entry-item').first().getAttribute('data-entry-id');
    const second = await other.newPage();
    await loginViaUi(second, email);

    await page.goto(`/#/entry/${entryId}`);
    await expect(page.getByTestId('reading-view')).toBeVisible();
    // 删除入口位于编辑器内，需先从阅读态切换到编辑态
    await page.getByRole('button', { name: '编辑', exact: true }).click();
    await page.getByTestId('delete-entry').click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('删除这篇日记？');
    await dialog.getByRole('button', { name: '取消', exact: true }).click();
    // 取消后仍停留在编辑器，日记未被删除
    await expect(page.getByTestId('delete-entry')).toBeVisible();
    await expect(page.getByTestId('reading-view')).toHaveCount(0);

    // 取消后仍在编辑器态，直接再次触发删除
    await page.getByTestId('delete-entry').click();
    await page.getByRole('dialog').getByRole('button', { name: '删除', exact: true }).click();
    // 删除后回到列表页，空状态才可见
    await page.goto('/#/');
    await expect(page.getByTestId('empty-entries')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('empty-entries')).toBeVisible();

    await second.reload();
    await second.waitForLoadState('networkidle');
    await expect(second.getByTestId('empty-entries')).toBeVisible();
    await expect(second.getByTestId('entry-item').filter({ hasText: '准备删除的日记' })).toHaveCount(0);
  } finally {
    await other.close();
  }
});

test('连续创建多条日记均能完成同步', async ({ page }) => {
  await registerViaUi(page, uniqueEmail('e2e-batch'));
  await seedEntriesViaUi(page);
  await expect(page.getByTestId('entry-item')).toHaveCount(SEED_ENTRIES.length);
  await expect(page.getByTestId('sync-status')).toContainText('已同步');
});

test('双客户端并发编辑按共同祖先合并且不产生副本', async ({ browser, page }) => {
  const email = uniqueEmail('e2e-conflict');
  const other = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    await registerViaUi(page, email);
    await createEntryViaUi(page, { title: '并发编辑', markdown: 'base\n\nkeep' });
    const entryId = await page.getByTestId('entry-item').first().getAttribute('data-entry-id');
    const second = await other.newPage();
    await loginViaUi(second, email);
    await expect(second.getByTestId('entry-item').filter({ hasText: '并发编辑' })).toBeVisible();
    await second.getByTestId('entry-item').filter({ hasText: '并发编辑' }).click();
    await page.getByTestId('entry-item').filter({ hasText: '并发编辑' }).click();
    await other.setOffline(true);

    await page.getByTestId('markdown-source').fill('remote\n\nkeep');
    await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
    await expect(page.getByTestId('sync-status')).toContainText('已同步', { timeout: 45000 });

    await second.getByTestId('markdown-source').fill('local\n\nkeep');
    await second.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
    await expect(second.getByTestId('offline-banner')).toBeVisible();
    await other.setOffline(false);
    await expect(second.getByTestId('sync-status')).toContainText('已同步', { timeout: 45000 });

    await second.goto(`/#/entry/${entryId}`);
    const reading = second.getByTestId('reading-view');
    await expect(reading).toContainText('local');
    await expect(reading).toContainText('remote');
    await expect(second.getByTestId('entry-item')).toHaveCount(0);
    await second.goto('/#/');
    await expect(second.getByTestId('entry-item').filter({ hasText: '并发编辑' })).toHaveCount(1);
  } finally {
    await other.close();
  }
});
