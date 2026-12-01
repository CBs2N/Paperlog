import { daysBetween, lastMonths, lastWeeks, recentRangeDays, todayISO, weekKey } from './date';
import { docToText } from './doc';
import type { DiaryEntry, DiaryStats, EntryFilters, MoodId, WeatherId } from './types';

const MOODS: Array<{ id: MoodId; score: number }> = [
  { id: 'radiant', score: 5 },
  { id: 'calm', score: 4 },
  { id: 'okay', score: 3 },
  { id: 'low', score: 2 },
  { id: 'heavy', score: 1 },
];

const WEATHERS: WeatherId[] = ['sunny', 'partly', 'cloudy', 'overcast', 'rain', 'storm', 'snow', 'fog', 'wind'];

export function countWords(text: string): number {
  if (!text) return 0;
  return text.match(/[\u4e00-\u9fa5]|[a-zA-Z0-9]+(?:['’-][a-zA-Z0-9]+)*/g)?.length ?? 0;
}

function entryWords(entry: DiaryEntry): number {
  return countWords(entry.title) + countWords(docToText(entry.doc));
}

function computeStreaks(dates: string[], today: string): { current: number; longest: number } {
  const unique = [...new Set(dates)].sort();
  if (!unique.length) return { current: 0, longest: 0 };
  let longest = 1;
  let run = 1;
  for (let index = 1; index < unique.length; index += 1) {
    run = daysBetween(unique[index - 1]!, unique[index]!) === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  if (daysBetween(unique[unique.length - 1]!, today) > 1) return { current: 0, longest };
  let current = 1;
  for (let index = unique.length - 1; index > 0; index -= 1) {
    if (daysBetween(unique[index - 1]!, unique[index]!) !== 1) break;
    current += 1;
  }
  return { current, longest };
}

export function sortEntries(entries: DiaryEntry[], pinnedFirst = true): DiaryEntry[] {
  return [...entries].sort((a, b) => {
    if (pinnedFirst && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function filterEntries(entries: DiaryEntry[], filters: EntryFilters): DiaryEntry[] {
  const query = filters.query.trim().toLocaleLowerCase();
  return entries.filter((entry) => {
    if (entry.deleted) return false;
    if (filters.mood && entry.mood !== filters.mood) return false;
    if (filters.weather && entry.weather !== filters.weather) return false;
    if (filters.tag && !entry.tags.includes(filters.tag)) return false;
    if (filters.favoriteOnly && !entry.favorite) return false;
    if (!query) return true;
    const haystack = `${entry.title}\n${docToText(entry.doc)}\n${entry.tags.join(' ')}\n${entry.location}`.toLocaleLowerCase();
    return haystack.includes(query);
  });
}

export function groupByDate(entries: DiaryEntry[]): Array<{ date: string; entries: DiaryEntry[] }> {
  const groups = new Map<string, DiaryEntry[]>();
  for (const entry of entries.filter((item) => !item.deleted)) {
    const group = groups.get(entry.date);
    if (group) group.push(entry);
    else groups.set(entry.date, [entry]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([date, items]) => ({ date, entries: sortEntries(items) }));
}

export function tagCounts(entries: DiaryEntry[]): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    for (const tag of new Set(entry.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function computeStats(entries: DiaryEntry[], today = todayISO()): DiaryStats {
  const active = entries.filter((entry) => !entry.deleted);
  const totalWords = active.reduce((sum, entry) => sum + entryWords(entry), 0);
  const streaks = computeStreaks(active.map((entry) => entry.date), today);
  const moodScores = active
    .map((entry) => MOODS.find((mood) => mood.id === entry.mood)?.score)
    .filter((score): score is number => score !== undefined);

  const heatmap = recentRangeDays(today, 140).map((date) => {
    const dayEntries = active.filter((entry) => entry.date === date);
    return {
      date,
      count: dayEntries.length,
      mood: dayEntries.find((entry) => entry.mood)?.mood ?? null,
    };
  });

  const wordsByWeek = lastWeeks(today, 8).map((week) => {
    const weekEntries = active.filter((entry) => weekKey(entry.date) === week);
    return {
      week,
      entries: weekEntries.length,
      words: weekEntries.reduce((sum, entry) => sum + entryWords(entry), 0),
    };
  });

  const wordsByMonth = lastMonths(today, 6).map((month) => {
    const monthEntries = active.filter((entry) => entry.date.startsWith(month));
    return {
      month,
      entries: monthEntries.length,
      words: monthEntries.reduce((sum, entry) => sum + entryWords(entry), 0),
    };
  });

  return {
    totalEntries: active.length,
    totalWords,
    averageWords: active.length ? Math.round(totalWords / active.length) : 0,
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
    moodAverage: moodScores.length
      ? Math.round((moodScores.reduce((sum, score) => sum + score, 0) / moodScores.length) * 100) / 100
      : null,
    moodCounts: MOODS.map(({ id }) => ({ mood: id, count: active.filter((entry) => entry.mood === id).length })),
    weatherCounts: WEATHERS.map((weather) => ({
      weather,
      count: active.filter((entry) => entry.weather === weather).length,
    })),
    tagCounts: tagCounts(active).slice(0, 12),
    wordsByWeek,
    wordsByMonth,
    heatmap,
  };
}