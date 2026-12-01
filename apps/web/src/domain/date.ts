/** 日期工具：全部基于本地时区，日期一律用 YYYY-MM-DD 字符串传递。 */

const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];
const MS_PER_DAY = 86_400_000;

export function toISODate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseISODate(iso: string): Date {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const d = Number(iso.slice(8, 10));
  return new Date(y, m - 1, d, 12, 0, 0, 0);
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function isValidISODate(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const parsed = parseISODate(iso);
  return !Number.isNaN(parsed.getTime()) && toISODate(parsed) === iso;
}

export function addDays(iso: string, days: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + days);
  return toISODate(d);
}

export function daysBetween(fromISO: string, toISO: string): number {
  const a = parseISODate(fromISO).getTime();
  const b = parseISODate(toISO).getTime();
  return Math.round((b - a) / MS_PER_DAY);
}

export function weekdayOf(iso: string): string {
  const day = parseISODate(iso).getDay();
  return WEEKDAY_NAMES[day] ?? '';
}

export function formatFullDate(iso: string): string {
  const d = parseISODate(iso);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${weekdayOf(iso)}`;
}

export function formatShortDate(iso: string): string {
  const d = parseISODate(iso);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function formatRelative(iso: string, now: string | Date = new Date()): string {
  const today = typeof now === 'string' ? now : toISODate(now);
  const diff = daysBetween(today, iso);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff === 2) return '前天';
  if (diff === -1) return '明天';
  if (diff > 2 && diff < 7) return `${diff} 天前`;
  if (diff < 0) return formatShortDate(iso);
  return formatShortDate(iso);
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function monthTitle(monthKeyStr: string): string {
  const [y, m] = monthKeyStr.split('-');
  return `${y} 年 ${Number(m)} 月`;
}

export interface CalendarCell {
  iso: string;
  day: number;
  inMonth: boolean;
}

/** 生成 6×7 的月历网格，weekStart: 0=周日 1=周一 */
export function monthGrid(year: number, month: number, weekStart: 0 | 1 = 1): CalendarCell[] {
  const first = new Date(year, month, 1, 12);
  const offset = (first.getDay() - weekStart + 7) % 7;
  const start = new Date(year, month, 1 - offset, 12);
  const cells: CalendarCell[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12);
    cells.push({
      iso: toISODate(d),
      day: d.getDate(),
      inMonth: d.getMonth() === month,
    });
  }
  return cells;
}

export function weekdayLabels(weekStart: 0 | 1): string[] {
  const labels = weekStart === 1 ? [...WEEKDAY_SHORT.slice(1), WEEKDAY_SHORT[0]!] : WEEKDAY_SHORT;
  return labels;
}

export function recentRangeDays(today: string, days: number): string[] {
  const out: string[] = [];
  for (let i = days - 1; i >= 0; i--) out.push(addDays(today, -i));
  return out;
}

export function lastMonths(today: string, count: number): string[] {
  const d = parseISODate(today);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const m = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(monthKey(toISODate(m)));
  }
  return out;
}
