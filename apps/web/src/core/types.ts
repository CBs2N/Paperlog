export type EditMode = 'markdown' | 'richtext';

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

export type InlineMark = 'bold' | 'italic' | 'code' | 'link';

export interface Inline {
  text: string;
  marks?: InlineMark[];
  href?: string;
}

export interface ParagraphBlock {
  type: 'paragraph';
  content: Inline[];
}

export interface HeadingBlock {
  type: 'heading';
  level: 1 | 2 | 3 | 4 | 5 | 6;
  content: Inline[];
}

export interface QuoteBlock {
  type: 'quote';
  content: Inline[];
}

export interface CodeBlock {
  type: 'code';
  text: string;
  language?: string;
}

export interface BulletBlock {
  type: 'bullet';
  content: Inline[];
}

export interface ImageBlock {
  type: 'image';
  attachmentId: string;
  alt: string;
}

export type Block =
  | ParagraphBlock
  | HeadingBlock
  | QuoteBlock
  | CodeBlock
  | BulletBlock
  | ImageBlock;

export interface Doc {
  type: 'doc';
  version: 1;
  content: Block[];
}

export interface DiaryEntry {
  id: string;
  title: string;
  doc: Doc;
  edit_mode: EditMode;
  date: string;
  mood: MoodId | null;
  weather: WeatherId | null;
  location: string;
  tags: string[];
  pinned: boolean;
  favorite: boolean;
  createdAt: string;
  updatedAt: string;
  deleted: boolean;
}

export type EntryPatch = Partial<Omit<DiaryEntry, 'id' | 'createdAt'>>;

export interface EntryFilters {
  query: string;
  mood: MoodId | null;
  weather: WeatherId | null;
  tag: string | null;
  favoriteOnly: boolean;
  pinnedFirst: boolean;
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
  wordsByWeek: Array<{ week: string; words: number; entries: number }>;
  wordsByMonth: Array<{ month: string; words: number; entries: number }>;
  heatmap: Array<{ date: string; count: number; mood: MoodId | null }>;
}

export interface VaultEnrollment {
  kdf_salt: string;
  kdf_iterations: 310000;
  password_wrapped_key: string;
  recovery_salt: string;
  recovery_wrapped_key: string;
}