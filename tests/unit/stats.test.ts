import { describe, expect, it } from 'vitest';
import { todayISO } from '@/core/date';
import { markdownToDoc } from '@/core/document';
import { computeStats } from '@/core/stats';
import type { DiaryEntry, MoodId } from '@/core/types';

function entryOn(date: string, overrides: Partial<DiaryEntry> = {}): DiaryEntry {
  return {
    id: `entry-${date}-${Math.random().toString(36).slice(2, 8)}`,
    title: `${date} 的日记`,
    doc: markdownToDoc('这一天写了一些文字内容'),
    edit_mode: 'markdown',
    date,
    mood: null,
    weather: null,
    location: '',
    tags: [],
    pinned: false,
    favorite: false,
    createdAt: `${date}T08:00:00.000Z`,
    updatedAt: `${date}T08:00:00.000Z`,
    deleted: false,
    ...overrides,
  };
}

describe('C-DOC@1 端侧统计', () => {
  it('todayISO 输出 YYYY-MM-DD', () => {
    expect(todayISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('空数组返回零值统计', () => {
    const stats = computeStats([], '2026-01-14');
    expect(stats.totalEntries).toBe(0);
    expect(stats.totalWords).toBe(0);
    expect(stats.currentStreak).toBe(0);
    expect(stats.longestStreak).toBe(0);
    expect(stats.moodAverage).toBeNull();
    expect(stats.heatmap).toHaveLength(140);
    expect(stats.heatmap.every((cell) => cell.count === 0)).toBe(true);
  });

  it('连续打卡与热力图按本地日期计算', () => {
    const entries = [
      entryOn('2026-01-12'),
      entryOn('2026-01-13'),
      entryOn('2026-01-14'),
      entryOn('2026-01-01'),
    ];
    const stats = computeStats(entries, '2026-01-14');
    expect(stats.totalEntries).toBe(4);
    expect(stats.currentStreak).toBe(3);
    expect(stats.longestStreak).toBeGreaterThanOrEqual(3);
    for (const date of ['2026-01-12', '2026-01-13', '2026-01-14', '2026-01-01']) {
      expect(stats.heatmap.some((cell) => cell.date === date && cell.count >= 1)).toBe(true);
    }
  });

  it('心情、天气与标签计数', () => {
    const mood = 'radiant' as MoodId;
    const entries = [
      entryOn('2026-01-12', { mood, tags: ['工作', '阅读'] }),
      entryOn('2026-01-13', { mood, tags: ['工作'] }),
      entryOn('2026-01-14', { tags: ['阅读'] }),
    ];
    const stats = computeStats(entries, '2026-01-14');
    expect(stats.moodCounts.find((item) => item.mood === mood)?.count).toBe(2);
    expect(stats.tagCounts.find((item) => item.tag === '工作')?.count).toBe(2);
    expect(stats.tagCounts.find((item) => item.tag === '阅读')?.count).toBe(2);
  });

  it('月/周字数趋势，week 为周一日期', () => {
    const entries = [entryOn('2026-01-12'), entryOn('2026-01-14')];
    const stats = computeStats(entries, '2026-01-14');
    const january = stats.wordsByMonth.find((item) => item.month === '2026-01');
    expect(january?.entries).toBe(2);
    const week = stats.wordsByWeek.find((item) => item.week === '2026-01-12');
    expect(week?.entries).toBe(2);
    expect(stats.totalWords).toBeGreaterThan(0);
    expect(stats.averageWords).toBeGreaterThan(0);
  });

  it('归属日期不随 UTC 时区迁移', () => {
    // 2026-01-14T23:30 在 UTC+8 的本地时间，UTC 日期已是 01-14 或 01-15，归属日期仍以 date 字段为准
    const entry = entryOn('2026-01-14', { createdAt: '2026-01-14T15:30:00.000Z' });
    const stats = computeStats([entry], '2026-01-14');
    expect(stats.heatmap.some((cell) => cell.date === '2026-01-14')).toBe(true);
    expect(stats.currentStreak).toBe(1);
  });
});