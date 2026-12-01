<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import Icon from './Icon.vue';
import WeatherGlyph from './WeatherGlyph.vue';
import { MOODS, moodMeta } from '@/domain/mood';
import { formatRelative, todayISO } from '@/core/date';
import { docToText } from '@/core/document';
import { countWords } from '@/core/stats';
import type { DiaryEntry } from '@/core/types';
import { useEntriesStore } from '@/stores/entries';
import { useUiStore } from '@/stores/ui';

const entries = useEntriesStore();
const ui = useUiStore();
const router = useRouter();
const showFilters = ref(false);
const today = todayISO();
const filtersActive = computed(
  () =>
    entries.filters.query.trim() !== '' ||
    entries.filters.mood !== null ||
    entries.filters.weather !== null ||
    entries.filters.tag !== null ||
    entries.filters.favoriteOnly,
);

function text(entry: DiaryEntry): string {
  return docToText(entry.doc);
}

function excerpt(entry: DiaryEntry): string {
  return text(entry).replace(/\s+/g, ' ').trim().slice(0, 100) || '（空白日记）';
}

function words(entry: DiaryEntry): number {
  return countWords(`${entry.title}\n${text(entry)}`);
}

async function openEntry(id: string): Promise<void> {
  entries.setActive(id);
  if (window.innerWidth < 900) {
    ui.setMobileEditorOpen(false);
    await router.push(`/entry/${id}`);
  }
}
</script>

<template>
  <div class="entry-list">
    <div class="entry-list__head">
      <div class="entry-list__search">
        <Icon name="search" :size="15" />
        <input
          :value="entries.filters.query"
          class="entry-list__search-input"
          data-testid="search-input"
          type="search"
          placeholder="搜索标题、正文、标签…"
          @input="entries.setFilters({ query: ($event.target as HTMLInputElement).value })"
        />
        <button
          type="button"
          class="entry-list__filter-btn"
          :class="{ 'entry-list__filter-btn--on': filtersActive }"
          title="筛选"
          @click="showFilters = !showFilters"
        >
          <Icon name="filter" :size="15" />
        </button>
      </div>

      <div v-if="showFilters" class="entry-list__filters">
        <span class="entry-list__filter-label">心情</span>
        <div class="entry-list__chips">
          <button
            v-for="mood in MOODS"
            :key="mood.id"
            type="button"
            class="chip"
            :class="{ 'chip--on': entries.filters.mood === mood.id }"
            @click="entries.setFilters({ mood: entries.filters.mood === mood.id ? null : mood.id })"
          >
            {{ mood.glyph }} {{ mood.label }}
          </button>
        </div>
        <span class="entry-list__filter-label">天气</span>
        <div class="entry-list__chips">
          <button
            v-for="weather in ['sunny', 'partly', 'cloudy', 'overcast', 'rain', 'storm', 'snow', 'fog', 'wind']"
            :key="weather"
            type="button"
            class="chip"
            :class="{ 'chip--on': entries.filters.weather === weather }"
            @click="entries.setFilters({ weather: entries.filters.weather === weather ? null : (weather as never) })"
          >
            <WeatherGlyph :weather="weather as never" :size="13" />
          </button>
        </div>
        <div class="entry-list__chips">
          <button type="button" class="chip" :class="{ 'chip--on': entries.filters.favoriteOnly }" @click="entries.setFilters({ favoriteOnly: !entries.filters.favoriteOnly })">⭐ 收藏</button>
          <button
            v-for="tag in entries.tags.slice(0, 8)"
            :key="tag.tag"
            type="button"
            class="chip"
            :class="{ 'chip--on': entries.filters.tag === tag.tag }"
            @click="entries.setFilters({ tag: entries.filters.tag === tag.tag ? null : tag.tag })"
          >#{{ tag.tag }}</button>
          <button v-if="filtersActive" type="button" class="chip" @click="entries.resetFilters()">清除</button>
        </div>
      </div>
    </div>

    <div class="entry-list__meta">
      <span>共 {{ entries.visibleSorted.length }} 篇</span>
      <span v-if="filtersActive" class="entry-list__meta-filter">筛选中</span>
    </div>

    <div class="entry-list__scroll">
      <div v-if="!entries.hydrated" class="entry-list__empty">正在读取日记…</div>
      <div v-else-if="entries.visibleSorted.length === 0" class="entry-list__empty" data-testid="empty-entries">
        <Icon name="book" :size="30" />
        <p>{{ entries.hasEntries ? '没有匹配的日记' : '还没有日记，写下第一篇吧' }}</p>
      </div>

      <template v-else>
      <section v-for="group in entries.grouped" :key="group.date" class="entry-list__group">
        <header class="entry-list__group-head">
          <span class="entry-list__group-date">{{ formatRelative(group.date, today) }}</span>
          <span class="entry-list__group-sub">{{ group.date }} · {{ group.entries.length }} 篇</span>
        </header>

        <button
          v-for="entry in group.entries"
          :key="entry.id"
          type="button"
          class="entry-card"
          :class="{ 'entry-card--on': entries.activeId === entry.id }"
          data-testid="entry-item"
          :data-entry-id="entry.id"
          @click="openEntry(entry.id)"
        >
          <span class="entry-card__top">
            <span v-if="entry.mood" class="entry-card__mood" :style="{ background: `var(--mood-${entry.mood})` }" :title="moodMeta(entry.mood)?.label" />
            <strong class="entry-card__title">{{ entry.title || '无题' }}</strong>
          </span>
          <span class="entry-card__excerpt">{{ excerpt(entry) }}</span>
          <span class="entry-card__foot">
            <span class="entry-card__tags">
              <span v-for="tag in entry.tags.slice(0, 3)" :key="tag" class="entry-card__tag">#{{ tag }}</span>
            </span>
            <span class="entry-card__icons">
              <WeatherGlyph v-if="entry.weather" :weather="entry.weather" :size="13" />
              <Icon v-if="entry.favorite" name="star" :size="12" />
              <Icon v-if="entry.pinned" name="pin" :size="12" />
              <span class="entry-card__words">{{ words(entry) }} 字</span>
            </span>
          </span>
        </button>
      </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.entry-list { display: flex; flex-direction: column; height: 100%; min-height: 0; }
.entry-list__head { padding: var(--space-4) var(--space-4) var(--space-2); border-bottom: 1px solid var(--border); }
.entry-list__search { display: flex; align-items: center; gap: 7px; min-height: 38px; padding: 5px 8px 5px 10px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--surface); color: var(--text-3); }
.entry-list__search:focus-within { border-color: var(--accent); }
.entry-list__search-input { flex: 1; min-width: 0; border: 0; outline: 0; background: transparent; font-size: 14px; }
.entry-list__filter-btn { display: grid; place-items: center; width: 28px; height: 28px; border-radius: var(--radius-s); }
.entry-list__filter-btn--on { background: var(--accent); color: var(--accent-contrast); }
.entry-list__filters { display: flex; flex-direction: column; gap: 7px; margin-top: 10px; padding: 10px; border-radius: var(--radius-s); background: var(--surface-2); }
.entry-list__filter-label { color: var(--text-3); font-size: 11px; font-weight: 700; }
.entry-list__chips { display: flex; flex-wrap: wrap; gap: 4px; }
.entry-list__meta { display: flex; gap: 8px; padding: var(--space-2) var(--space-4); color: var(--text-3); font-size: 11px; }
.entry-list__meta-filter { padding: 1px 7px; border-radius: var(--radius-full); background: var(--accent-soft); color: var(--accent); }
.entry-list__scroll { flex: 1; min-height: 0; padding: 0 var(--space-3) var(--space-4); overflow-y: auto; }
.entry-list__empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 60px 0; color: var(--text-3); font-size: 13px; }
.entry-list__group { margin-bottom: var(--space-4); }
.entry-list__group-head { position: sticky; top: 0; z-index: 2; display: flex; align-items: baseline; gap: 8px; padding: var(--space-2) var(--space-1); background: var(--bg); }
.entry-list__group-date { font-size: 13px; font-weight: 700; }
.entry-list__group-sub { color: var(--text-3); font-size: 11px; }
.entry-card { display: flex; flex-direction: column; width: 100%; padding: 11px 12px; margin-bottom: 7px; border: 1px solid transparent; border-radius: var(--radius-m); background: var(--surface); text-align: left; }
.entry-card:hover { border-color: var(--border); box-shadow: var(--shadow-1); }
.entry-card--on { border-color: var(--accent); box-shadow: var(--shadow-1); }
.entry-card__top { display: flex; align-items: center; gap: 7px; width: 100%; margin-bottom: 4px; }
.entry-card__mood { flex: none; width: 8px; height: 8px; border-radius: 50%; }
.entry-card__title { flex: 1; overflow: hidden; font-family: var(--font-serif); font-size: 14px; text-overflow: ellipsis; white-space: nowrap; }
.entry-card__excerpt { display: -webkit-box; min-height: 2.4em; margin-bottom: 7px; overflow: hidden; color: var(--text-2); font-size: 12px; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
.entry-card__foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; width: 100%; }
.entry-card__tags { display: flex; gap: 6px; overflow: hidden; }
.entry-card__tag { color: var(--accent); font-size: 11px; white-space: nowrap; }
.entry-card__icons { display: flex; align-items: center; gap: 5px; color: var(--text-3); white-space: nowrap; }
.entry-card__words { font-size: 10px; }
@media (max-width: 899px) {
  .entry-list__head { padding-top: var(--space-3); }
  .entry-list__search { min-height: 44px; }
  .entry-list__filter-btn { width: 36px; height: 36px; }
  .entry-card { min-height: 104px; padding: var(--space-4); }
  .entry-card__title { font-size: 16px; }
  .entry-card__excerpt { font-size: 14px; }
}
</style>
