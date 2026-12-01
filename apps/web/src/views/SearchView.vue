<script setup lang="ts">
import { nextTick, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import Icon from '@/components/Icon.vue';
import { docToText } from '@/core/document';
import type { DiaryEntry } from '@/core/types';
import { useEntriesStore } from '@/stores/entries';

const entries = useEntriesStore();
const router = useRouter();
const searchInput = ref<HTMLInputElement | null>(null);

function excerpt(entry: DiaryEntry): string {
  return docToText(entry.doc).replace(/\s+/g, ' ').trim().slice(0, 180) || '（空白日记）';
}

async function openEntry(entry: DiaryEntry): Promise<void> {
  entries.setActive(entry.id);
  await router.push(`/entry/${entry.id}`);
}

onMounted(() => nextTick(() => searchInput.value?.focus()));
</script>

<template>
  <section class="search-page">
    <header class="search-page__head">
      <div>
        <p class="search-page__eyebrow">本地解密搜索</p>
        <h1>搜索日记</h1>
      </div>
      <span>{{ entries.visibleSorted.length }} 篇结果</span>
    </header>

    <label class="search-page__box">
      <Icon name="search" :size="20" />
      <input
        ref="searchInput"
        class="search-page__input"
        data-testid="search-input"
        type="search"
        placeholder="搜索标题、正文、标签或地点"
        :value="entries.filters.query"
        @input="entries.setFilters({ query: ($event.target as HTMLInputElement).value })"
      />
      <button v-if="entries.filters.query" type="button" class="btn btn--icon btn--ghost" title="清空" @click="entries.setFilters({ query: '' }); searchInput?.focus()">
        <Icon name="close" :size="16" />
      </button>
    </label>

    <div v-if="!entries.hydrated" class="search-page__state">正在读取日记…</div>
    <div v-else-if="entries.visibleSorted.length === 0" class="search-page__state" data-testid="empty-entries">
      <Icon name="search" :size="32" />
      <p>{{ entries.filters.query ? '没有找到匹配的日记' : '还没有可搜索的日记' }}</p>
    </div>

    <div v-else class="search-page__results">
      <button
        v-for="entry in entries.visibleSorted"
        :key="entry.id"
        type="button"
        class="search-result"
        data-testid="entry-item"
        :data-entry-id="entry.id"
        @click="openEntry(entry)"
      >
        <span class="search-result__date">{{ entry.date }}</span>
        <span class="search-result__body">
          <strong>{{ entry.title || '无题' }}</strong>
          <span>{{ excerpt(entry) }}</span>
          <small v-if="entry.tags.length">{{ entry.tags.map((tag) => `#${tag}`).join(' ') }}</small>
        </span>
        <Icon name="chevronRight" :size="17" />
      </button>
    </div>
  </section>
</template>

<style scoped>
.search-page {
  width: min(860px, 100%);
  height: 100%;
  margin: 0 auto;
  padding: var(--space-6);
  overflow-y: auto;
}

.search-page__head {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: var(--space-4);
  margin-bottom: var(--space-5);
}

.search-page__head h1 {
  font-family: var(--font-serif);
  font-size: 28px;
}

.search-page__head > span,
.search-page__eyebrow {
  color: var(--text-3);
  font-size: 12px;
}

.search-page__eyebrow {
  margin: 0 0 4px;
  letter-spacing: 0.08em;
}

.search-page__box {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 52px;
  padding: 0 var(--space-4);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-m);
  background: var(--surface);
  color: var(--text-3);
  box-shadow: var(--shadow-1);
}

.search-page__box:focus-within {
  border-color: var(--accent);
}

.search-page__input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  font-size: 16px;
}

.search-page__results {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin-top: var(--space-5);
}

.search-result {
  display: grid;
  grid-template-columns: 92px minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-4);
  width: 100%;
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
  text-align: left;
}

.search-result:hover {
  border-color: var(--accent);
}

.search-result__date {
  color: var(--text-3);
  font-size: 12px;
}

.search-result__body {
  display: flex;
  flex-direction: column;
  min-width: 0;
  gap: 3px;
}

.search-result__body strong {
  font-family: var(--font-serif);
  font-size: 16px;
}

.search-result__body > span {
  overflow: hidden;
  color: var(--text-2);
  font-size: 13px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.search-result__body small {
  color: var(--accent);
}

.search-page__state {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-3);
  padding: 80px 0;
  color: var(--text-3);
}

@media (max-width: 600px) {
  .search-page {
    padding: var(--space-4);
  }

  .search-result {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: var(--space-2);
    min-height: 88px;
  }

  .search-result__date {
    grid-column: 1 / -1;
  }
}
</style>