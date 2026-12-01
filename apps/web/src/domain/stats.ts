import { MOODS } from './mood';
import { WEATHERS } from './weather';
import { daysBetween, lastMonths, monthKey, recentRangeDays, todayISO } from './date';
import type { DiaryEntry, DiaryStats, MoodId, WeatherId } from './types';

/** 中英混排字数：汉字按字，英文/数字按词 */
export function countWords(text: string): number {
  if (!text) return 0;
  const matches = text.match(/[\u4e00-\u9fa5]|[a-zA-Z0-9]+(?:['’-][a-zA-Z0-9]+)*/g);
  return matches ? matches.length : 0;
}

export function sortEntries(entries: DiaryEntry[], pinnedFirst = true): DiaryEntry[] {
  const sorted = [...entries];
  sorted.sort((a, b) => {
    if (pinnedFirst && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    return a.updatedAt < b.updatedAt ? 1 : -1;
  });
  return sorted;
}

export function filterEntries(
  entries: DiaryEntry[],
  filters: {
    query: string;
    mood: MoodId | null;
    weather: WeatherId | null;
    tag: string | null;
    favoriteOnly: boolean;
  },
): DiaryEntry[] {
  const q = filters.query.trim().toLowerCase();
  return entries.filter((e) => {
    if (filters.mood && e.mood !== filters.mood) return false;
    if (filters.weather && e.weather !== filters.weather) return false;
    if (filters.tag && !e.tags.includes(filters.tag)) return false;
    if (filters.favoriteOnly && !e.favorite) return false;
    if (q) {
      const haystack = `${e.title}\n${e.body}\n${e.tags.join(' ')}\n${e.location}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

export function groupByDate(entries: DiaryEntry[]): Array<{ date: string; entries: DiaryEntry[] }> {
  const groups = new Map<string, DiaryEntry[]>();
  for (const e of entries) {
    const list = groups.get(e.date);
    if (list) list.push(e);
    else groups.set(e.date, [e]);
  }
  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, items]) => ({ date, entries: sortEntries(items) }));
}

export function tagCounts(entries: DiaryEntry[]): Array<{ tag: string; count: number }> {
  const map = new Map<string, number>();
  for (const e of entries) {
    for (const t of e.tags) map.set(t, (map.get(t) ?? 0) + 1);
  }
  return [...map.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

function computeStreaks(dates: string[], today: string): { current: number; longest: number } {
  if (dates.length === 0) return { current: 0, longest: 0 };
  const unique = [...new Set(dates)].sort();
  let longest = 1;
  let run = 1;
  for (let i = 1; i < unique.length; i++) {
    const prev = unique[i - 1]!;
    const cur = unique[i]!;
    run = daysBetween(prev, cur) === 1 ? run + 1 : 1;
    if (run > longest) longest = run;
  }
  // 当前连续：从今天（或昨天）往前数
  const last = unique[unique.length - 1]!;
  const gap = daysBetween(last, today);
  if (gap > 1) return { current: 0, longest };
  let current = 1;
  for (let i = unique.length - 1; i > 0; i--) {
    const prev = unique[i - 1]!;
    const cur = unique[i]!;
    if (daysBetween(prev, cur) === 1) current++;
    else break;
  }
  return { current, longest };
}

export function computeStats(entries: DiaryEntry[], today = todayISO()): DiaryStats {
  const totalWords = entries.reduce((sum, e) => sum + countWords(e.body) + countWords(e.title), 0);
  const { current, longest } = computeStreaks(
    entries.map((e) => e.date),
    today,
  );

  const moodCounts = MOODS.map(({ id }) => ({
    mood: id,
    count: entries.filter((e) => e.mood === id).length,
  }));
  const weatherCounts = WEATHERS.map(({ id }) => ({
    weather: id,
    count: entries.filter((e) => e.weather === id).length,
  }));

  const moodScores = entries
    .map((e) => (e.mood ? MOODS.find((m) => m.id === e.mood)?.score ?? null : null))
    .filter((s): s is number => s !== null);
  const moodAverage =
    moodScores.length > 0
      ? Math.round((moodScores.reduce((a, b) => a + b, 0) / moodScores.length) * 100) / 100
      : null;

  const heatDates = recentRangeDays(today, 140);
  const heatmap = heatDates.map((date) => {
    const dayEntries = entries.filter((e) => e.date === date);
    return {
      date,
      count: dayEntries.length,
      mood: (dayEntries.find((e) => e.mood)?.mood ?? null) as MoodId | null,
    };
  });

  const wordsByMonth = lastMonths(today, 6).map((month) => {
    const monthEntries = entries.filter((e) => monthKey(e.date) === month);
    return {
      month,
      entries: monthEntries.length,
      words: monthEntries.reduce(
        (sum, e) => sum + countWords(e.body) + countWords(e.title),
        0,
      ),
    };
  });

  return {
    totalEntries: entries.length,
    totalWords,
    averageWords: entries.length ? Math.round(totalWords / entries.length) : 0,
    currentStreak: current,
    longestStreak: longest,
    moodAverage,
    moodCounts,
    weatherCounts,
    tagCounts: tagCounts(entries).slice(0, 12),
    wordsByMonth,
    heatmap,
  };
}
