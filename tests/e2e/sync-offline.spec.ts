import { expect, test } from '@playwright/test';
import {
  createEntryViaUi,
  ensureMarkdownMode,
  loginViaUi,
  registerViaUi,
  uniqueEmail,
} from '../../scripts/lib/seed.mjs';

test('双上下文：同账号跨客户端同步', async ({ browser }) => {
  const email = uniqueEmail('e2e-sync');
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const a = await contextA.newPage();
    await registerViaUi(a, email);
    const b = await contextB.newPage();
    await loginViaUi(b, email);

    await createEntryViaUi(a, { title: '同步第一篇', markdown: '来自客户端 A 的内容' });

    await b.reload();
    // reload 后解密与渲染是异步的，先等列表出现再断言，避免渲染中断导致永久失败
    await b.getByTestId('entry-item').first()
      .waitFor({ state: 'visible', timeout: 45000 })
      .catch(() => undefined);
    await expect(
      b.getByTestId('entry-item').filter({ hasText: '同步第一篇' }).first(),
    ).toBeVisible({ timeout: 45000 });

    await b.getByTestId('entry-item').filter({ hasText: '同步第一篇' }).first().click();
    const reading = b.getByTestId('reading-view');
    const editor = b.getByTestId('editor-title');
    await expect(reading.or(editor).first()).toBeVisible();
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test('新建日记后立刻写标题，跨端同步不会丢标题', async ({ browser }) => {
  const email = uniqueEmail('e2e-title');
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const a = await contextA.newPage();
    await registerViaUi(a, email);
    const b = await contextB.newPage();
    await loginViaUi(b, email);

    // 新建日记后不等待任何落库就写标题，
    // 与「新建时的保存回执姗姗来迟」形成竞态，标题不能被清空。
    await a.goto('/#/');
    await a.getByTestId('new-entry').click();
    const title = a.getByTestId('editor-title');
    await title.waitFor({ state: 'visible' });
    await title.fill('立刻写入的标题');
    await ensureMarkdownMode(a);
    await a.getByTestId('markdown-source').fill('写完就等同步');
    await a.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');

    await expect(title).toHaveValue('立刻写入的标题');

    await expect.poll(
      async () => {
        await b.reload();
        await b.getByTestId('entry-item').first()
          .waitFor({ state: 'visible', timeout: 5000 })
          .catch(() => undefined);
        return b.getByTestId('entry-item').filter({ hasText: '立刻写入的标题' }).count();
      },
      { timeout: 60000, intervals: [2000, 3000, 5000] },
    ).toBeGreaterThan(0);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});

test('离线编辑不丢失，恢复网络后自动补传', async ({ browser }) => {
  const email = uniqueEmail('e2e-offline');
  const contextA = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const contextB = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const a = await contextA.newPage();
    await registerViaUi(a, email);
    const b = await contextB.newPage();
    await loginViaUi(b, email);

    await contextA.setOffline(true);
    await createEntryViaUi(a, { title: '离线日记', markdown: '离线时书写的内容' });
    await expect(a.getByTestId('offline-banner')).toBeVisible();
    // 离线时本地列表立即可见，证明本地加密缓存可用
    await a.goto('/#/');
    await expect(a.getByTestId('entry-item').filter({ hasText: '离线日记' }).first()).toBeVisible();

    await contextA.setOffline(false);
    await expect.poll(
      async () => {
        await b.reload();
        // reload 后解密与渲染是异步的，需等待列表出现再统计，
        // 否则每次轮询都会在渲染完成前读取，永久得到 0。
        await b.getByTestId('entry-item').first()
          .waitFor({ state: 'visible', timeout: 5000 })
          .catch(() => undefined);
        return b.getByTestId('entry-item').filter({ hasText: '离线日记' }).count();
      },
      { timeout: 60000, intervals: [2000, 3000, 5000] },
    ).toBeGreaterThan(0);
  } finally {
    await contextA.close();
    await contextB.close();
  }
});