import { expect, test } from '@playwright/test';
import {
  createEntryViaUi,
  ensureMarkdownMode,
  registerViaUi,
  uniqueEmail,
} from '../../scripts/lib/seed.mjs';

const TITLE = '端到端日记';
const MARKDOWN = '# 端到端日记\n\n这是 **Playwright** 创建的内容，包含 *斜体* 与 `代码`。';

test('主流程：注册 → 创建 → 保存 → 阅读 → 搜索 → 统计 → 设置', async ({ page }) => {
  await registerViaUi(page, uniqueEmail('e2e-main'));

  await createEntryViaUi(page, { title: TITLE, markdown: MARKDOWN });

  await page.goto('/#/');
  await page.getByTestId('entry-item').first().click();
  const reading = page.getByTestId('reading-view');
  const editorTitle = page.getByTestId('editor-title');
  await expect(reading.or(editorTitle).first()).toBeVisible();
  if (await reading.isVisible().catch(() => false)) {
    await expect(reading).toContainText('Playwright');
    await expect(reading.locator('script')).toHaveCount(0);
  } else {
    await expect(editorTitle).toHaveValue(TITLE);
  }

  await page.goto('/#/search');
  await page.getByTestId('search-input').fill('端到端');
  await expect(page.getByTestId('entry-item').filter({ hasText: TITLE }).first()).toBeVisible();

  await page.goto('/#/stats');
  await expect(page.getByTestId('stats-page')).toBeVisible();
  await expect(page.getByTestId('heatmap')).toBeVisible();
  await expect(page.getByTestId('weekly-trend')).toBeVisible();

  await page.goto('/#/settings');
  await expect(page.getByTestId('settings-page')).toBeVisible();
  await expect(page.getByTestId('export-zip')).toBeVisible();
  await expect(page.getByTestId('import-zip')).toBeVisible();
});

test('Ctrl/Cmd+K 聚焦搜索框', async ({ page }) => {
  await registerViaUi(page, uniqueEmail('e2e-shortcut'));
  await page.goto('/#/');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+k' : 'Control+k');
  await expect(page.getByTestId('search-input')).toBeFocused();
});

test('双编辑器共享同一文档并显式确认模式切换', async ({ page }) => {
  await registerViaUi(page, uniqueEmail('e2e-editor'));
  await createEntryViaUi(page, { title: '双编辑器', markdown: '同一份 **文档** 内容' });

  const confirmIfNeeded = async () => {
    const confirm = page.getByRole('button', { name: /确定|确认|切换|继续|OK/i });
    if (await confirm.first().isVisible().catch(() => false)) await confirm.first().click();
  };

  await page.getByTestId('edit-mode-richtext').click();
  await confirmIfNeeded();
  await expect(page.getByTestId('richtext-surface')).toBeVisible();
  await expect(page.getByTestId('richtext-surface')).toContainText('同一份');

  await page.getByTestId('edit-mode-markdown').click();
  await confirmIfNeeded();
  await expect(page.getByTestId('markdown-source')).toBeVisible();
  await expect(page.getByTestId('markdown-source')).toHaveValue(/文档/);
  await ensureMarkdownMode(page);
});

test('空列表展示 empty-entries', async ({ page }) => {
  await registerViaUi(page, uniqueEmail('e2e-empty'));
  await page.goto('/#/');
  await expect(page.getByTestId('empty-entries')).toBeVisible();
});