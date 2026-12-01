/**
 * 领域模型与纯逻辑层。
 * 这一层禁止引用任何浏览器 / 框架 API，保证可被 Web、桌面、移动端复用，
 * 也便于未来迁移到 Rust 核心时保持同构。
 */

export type MoodId = 'radiant' | 'calm' | 'okay' | 'low' | 'heavy';
export type WeatherId =
  | 'sunny'
  | 'partly'
  | 'cloudy'
  | 'overcast'
  | 'rain'
  | 'storm'
  | 'snow'
  | 'fog'
  | 'wind';

export interface DiaryEntry {
  id: string;
  title: string;
  body: string;
  /** 日记归属日期，格式 YYYY-MM-DD */
  date: string;
  mood: MoodId | null;
  weather: WeatherId | null;
  location: string;
  tags: string[];
  pinned: boolean;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EntryInput {
  title: string;
  body: string;
  date: string;
  mood: MoodId | null;
  weather: WeatherId | null;
  location: string;
  tags: string[];
}

export interface EntryFilters {
  query: string;
  mood: MoodId | null;
  weather: WeatherId | null;
  tag: string | null;
  favoriteOnly: boolean;
  pinnedFirst: boolean;
}

export type EditorMode = 'write' | 'split' | 'preview';
export type ThemeId = 'paper' | 'ink' | 'moss' | 'dusk';

export interface Settings {
  theme: ThemeId;
  editorMode: EditorMode;
  fontScale: number;
  weekStart: 0 | 1;
}

export interface DiaryStats {
  totalEntries: number;
  totalWords: number;
  averageWords: number;
  currentStreak: number;
  longestStreak: number;
  moodAverage: number | null;
  moodCounts: Array<{ mood: MoodId; count: number }>;
  weatherCounts: Array<{ weather: WeatherId; count: number }>;
  tagCounts: Array<{ tag: string; count: number }>;
  wordsByMonth: Array<{ month: string; words: number; entries: number }>;
  heatmap: Array<{ date: string; count: number; mood: MoodId | null }>;
}

export const DEFAULT_FILTERS: EntryFilters = {
  query: '',
  mood: null,
  weather: null,
  tag: null,
  favoriteOnly: false,
  pinnedFirst: true,
};

export const DEFAULT_SETTINGS: Settings = {
  theme: 'paper',
  editorMode: 'split',
  fontScale: 1,
  weekStart: 1,
};
