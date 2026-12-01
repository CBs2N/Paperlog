export const SEED_PASSWORD = 'paperlog-seed-password-1';

export function uniqueEmail(prefix = 'seed') {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@paperlog.test`;
}

// 固定内容：标题与正文逐字固定，保证不同轮次截图可对比
export const SEED_ENTRIES = [
  {
    title: '晨间书桌',
    markdown: [
      '# 晨间书桌',
      '',
      '今天整理了桌面，**读完两章**《禅与摩托车维修艺术》，也写了 *一点笔记*。',
      '',
      '> 安静地记录，是一种长期主义。',
      '',
      '- 手冲咖啡',
      '- 整理标签',
      '- 复盘昨天',
    ].join('\n'),
  },
  {
    title: '雨后的公园',
    markdown: [
      '# 雨后的公园',
      '',
      '雨停之后空气很清新，跑道边的积水映着晚霞。',
      '',
      '走了四公里，想到一个 **新点子**：把每周统计做成可分享的小卡片。',
      '',
      '- 散步四公里',
      '- 拍了三张照片',
    ].join('\n'),
  },
  {
    title: '代码与进度',
    markdown: [
      '# 代码与进度',
      '',
      '今天完成了同步层的冲突合并，顺手补了单元测试。',
      '',
      '```ts',
      "const merged = mergeEntries(base, local, remote);",
      "console.log(merged.updatedAt);",
      '```',
      '',
      '明天继续处理附件重试队列。',
    ].join('\n'),
  },
];

export async function dismissRecoveryDialog(page) {
  const recovery = page.getByTestId('recovery-code');
  if (await recovery.first().isVisible().catch(() => false)) {
    const close = page.getByRole('button', { name: /关闭|知道了|完成|我已保存|继续|确定|OK/i });
    if (await close.first().isVisible().catch(() => false)) await close.first().click();
    else await page.keyboard.press('Escape');
  }
}

export async function registerViaUi(page, email, password = SEED_PASSWORD) {
  await page.goto('/#/login');
  await page.getByTestId('register-link').click();
  await page.getByTestId('login-email').fill(email);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await dismissRecoveryDialog(page);
  await page.getByTestId('new-entry').waitFor({ state: 'visible' });
}

export async function loginViaUi(page, email, password = SEED_PASSWORD) {
  await page.goto('/#/login');
  await page.getByTestId('login-email').fill(email);
  await page.getByTestId('login-password').fill(password);
  await page.getByTestId('login-submit').click();
  await page.getByTestId('new-entry').waitFor({ state: 'visible' });
}

export async function ensureMarkdownMode(page) {
  const source = page.getByTestId('markdown-source');
  if (await source.isVisible().catch(() => false)) return;
  await page.getByTestId('edit-mode-markdown').click();
  const confirm = page.getByRole('button', { name: /确定|确认|切换|继续|OK/i });
  if (await confirm.first().isVisible().catch(() => false)) await confirm.first().click();
  await source.waitFor({ state: 'visible' });
}

export async function createEntryViaUi(page, { title, markdown }) {
  await page.goto('/#/');
  await page.getByTestId('new-entry').click();
  const titleInput = page.getByTestId('editor-title');
  await titleInput.waitFor({ state: 'visible' });
  await titleInput.fill(title);
  await ensureMarkdownMode(page);
  await page.getByTestId('markdown-source').fill(markdown);
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+s' : 'Control+s');
  // 等待草稿落库与推送完成，避免下一条种子覆盖未保存内容
  await page.waitForTimeout(600);
}

export async function seedEntriesViaUi(page, entries = SEED_ENTRIES) {
  for (const entry of entries) await createEntryViaUi(page, entry);
  await page.goto('/#/');
  await page.getByTestId('entry-item').first().waitFor({ state: 'visible' });
  await page.waitForLoadState('networkidle');
}