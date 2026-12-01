import { describe, expect, it } from 'vitest';
import { markdownToDoc } from '@/core/document';
import { mergeEntries } from '@/core/merge';
import type { DiaryEntry } from '@/core/types';

function makeEntry(overrides: Partial<DiaryEntry>): DiaryEntry {
  return {
    id: 'entry-1',
    title: '基础标题',
    doc: markdownToDoc('第一行\n第二行'),
    edit_mode: 'markdown',
    date: '2026-01-05',
    mood: null,
    weather: null,
    location: '原地',
    tags: ['a', 'b'],
    pinned: false,
    favorite: false,
    createdAt: '2026-01-05T08:00:00.000Z',
    updatedAt: '2026-01-05T08:00:00.000Z',
    deleted: false,
    ...overrides,
  };
}

describe('C-DOC@1 mergeEntries 三路合并', () => {
  it('仅一侧修改的单值取改变侧', () => {
    const base = makeEntry({});
    const local = makeEntry({ title: '本地新标题' });
    const remote = makeEntry({ location: '远方' });
    const merged = mergeEntries(base, local, remote);
    expect(merged.title).toBe('本地新标题');
    expect(merged.location).toBe('远方');
  });

  it('双侧修改同一单值取 updatedAt 较新侧', () => {
    const base = makeEntry({});
    const local = makeEntry({ title: '本地', updatedAt: '2026-01-05T09:00:00.000Z' });
    const remote = makeEntry({ title: '远端', updatedAt: '2026-01-05T10:00:00.000Z' });
    expect(mergeEntries(base, local, remote).title).toBe('远端');
    expect(mergeEntries(base, remote, local).title).toBe('远端');
  });

  it('tags 做相对 base 的三路集合合并', () => {
    const base = makeEntry({ tags: ['a', 'b'] });
    const local = makeEntry({ tags: ['a', 'b', 'c'] });
    const remote = makeEntry({ tags: ['a'] });
    const merged = mergeEntries(base, local, remote);
    expect([...merged.tags].sort()).toEqual(['a', 'c']);
  });

  it('正文不重叠修改同时保留', () => {
    const base = makeEntry({ doc: markdownToDoc('第一行\n第二行') });
    const local = makeEntry({ doc: markdownToDoc('第一行（本地）\n第二行') });
    const remote = makeEntry({ doc: markdownToDoc('第一行\n第二行（远端）') });
    const merged = mergeEntries(base, local, remote);
    const text = JSON.stringify(merged.doc);
    expect(text).toContain('第一行（本地）');
    expect(text).toContain('第二行（远端）');
  });

  it('正文重叠冲突按 local、分隔、remote 保留', () => {
    const base = makeEntry({ doc: markdownToDoc('共同行') });
    const local = makeEntry({ doc: markdownToDoc('本地行') });
    const remote = makeEntry({ doc: markdownToDoc('远端行') });
    const merged = mergeEntries(base, local, remote);
    const text = JSON.stringify(merged.doc);
    expect(text).toContain('本地行');
    expect(text).toContain('远端行');
    expect(text).toContain('---');
  });

  it('edit_mode 取 remote，updatedAt 取较新值，id 不变', () => {
    const base = makeEntry({});
    const local = makeEntry({ edit_mode: 'markdown', updatedAt: '2026-01-05T11:00:00.000Z' });
    const remote = makeEntry({ edit_mode: 'richtext', updatedAt: '2026-01-05T09:00:00.000Z' });
    const merged = mergeEntries(base, local, remote);
    expect(merged.id).toBe('entry-1');
    expect(merged.edit_mode).toBe('richtext');
    expect(merged.updatedAt).toBe('2026-01-05T11:00:00.000Z');
  });

  it('deleted 仅双侧相同才采用，否则为 false', () => {
    const base = makeEntry({});
    expect(mergeEntries(base, makeEntry({ deleted: true }), makeEntry({})).deleted).toBe(false);
    expect(mergeEntries(base, makeEntry({ deleted: true }), makeEntry({ deleted: true })).deleted).toBe(true);
    expect(mergeEntries(base, makeEntry({}), makeEntry({})).deleted).toBe(false);
  });

  it('不修改任何输入对象', () => {
    const base = makeEntry({});
    const local = makeEntry({ title: '本地', tags: ['x'] });
    const remote = makeEntry({ title: '远端', doc: markdownToDoc('远端正文') });
    const snapshot = JSON.stringify([base, local, remote]);
    mergeEntries(base, local, remote);
    expect(JSON.stringify([base, local, remote])).toBe(snapshot);
  });
});