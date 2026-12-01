<script setup lang="ts">
import { computed } from 'vue';
import Distributions from '@/components/Distributions.vue';
import StatsPanel from '@/components/StatsPanel.vue';
import { useEntriesStore } from '@/stores/entries';

const entries = useEntriesStore();
const stats = computed(() => entries.stats);
</script>

<template>
  <div class="stats" data-testid="stats-page">
    <header class="stats__head">
      <h2>书写统计</h2>
      <p>平均每篇 {{ stats.averageWords }} 字，所有统计均在本机完成</p>
    </header>

    <StatsPanel />
    <Distributions :stats="stats" />

    <section class="stats__panel">
      <h3>常用标签</h3>
      <div v-if="stats.tagCounts.length === 0" class="stats__empty">还没有标签</div>
      <div v-else class="stats__tags">
        <span v-for="tag in stats.tagCounts" :key="tag.tag" class="stats__tag">
          #{{ tag.tag }}<em>{{ tag.count }}</em>
        </span>
      </div>
    </section>
  </div>
</template>

<style scoped>
.stats {
  max-width: 860px;
  margin: 0 auto;
  padding: var(--space-5) var(--space-4) var(--space-7);
}

.stats__head {
  margin-bottom: var(--space-4);
}

.stats__head h2 {
  font-family: var(--font-serif);
  font-size: 21px;
}

.stats__head p {
  margin: 2px 0 0;
  color: var(--text-3);
  font-size: 12px;
}

.stats__panel {
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
}

.stats__panel h3 {
  margin-bottom: var(--space-3);
  font-family: var(--font-serif);
  font-size: 14px;
}

.stats__tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.stats__tag {
  padding: 4px 12px;
  border-radius: var(--radius-full);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
}

.stats__tag em {
  margin-left: 3px;
  font-size: 11px;
  font-style: normal;
  opacity: 0.75;
}

.stats__empty {
  color: var(--text-3);
  font-size: 13px;
}
</style>
