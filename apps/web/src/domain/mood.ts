import type { MoodId } from './types';

export interface MoodMeta {
  id: MoodId;
  label: string;
  glyph: string;
  score: number;
}

export const MOODS: readonly MoodMeta[] = [
  { id: 'radiant', label: '灿烂', glyph: '😄', score: 5 },
  { id: 'calm', label: '平静', glyph: '🙂', score: 4 },
  { id: 'okay', label: '还行', glyph: '😐', score: 3 },
  { id: 'low', label: '低落', glyph: '🙁', score: 2 },
  { id: 'heavy', label: '沉重', glyph: '😣', score: 1 },
] as const;

const MOOD_MAP = new Map<MoodId, MoodMeta>(MOODS.map((m) => [m.id, m]));

export function moodMeta(id: MoodId | null): MoodMeta | null {
  return id ? MOOD_MAP.get(id) ?? null : null;
}

export function moodLabel(id: MoodId | null): string {
  return moodMeta(id)?.label ?? '未记录';
}
