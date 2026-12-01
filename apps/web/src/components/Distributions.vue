<script setup lang="ts">
import type { DiaryStats } from '@/core/types';
import { MOODS } from '@/domain/mood';
import { WEATHERS } from '@/domain/weather';
import WeatherGlyph from './WeatherGlyph.vue';

defineProps<{ stats: DiaryStats }>();

const MOOD_BAR_COLORS = {
  radiant: 'var(--mood-radiant)',
  calm: 'var(--mood-calm)',
  okay: 'var(--mood-okay)',
  low: 'var(--mood-low)',
  heavy: 'var(--mood-heavy)',
} as const;
</script>

<template>
  <div class="distributions">
    <section class="distributions__card">
      <h3>心情分布</h3>
      <div v-for="row in stats.moodCounts" :key="row.mood" class="distributions__row">
        <span class="distributions__label">{{ MOODS.find((mood) => mood.id === row.mood)?.label }}</span>
        <div class="distributions__track">
          <div
            class="distributions__bar"
            :style="{
              width: `${stats.totalEntries ? (row.count / stats.totalEntries) * 100 : 0}%`,
              background: MOOD_BAR_COLORS[row.mood],
            }"
          />
        </div>
        <span class="distributions__value">{{ row.count }}</span>
      </div>
      <p v-if="stats.moodCounts.length === 0" class="distributions__empty">还没有心情记录</p>
      <p class="distributions__note">心情均分：{{ stats.moodAverage ?? '—' }} / 5</p>
    </section>

    <section class="distributions__card">
      <h3>天气分布</h3>
      <div v-for="row in stats.weatherCounts" :key="row.weather" class="distributions__row">
        <span class="distributions__label distributions__label--icon">
          <WeatherGlyph :weather="row.weather" :size="14" />
          {{ WEATHERS.find((weather) => weather.id === row.weather)?.label }}
        </span>
        <div class="distributions__track">
          <div
            class="distributions__bar distributions__bar--weather"
            :style="{ width: `${stats.totalEntries ? (row.count / stats.totalEntries) * 100 : 0}%` }"
          />
        </div>
        <span class="distributions__value">{{ row.count }}</span>
      </div>
      <p v-if="stats.weatherCounts.length === 0" class="distributions__empty">还没有天气记录</p>
    </section>
  </div>
</template>

<style scoped>
.distributions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}

.distributions__card {
  min-width: 0;
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
}

.distributions__card h3 {
  margin-bottom: var(--space-3);
  font-family: var(--font-serif);
  font-size: 14px;
}

.distributions__row {
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) 30px;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.distributions__label {
  color: var(--text-2);
  font-size: 12px;
}

.distributions__label--icon {
  display: flex;
  align-items: center;
  gap: 4px;
}

.distributions__track {
  height: 8px;
  border-radius: var(--radius-full);
  background: var(--surface-3);
  overflow: hidden;
}

.distributions__bar {
  height: 100%;
  border-radius: var(--radius-full);
  transition: width var(--transition);
}

.distributions__bar--weather {
  background: var(--accent);
}

.distributions__value {
  color: var(--text-3);
  font-size: 11px;
  text-align: right;
}

.distributions__note,
.distributions__empty {
  margin: var(--space-3) 0 0;
  color: var(--text-3);
  font-size: 12px;
}

.distributions__empty {
  margin-top: 0;
}

@media (max-width: 900px) {
  .distributions {
    grid-template-columns: 1fr;
  }
}
</style>
