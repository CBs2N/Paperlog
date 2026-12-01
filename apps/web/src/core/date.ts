const DAY_MS = 86_400_000;

export function toISODate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseISODate(iso: string): Date {
  return new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)), 12);
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function isValidISODate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const parsed = parseISODate(iso);
  return !Number.isNaN(parsed.getTime()) && toISODate(parsed) === iso;
}

export function addDays(iso: string, amount: number): string {
  const date = parseISODate(iso);
  date.setDate(date.getDate() + amount);
  return toISODate(date);
}

export function daysBetween(from: string, to: string): number {
  const a = Date.UTC(Number(from.slice(0, 4)), Number(from.slice(5, 7)) - 1, Number(from.slice(8, 10)));
  const b = Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)));
  return Math.round((b - a) / DAY_MS);
}

export function recentRangeDays(today: string, count: number): string[] {
  const result: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) result.push(addDays(today, -offset));
  return result;
}

export function lastMonths(today: string, count: number): string[] {
  const date = parseISODate(today);
  const result: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const month = new Date(date.getFullYear(), date.getMonth() - offset, 1, 12);
    result.push(toISODate(month).slice(0, 7));
  }
  return result;
}

export function lastWeeks(today: string, count: number): string[] {
  const date = parseISODate(today);
  const weekday = date.getDay() || 7;
  const currentMonday = addDays(today, 1 - weekday);
  const result: string[] = [];
  for (let offset = count - 1; offset >= 0; offset -= 1) result.push(addDays(currentMonday, -offset * 7));
  return result;
}

export function weekKey(iso: string): string {
  const weekday = parseISODate(iso).getDay() || 7;
  return addDays(iso, 1 - weekday);
}
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];

export function weekdayOf(iso: string): string {
  return WEEKDAY_NAMES[parseISODate(iso).getDay()] ?? '';
}

export function formatFullDate(iso: string): string {
  const date = parseISODate(iso);
  return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日 ${weekdayOf(iso)}`;
}

export function formatShortDate(iso: string): string {
  const date = parseISODate(iso);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatRelative(iso: string, now: string | Date = new Date()): string {
  const today = typeof now === 'string' ? now : toISODate(now);
  const difference = daysBetween(today, iso);
  if (difference === 0) return '今天';
  if (difference === 1) return '昨天';
  if (difference === 2) return '前天';
  if (difference === -1) return '明天';
  if (difference > 2 && difference < 7) return `${difference} 天前`;
  if (difference < -1 && difference > -7) return `${-difference} 天后`;
  return formatShortDate(iso);
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function monthTitle(month: string): string {
  return `${month.slice(0, 4)} 年 ${Number(month.slice(5, 7))} 月`;
}

export interface CalendarCell {
  iso: string;
  day: number;
  inMonth: boolean;
}

export function monthGrid(year: number, month: number, weekStart: 0 | 1 = 1): CalendarCell[] {
  const first = new Date(year, month, 1, 12);
  const offset = (first.getDay() - weekStart + 7) % 7;
  const start = new Date(year, month, 1 - offset, 12);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index, 12);
    return { iso: toISODate(date), day: date.getDate(), inMonth: date.getMonth() === month };
  });
}

export function weekdayLabels(weekStart: 0 | 1): string[] {
  return weekStart === 1 ? [...WEEKDAY_SHORT.slice(1), WEEKDAY_SHORT[0]!] : [...WEEKDAY_SHORT];
}