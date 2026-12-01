import { describe, expect, it } from 'vitest';
import {
  collectAttachmentIds,
  createEmptyDoc,
  docToHtml,
  docToMarkdown,
  docToText,
  markdownToDoc,
} from '@/core/document';
import type { DiaryEntry, Doc } from '@/core/types';

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'quote', 'code', 'bullet', 'image']);

function expectValidDoc(doc: Doc) {
  expect(doc.type).toBe('doc');
  expect(doc.version).toBe(1);
  expect(Array.isArray(doc.content)).toBe(true);
  for (const block of doc.content) expect(BLOCK_TYPES.has(block.type)).toBe(true);
}

describe('C-DOC@1 文档转换', () => {
  it('createEmptyDoc 返回空文档', () => {
    const doc = createEmptyDoc();
    expect(docToText(doc)).toBe('');
    expect(doc.content.filter((block) => block.type === 'paragraph').length).toBeLessThanOrEqual(1);
  });

  it('Markdown 往返保留标题、行内样式、引用、代码块与列表', () => {
    const markdown = [
      '# 晨间记录',
      '',
      '今天 **很有力量**，也有 *柔和* 的 `代码` 与 [链接](https://example.com)。',
      '',
      '> 一句引用',
      '',
      '```ts',
      'const answer = 42;',
      '```',
      '',
      '- 第一项',
      '- 第二项',
    ].join('\n');
    const doc = markdownToDoc(markdown);
    expectValidDoc(doc);
    expect(doc.content.some((block) => block.type === 'heading')).toBe(true);
    expect(doc.content.some((block) => block.type === 'quote')).toBe(true);
    expect(doc.content.some((block) => block.type === 'code')).toBe(true);
    expect(doc.content.filter((block) => block.type === 'bullet')).toHaveLength(2);

    const roundTrip = docToMarkdown(doc);
    expect(roundTrip).toContain('# 晨间记录');
    expect(roundTrip).toContain('**很有力量**');
    expect(roundTrip).toContain('*柔和*');
    expect(roundTrip).toContain('`代码`');
    expect(roundTrip).toContain('[链接](https://example.com)');
    expect(roundTrip).toContain('const answer = 42;');
    expect(roundTrip).toContain('- 第一项');
  });

  it('docToHtml 永远转义原始 HTML', () => {
    const doc = markdownToDoc('段落里有 <script>alert("xss")</script> 与 <b>标记</b>');
    const html = docToHtml(doc);
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('docToText 输出可读纯文本', () => {
    const text = docToText(markdownToDoc('# 标题\n\n正文 **加粗** 内容'));
    expect(text).toContain('标题');
    expect(text).toContain('加粗');
    expect(text).not.toContain('**');
  });

  it('表格与脚注降级为普通段落', () => {
    const doc = markdownToDoc('| a | b |\n| - | - |\n| 1 | 2 |\n\n脚注引用[^1]\n\n[^1]: 脚注内容');
    expectValidDoc(doc);
    expect(doc.content.every((block) => block.type === 'paragraph')).toBe(true);
  });

  it('collectAttachmentIds 收集正文中的附件 id', () => {
    const entry = {
      id: 'entry-1',
      title: '带图日记',
      doc: {
        type: 'doc',
        version: 1,
        content: [
          { type: 'image', attachmentId: 'att-1', alt: '照片' },
          { type: 'paragraph', content: [{ text: '文字' }] },
          { type: 'image', attachmentId: 'att-2', alt: '' },
        ],
      },
      edit_mode: 'markdown',
      date: '2026-01-05',
      mood: null,
      weather: null,
      location: '',
      tags: [],
      pinned: false,
      favorite: false,
      createdAt: '2026-01-05T08:00:00.000Z',
      updatedAt: '2026-01-05T08:00:00.000Z',
      deleted: false,
    } as DiaryEntry;
    expect(collectAttachmentIds(entry).sort()).toEqual(['att-1', 'att-2']);
  });
});