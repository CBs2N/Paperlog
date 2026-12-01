/** 设置与元数据的键值存储。 */
import { dbGetMeta, dbSetMeta } from './db';
import { DEFAULT_SETTINGS } from '@/domain/types';
import type { Settings } from '@/domain/types';

const SETTINGS_KEY = 'settings';
const SEEDED_KEY = 'seeded-v1';

export async function loadSettings(): Promise<Settings> {
  const stored = await dbGetMeta<Partial<Settings>>(SETTINGS_KEY);
  return { ...DEFAULT_SETTINGS, ...(stored ?? {}) };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await dbSetMeta(SETTINGS_KEY, settings);
}

export async function hasSeeded(): Promise<boolean> {
  return (await dbGetMeta<boolean>(SEEDED_KEY)) === true;
}

export async function markSeeded(): Promise<void> {
  await dbSetMeta(SEEDED_KEY, true);
}
