/** 导出 / 导入：JSON 备份与 Markdown 归档。 */
import { isValidISODate } from '@/core/date';
import type { DiaryEntry } from '@/domain/types';
import type { MoodId } from '@/domain/types';
import type { WeatherId } from '@/domain/types';

const MOOD_IDS: MoodId[] = ['radiant', 'calm', 'okay', 'low', 'heavy'];
const WEATHER_IDS: WeatherId[] = [
  'sunny', 'partly', 'cloudy', 'overcast', 'rain', 'storm', 'snow', 'fog', 'wind',
];

export function entryToMarkdown(entry: DiaryEntry): string {
  const lines: string[] = [];
  lines.push(`# ${entry.title || '无题'}`);
  lines.push('');
  const meta: string[] = [`📅 ${entry.date}`];
  if (entry.mood) meta.push(`心情：${entry.mood}`);
  if (entry.weather) meta.push(`天气：${entry.weather}`);
  if (entry.location) meta.push(`📍 ${entry.location}`);
  if (entry.tags.length > 0) meta.push(`标签：${entry.tags.map((t) => `#${t}`).join(' ')}`);
  lines.push(`> ${meta.join(' · ')}`);
  lines.push('');
  lines.push(entry.body.trim() || '*（正文为空）*');
  lines.push('');
  return lines.join('\n');
}

export function entriesToMarkdown(entries: DiaryEntry[]): string {
  const sorted = [...entries].sort((a, b) => (a.date < b.date ? -1 : 1));
  const header = `# 纸间 Paperlog 日记归档\n\n共 ${entries.length} 篇 · 导出于 ${new Date().toLocaleString('zh-CN')}\n\n---\n\n`;
  return header + sorted.map(entryToMarkdown).join('\n---\n\n');
}

export function downloadText(filename: string, text: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportJson(entries: DiaryEntry[]): void {
  downloadText(
    `paperlog-backup-${new Date().toISOString().slice(0, 10)}.json`,
    JSON.stringify({ app: 'paperlog', version: 1, entries }, null, 2),
    'application/json',
  );
}

export function exportMarkdown(entries: DiaryEntry[]): void {
  downloadText(`paperlog-archive-${new Date().toISOString().slice(0, 10)}.md`, entriesToMarkdown(entries));
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function toStringOr(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

/** 宽松解析并清洗导入数据，损坏字段回退为安全默认值。 */
export function parseImport(json: string): DiaryEntry[] {
  const data: unknown = JSON.parse(json);
  const raw = Array.isArray(data) ? data : (data as { entries?: unknown }).entries;
  if (!Array.isArray(raw)) throw new Error('文件格式不正确：缺少 entries 数组');

  const now = new Date().toISOString();
  return raw.map((item, index): DiaryEntry => {
    const e = (item ?? {}) as Record<string, unknown>;
    const date = isValidISODate(toStringOr(e.date, '')) ? toStringOr(e.date, '') : new Date().toISOString().slice(0, 10);
    const mood = MOOD_IDS.includes(e.mood as MoodId) ? (e.mood as MoodId) : null;
    const weather = WEATHER_IDS.includes(e.weather as WeatherId) ? (e.weather as WeatherId) : null;
    return {
      id: toStringOr(e.id, `imported-${Date.now()}-${index}`),
      title: toStringOr(e.title, ''),
      body: toStringOr(e.body, ''),
      date,
      mood,
      weather,
      location: toStringOr(e.location, ''),
      tags: toStringArray(e.tags),
      pinned: e.pinned === true,
      favorite: e.favorite === true,
      createdAt: toStringOr(e.createdAt, now),
      updatedAt: toStringOr(e.updatedAt, now),
    };
  });
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'));
    reader.readAsText(file);
  });
}
