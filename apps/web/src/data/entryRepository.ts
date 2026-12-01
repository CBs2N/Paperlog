import type { DiaryEntry } from '@/domain/types';

/**
 * 日记仓储接口。Web 端用 IndexedDB 实现；
 * 桌面端可无缝替换为 SQLite（Rust 核心）实现，业务层零改动。
 */
export interface EntryRepository {
  listAll(): Promise<DiaryEntry[]>;
  save(entry: DiaryEntry): Promise<void>;
  remove(id: string): Promise<void>;
  replaceAll(entries: DiaryEntry[]): Promise<void>;
  clear(): Promise<void>;
}
