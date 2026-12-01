import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { todayISO } from '@/core/date';
import { createEmptyDoc, docToMarkdown, docToText, markdownToDoc } from '@/core/document';
import { computeStats } from '@/core/stats';
import type {
  DiaryEntry,
  DiaryStats,
  EditMode,
  EntryFilters,
  EntryPatch,
} from '@/core/types';
import type { LocalSnapshot, NetworkState, PaperlogPlatform, SaveOutcome } from '@/platform';
import { useAuthStore } from './auth';
import { getPlatform } from './platform';


export const DEFAULT_FILTERS: EntryFilters = {
  query: '',
  mood: null,
  weather: null,
  tag: null,
  favoriteOnly: false,
  pinnedFirst: true,
};

function createId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '操作失败，请稍后重试';
}

function sortEntries(entries: DiaryEntry[], pinnedFirst: boolean): DiaryEntry[] {
  return [...entries].sort((a, b) => {
    if (pinnedFirst && a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.date !== b.date) return b.date.localeCompare(a.date);
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export const useEntriesStore = defineStore('entries', () => {
  const auth = useAuthStore();
  const entries = ref<DiaryEntry[]>([]);
  const hydrated = ref(false);
  const activeId = ref<string | null>(null);
  const filters = ref<EntryFilters>({ ...DEFAULT_FILTERS });
  const network = ref<NetworkState>({
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    pending: 0,
    syncing: false,
    lastError: null,
  });
  const lastError = ref<string | null>(null);
  const versions = ref<Record<string, number>>({});
  let disposePlatformListeners: (() => void) | null = null;

  const liveEntries = computed(() => entries.value.filter((entry) => !entry.deleted));
  const sorted = computed(() => sortEntries(liveEntries.value, filters.value.pinnedFirst));
  const visible = computed(() => {
    const query = filters.value.query.trim().toLocaleLowerCase();
    return liveEntries.value.filter((entry) => {
      if (filters.value.mood && entry.mood !== filters.value.mood) return false;
      if (filters.value.weather && entry.weather !== filters.value.weather) return false;
      if (filters.value.tag && !entry.tags.includes(filters.value.tag)) return false;
      if (filters.value.favoriteOnly && !entry.favorite) return false;
      if (!query) return true;
      const haystack = [entry.title, docToText(entry.doc), entry.location, ...entry.tags]
        .join('\n')
        .toLocaleLowerCase();
      return haystack.includes(query);
    });
  });
  const visibleSorted = computed(() => sortEntries(visible.value, filters.value.pinnedFirst));
  const activeEntry = computed(
    () => entries.value.find((entry) => entry.id === activeId.value && !entry.deleted) ?? null,
  );
  const stats = computed<DiaryStats>(() => computeStats(liveEntries.value));
  const hasEntries = computed(() => liveEntries.value.length > 0);
  const grouped = computed(() => {
    const groups = new Map<string, DiaryEntry[]>();
    for (const entry of visibleSorted.value) {
      const group = groups.get(entry.date);
      if (group) group.push(entry);
      else groups.set(entry.date, [entry]);
    }
    return [...groups.entries()].map(([date, items]) => ({ date, entries: items }));
  });
  const tags = computed(() => {
    const counts = new Map<string, number>();
    for (const entry of liveEntries.value) {
      for (const tag of entry.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  });

  function selectNextActive(): void {
    if (activeId.value && entries.value.some((entry) => entry.id === activeId.value && !entry.deleted)) {
      return;
    }
    activeId.value = sorted.value[0]?.id ?? null;
  }

  function applySnapshot(snapshot: LocalSnapshot): void {
    entries.value = snapshot.entries;
    versions.value = { ...snapshot.versions };
    network.value = { ...network.value, pending: snapshot.pending };
    hydrated.value = true;
    selectNextActive();
  }

  function applyOutcome(outcome: SaveOutcome): void {
    const index = entries.value.findIndex((entry) => entry.id === outcome.entry.id);
    if (index < 0) entries.value = [outcome.entry, ...entries.value];
    // 已存在的条目不做整体替换：outcome.entry 是「保存那一刻」的快照，
    // 而内存里的条目可能已经带上用户保存后继续输入的内容。
    // 整体替换会把这些新内容回退掉（例如新建日记时的空标题回填覆盖刚输入的标题）。
    versions.value = { ...versions.value, [outcome.entry.id]: outcome.version };
    network.value = { ...network.value, pending: outcome.pending };
    selectNextActive();
  }

  function listenToPlatform(platform: PaperlogPlatform): void {
    if (disposePlatformListeners) return;
    const unsubscribe = platform.subscribe(() => {
      void syncNow();
    });
    const stopNetwork = platform.onNetwork((state) => {
      network.value = state;
    });
    disposePlatformListeners = () => {
      unsubscribe();
      stopNetwork();
    };
  }

  function clearEntries(): void {
    disposePlatformListeners?.();
    disposePlatformListeners = null;
    entries.value = [];
    versions.value = {};
    activeId.value = null;
    hydrated.value = true;
    network.value = { ...network.value, pending: 0, syncing: false };
  }

  async function hydrate(): Promise<void> {
    if (!auth.user) {
      clearEntries();
      return;
    }
    hydrated.value = false;
    lastError.value = null;
    try {
      const platform = await getPlatform();
      listenToPlatform(platform);
      applySnapshot(await platform.sync());
    } catch (cause) {
      lastError.value = errorMessage(cause);
      try {
        applySnapshot(await (await getPlatform()).loadEntries());
      } catch (localCause) {
        lastError.value = errorMessage(localCause);
        hydrated.value = true;
      }
    }
  }

  async function persist(entry: DiaryEntry, baseVersion: number): Promise<void> {
    try {
      const outcome = await (await getPlatform()).saveEntry(entry, baseVersion);
      applyOutcome(outcome);
      lastError.value = null;
    } catch (cause) {
      lastError.value = errorMessage(cause);
    }
  }

  async function createEntry(input: Partial<EntryPatch> = {}): Promise<string> {
    const now = new Date().toISOString();
    const entry: DiaryEntry = {
      id: createId(),
      title: input.title ?? '',
      doc: input.doc ?? createEmptyDoc(),
      edit_mode: input.edit_mode ?? 'markdown',
      date: input.date ?? todayISO(),
      mood: input.mood ?? null,
      weather: input.weather ?? null,
      location: input.location ?? '',
      tags: [...(input.tags ?? [])],
      pinned: input.pinned ?? false,
      favorite: input.favorite ?? false,
      createdAt: now,
      updatedAt: now,
      deleted: false,
    };
    entries.value = [entry, ...entries.value];
    activeId.value = entry.id;
    await persist(entry, 0);
    return entry.id;
  }

  async function updateEntry(id: string, patch: EntryPatch): Promise<void> {
    const current = entries.value.find((entry) => entry.id === id);
    if (!current) return;
    const next: DiaryEntry = {
      ...current,
      ...patch,
      id: current.id,
      createdAt: current.createdAt,
      tags: patch.tags ? [...patch.tags] : current.tags,
      updatedAt: new Date().toISOString(),
    };
    entries.value = entries.value.map((entry) => (entry.id === id ? next : entry));
    await persist(next, versions.value[id] ?? 0);
  }

  async function toggleFlag(id: string, key: 'pinned' | 'favorite'): Promise<void> {
    const current = entries.value.find((entry) => entry.id === id);
    if (current) await updateEntry(id, { [key]: !current[key] } as EntryPatch);
  }

  async function removeEntry(id: string): Promise<void> {
    const current = entries.value.find((entry) => entry.id === id);
    if (!current) return;
    entries.value = entries.value.map((entry) =>
      entry.id === id ? { ...entry, deleted: true, updatedAt: new Date().toISOString() } : entry,
    );
    selectNextActive();
    try {
      const outcome = await (await getPlatform()).deleteEntry(id, versions.value[id] ?? 0);
      applyOutcome(outcome);
      lastError.value = null;
    } catch (cause) {
      lastError.value = errorMessage(cause);
    }
  }

  function setActive(id: string | null): void {
    activeId.value = id;
  }

  function setFilters(patch: Partial<EntryFilters>): void {
    filters.value = { ...filters.value, ...patch };
  }

  function resetFilters(): void {
    filters.value = { ...DEFAULT_FILTERS, pinnedFirst: filters.value.pinnedFirst };
  }

  async function convertEntryMode(id: string, mode: EditMode): Promise<void> {
    const current = entries.value.find((entry) => entry.id === id);
    if (!current || current.edit_mode === mode) return;
    const doc = markdownToDoc(docToMarkdown(current.doc));
    await updateEntry(id, { doc, edit_mode: mode });
  }

  async function syncNow(): Promise<void> {
    if (!auth.user) {
      clearEntries();
      return;
    }
    network.value = { ...network.value, syncing: true };
    try {
      applySnapshot(await (await getPlatform()).sync());
      lastError.value = null;
    } catch (cause) {
      lastError.value = errorMessage(cause);
    } finally {
      network.value = { ...network.value, syncing: false };
    }
  }

  async function importEntries(incoming: DiaryEntry[]): Promise<void> {
    for (const imported of incoming) {
      const existing = entries.value.find((entry) => entry.id === imported.id);
      const entry: DiaryEntry = { ...imported, tags: [...imported.tags] };
      if (existing) {
        entries.value = entries.value.map((item) => (item.id === entry.id ? entry : item));
      } else {
        entries.value = [entry, ...entries.value];
      }
      await persist(entry, versions.value[entry.id] ?? 0);
    }
    selectNextActive();
  }

  return {
    entries,
    hydrated,
    activeId,
    activeEntry,
    visibleSorted,
    filters,
    stats,
    network,
    lastError,
    sorted,
    visible,
    grouped,
    tags,
    hasEntries,
    hydrate,
    createEntry,
    updateEntry,
    toggleFlag,
    removeEntry,
    setActive,
    setFilters,
    resetFilters,
    convertEntryMode,
    syncNow,
    importEntries,
  };
});
