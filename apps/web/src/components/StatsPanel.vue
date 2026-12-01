<script setup lang="ts">
import { computed } from 'vue';
import Icon from '@/components/Icon.vue';
import { MOODS } from '@/domain/mood';
import type { MoodId } from '@/core/types';
import { useEntriesStore } from '@/stores/entries';

const entries = useEntriesStore();
const stats = computed(() => entries.stats);

const MOOD_HEAT: Record<MoodId, string> = {
  radiant: 'var(--mood-radiant)',
  calm: 'var(--mood-calm)',
  okay: 'var(--mood-okay)',
  low: 'var(--mood-low)',
  heavy: 'var(--mood-heavy)',
};

const cards = computed(() => [
  { label: '日记总数', value: stats.value.totalEntries, unit: '篇', icon: 'book' as const },
  { label: '累计字数', value: stats.value.totalWords, unit: '字', icon: 'pen' as const },
  { label: '当前连续', value: stats.value.currentStreak, unit: '天', icon: 'flame' as const },
  { label: '最长连续', value: stats.value.longestStreak, unit: '天', icon: 'spark' as const },
]);

const maxWeekWords = computed(() =>
  Math.max(1, ...stats.value.wordsByWeek.map((week) => week.words)),
);
const maxMonthWords = computed(() =>
  Math.max(1, ...stats.value.wordsByMonth.map((month) => month.words)),
);
</script>

<template>
  <div class="stats-panel">
    <div class="stats-panel__cards">
      <article v-for="card in cards" :key="card.label" class="stats-panel__card">
        <span class="stats-panel__card-icon"><Icon :name="card.icon" :size="16" /></span>
        <strong>{{ card.value }}<em>{{ card.unit }}</em></strong>
        <span class="stats-panel__card-label">{{ card.label }}</span>
      </article>
    </div>

    <section class="stats-panel__panel">
      <h3>近 20 周活跃度</h3>
      <div class="stats-panel__heat" data-testid="heatmap">
        <span
          v-for="day in stats.heatmap"
          :key="day.date"
          class="stats-panel__heat-cell"
          :class="{ 'stats-panel__heat-cell--empty': day.count === 0 }"
          :style="day.mood ? { background: MOOD_HEAT[day.mood] } : {}"
          :title="`${day.date} · ${day.count} 篇`"
          :aria-label="`${day.date}，${day.count} 篇日记`"
        />
      </div>
      <div class="stats-panel__legend">
        <span v-for="mood in MOODS" :key="mood.id" class="stats-panel__legend-item">
          <i :style="{ background: MOOD_HEAT[mood.id] }" />{{ mood.label }}
        </span>
      </div>
    </section>

    <section class="stats-panel__panel" data-testid="weekly-trend">
      <h3>周字数趋势</h3>
      <div v-if="stats.wordsByWeek.length" class="stats-panel__bars">
        <div v-for="week in stats.wordsByWeek" :key="week.week" class="stats-panel__bar-col">
          <div class="stats-panel__bar-track">
            <div
              class="stats-panel__bar"
              :style="{ height: `${(week.words / maxWeekWords) * 100}%` }"
              :title="`${week.week} 起 · ${week.words} 字 · ${week.entries} 篇`"
            />
          </div>
          <span class="stats-panel__bar-label">{{ week.week.slice(5).replace('-', '/') }}</span>
          <span class="stats-panel__bar-value">{{ week.words }}</span>
        </div>
      </div>
      <p v-else class="stats-panel__empty">还没有周统计数据</p>
    </section>

    <section class="stats-panel__panel">
      <h3>近 6 个月字数</h3>
      <div v-if="stats.wordsByMonth.length" class="stats-panel__bars">
        <div v-for="month in stats.wordsByMonth" :key="month.month" class="stats-panel__bar-col">
          <div class="stats-panel__bar-track">
            <div
              class="stats-panel__bar"
              :style="{ height: `${(month.words / maxMonthWords) * 100}%` }"
              :title="`${month.month} · ${month.words} 字 · ${month.entries} 篇`"
            />
          </div>
          <span class="stats-panel__bar-label">{{ month.month.slice(5) }} 月</span>
          <span class="stats-panel__bar-value">{{ month.words }}</span>
        </div>
      </div>
      <p v-else class="stats-panel__empty">还没有月统计数据</p>
    </section>
  </div>
</template>

<style scoped>
.stats-panel__cards {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.stats-panel__card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
}

.stats-panel__card-icon {
  margin-bottom: 4px;
  color: var(--accent);
}

.stats-panel__card strong {
  font-family: var(--font-serif);
  font-size: 24px;
}

.stats-panel__card em {
  margin-left: 4px;
  color: var(--text-3);
  font-size: 11px;
  font-style: normal;
}

.stats-panel__card-label {
  color: var(--text-2);
  font-size: 12px;
}

.stats-panel__panel {
  margin-bottom: var(--space-4);
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
}

.stats-panel__panel h3 {
  margin-bottom: var(--space-3);
  font-family: var(--font-serif);
  font-size: 14px;
}

.stats-panel__heat {
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: repeat(7, 11px);
  gap: 3px;
  overflow-x: auto;
  padding-bottom: 4px;
}

.stats-panel__heat-cell {
  width: 11px;
  height: 11px;
  border-radius: 3px;
  background: var(--surface-3);
}

.stats-panel__heat-cell--empty {
  border: 1px solid var(--border);
  background: var(--surface-2);
}

.stats-panel__legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-3);
  color: var(--text-3);
  font-size: 11px;
}

.stats-panel__legend-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.stats-panel__legend i {
  width: 9px;
  height: 9px;
  border-radius: 3px;
}

.stats-panel__bars {
  display: flex;
  align-items: stretch;
  gap: var(--space-3);
  height: 150px;
  overflow-x: auto;
}

.stats-panel__bar-col {
  display: flex;
  flex: 1 0 32px;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  min-width: 0;
  height: 100%;
}

.stats-panel__bar-track {
  display: flex;
  flex: 1;
  align-items: flex-end;
  width: 100%;
  max-width: 42px;
  border-radius: var(--radius-s);
  background: var(--surface-2);
  overflow: hidden;
}

.stats-panel__bar {
  width: 100%;
  min-height: 0;
  border-radius: var(--radius-s);
  background: var(--accent);
  transition: height var(--transition);
}

.stats-panel__bar-label,
.stats-panel__bar-value {
  color: var(--text-3);
  font-size: 11px;
  white-space: nowrap;
}

.stats-panel__bar-value {
  font-size: 10px;
}

.stats-panel__empty {
  margin: 0;
  color: var(--text-3);
  font-size: 13px;
}

@media (max-width: 900px) {
  .stats-panel__cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .stats-panel__bars {
    height: 120px;
  }
}
</style>