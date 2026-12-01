import { readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { expect, test } from '@playwright/test';
import {
  createEntryViaUi,
  registerViaUi,
  SEED_PASSWORD,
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

async function waitForImageWidth(image: import('@playwright/test').Locator, width: number) {
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBe(width);
}

test('图片压缩、缩略图、离线队列、解密阅读与跨客户端获取', async ({ browser, context, page }) => {
  const email = uniqueEmail('e2e-attachment');
  await registerViaUi(page, email);
  await createEntryViaUi(page, { title: '带图日记', markdown: '图片离线保存测试' });
  const entryId = await page.getByTestId('entry-item').first().getAttribute('data-entry-id');
  expect(entryId).toBeTruthy();

  const largePng = await pngBase64(page, 2400, 1200);
  await context.setOffline(true);
  await page.getByTestId('attachment-input').setInputFiles({
    name: 'large.png',
    mimeType: 'image/png',
    buffer: Buffer.from(largePng, 'base64'),
  });
  await expect(page.getByTestId('markdown-source')).toHaveValue(/attachment:/);
  await expect(page.getByTestId('offline-banner')).toBeVisible();

  const uploads: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PUT' && request.url().includes('/api/attachments/')) uploads.push(request.url());
  });
  await context.setOffline(false);
  await expect(page.getByTestId('sync-status')).toContainText('已同步', { timeout: 45000 });
  await expect.poll(() => uploads.length, { timeout: 45000 }).toBeGreaterThan(0);

  await page.reload();
  await page.goto(`/#/entry/${entryId}`);
  await waitForImageWidth(page.getByTestId('reading-view').locator('img'), 2400);

  const other = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const second = await other.newPage();
    await second.goto('/#/login');
    await second.getByTestId('login-email').fill(email);
    await second.getByTestId('login-password').fill(SEED_PASSWORD);
    await second.getByTestId('login-submit').click();
    await second.getByTestId('new-entry').waitFor({ state: 'visible' });
    await second.goto(`/#/entry/${entryId}`);
    await waitForImageWidth(second.getByTestId('reading-view').locator('img'), 2400);
  } finally {
    await other.close();
  }
});

test('Markdown、中文 PDF、含附件 ZIP 导出与幂等恢复', async ({ page }) => {
  await registerViaUi(page, uniqueEmail('e2e-backup'));
  await createEntryViaUi(page, { title: '备份恢复日记', markdown: '这是需要完整备份的中文正文。' });
  const entryId = await page.getByTestId('entry-item').first().getAttribute('data-entry-id');
  const png = await pngBase64(page);
  await page.getByTestId('attachment-input').setInputFiles({
    name: 'pixel.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  });
  await expect(page.getByTestId('markdown-source')).toHaveValue(/attachment:/);
  await expect(page.getByTestId('sync-status')).toContainText('已同步', { timeout: 45000 });

  await page.goto('/#/settings');

  const markdownDownload = page.waitForEvent('download');
  await page.getByTestId('export-markdown').click();
  const markdown = readFileSync(await savedPath(await markdownDownload), 'utf8');
  expect(markdown).toContain('备份恢复日记');
  expect(markdown).toContain('这是需要完整备份的中文正文。');

  const pdfDownload = page.waitForEvent('download');
  await page.getByTestId('export-pdf').click();
  const pdf = readFileSync(await savedPath(await pdfDownload));
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

  const zipDownload = page.waitForEvent('download');
  await page.getByTestId('export-zip').click();
  const zipBytes = readFileSync(await savedPath(await zipDownload));
  const zip = await JSZip.loadAsync(zipBytes);
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('string')) as {
    app: string;
    version: number;
    entries: Array<{ id: string; title: string }>;
  };
  expect(manifest.app).toBe('paperlog');
  expect(manifest.version).toBe(1);
  expect(manifest.entries).toHaveLength(1);
  expect(manifest.entries[0]?.id).toBe(entryId);
  const attachmentNames = Object.keys(zip.files).filter((name) => name.startsWith('attachments/') && !zip.files[name]!.dir);
  expect(attachmentNames.length).toBeGreaterThanOrEqual(1);

  // 删除后从 ZIP 恢复，验证幂等
  await page.goto(`/#/entry/${entryId}`);
  await page.getByTestId('reading-view').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: '编辑', exact: true }).click();
  await page.getByTestId('delete-entry').click();
  await page.getByRole('dialog').getByRole('button', { name: '删除', exact: true }).click();
  await page.goto('/#/');
  await expect(page.getByTestId('empty-entries')).toBeVisible();

  await page.goto('/#/settings');
  await page.getByTestId('import-input').setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: zipBytes });
  await expect(page.locator('.toast--success').last()).toContainText('已恢复 1 篇日记');
  await page.goto('/#/');
  await expect(page.getByTestId('entry-item').filter({ hasText: '备份恢复日记' })).toHaveCount(1);

  // 再次导入同一份备份，验证幂等不产生副本
  await page.goto('/#/settings');
  await page.getByTestId('import-input').setInputFiles({ name: 'backup.zip', mimeType: 'application/zip', buffer: zipBytes });
  await expect(page.locator('.toast--success').last()).toContainText('已恢复 1 篇日记');
  await page.goto('/#/');
  await expect(page.getByTestId('entry-item').filter({ hasText: '备份恢复日记' })).toHaveCount(1);
});
