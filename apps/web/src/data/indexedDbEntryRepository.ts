import { dbClear, dbDelete, dbGetAll, dbPut, dbPutMany, STORE_ENTRIES } from './db';
import type { EntryRepository } from './entryRepository';
import type { DiaryEntry } from '@/domain/types';

export class IndexedDbEntryRepository implements EntryRepository {
  async listAll(): Promise<DiaryEntry[]> {
    return dbGetAll<DiaryEntry>(STORE_ENTRIES);
  }

  async save(entry: DiaryEntry): Promise<void> {
    await dbPut(STORE_ENTRIES, entry);
  }

  async remove(id: string): Promise<void> {
    await dbDelete(STORE_ENTRIES, id);
  }

  async replaceAll(entries: DiaryEntry[]): Promise<void> {
    await dbClear(STORE_ENTRIES);
    await dbPutMany(STORE_ENTRIES, entries);
  }

  async clear(): Promise<void> {
    await dbClear(STORE_ENTRIES);
  }
}

export const entryRepository: EntryRepository = new IndexedDbEntryRepository();
