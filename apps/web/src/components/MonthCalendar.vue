<script setup lang="ts">
import { computed, ref } from 'vue';
import Icon from './Icon.vue';
import WeatherGlyph from './WeatherGlyph.vue';
import { formatShortDate, monthGrid, monthTitle, todayISO, weekdayLabels } from '@/core/date';
import { docToText } from '@/core/document';
import type { DiaryEntry, MoodId, WeatherId } from '@/core/types';
import { moodMeta } from '@/domain/mood';
import { useEntriesStore } from '@/stores/entries';
import { useUiStore } from '@/stores/ui';

const entries = useEntriesStore();
const ui = useUiStore();

const today = todayISO();
const view = ref({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 });
const selectedDate = ref(today);

const cells = computed(() => monthGrid(view.value.year, view.value.month, ui.settings.weekStart));
const weekdays = computed(() => weekdayLabels(ui.settings.weekStart));
const diaryEntries = computed(() => entries.entries.filter((entry) => !entry.deleted));

const dayInfo = computed(() => {
  const map = new Map<string, { count: number; mood: MoodId | null; weather: WeatherId | null }>();
  for (const entry of diaryEntries.value) {
    const info = map.get(entry.date) ?? { count: 0, mood: null, weather: null };
    info.count += 1;
    if (!info.mood && entry.mood) info.mood = entry.mood;
    if (!info.weather && entry.weather) info.weather = entry.weather;
    map.set(entry.date, info);
  }
  return map;
});

const monthEntries = computed(() => {
  const prefix = `${view.value.year}-${String(view.value.month + 1).padStart(2, '0')}`;
  return diaryEntries.value.filter((entry) => entry.date.startsWith(prefix));
});

const monthWords = computed(() =>
  monthEntries.value.reduce(
    (total, entry) => total + docToText(entry.doc).length + entry.title.length,
    0,
  ),
);

const selectedEntries = computed(() =>
  diaryEntries.value
    .filter((entry) => entry.date === selectedDate.value)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
);

function excerpt(entry: DiaryEntry): string {
  return docToText(entry.doc).slice(0, 60);
}

function shiftMonth(delta: number): void {
  const date = new Date(view.value.year, view.value.month + delta, 1);
  view.value = { year: date.getFullYear(), month: date.getMonth() };
}

function goToday(): void {
  view.value = { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) - 1 };
  selectedDate.value = today;
}

async function pickDay(iso: string): Promise<void> {
  selectedDate.value = iso;
  const existing = diaryEntries.value.find((entry) => entry.date === iso);
  if (existing) {
    entries.setActive(existing.id);
  } else {
    await entries.createEntry({ date: iso });
  }
}
</script>

<template>
  <div class="calendar">
    <header class="calendar__head">
      <h2 class="calendar__title">{{ monthTitle(`${view.year}-${String(view.month + 1).padStart(2, '0')}`) }}</h2>
      <div class="calendar__nav">
        <button type="button" class="btn btn--icon btn--ghost" title="上个月" aria-label="上个月" @click="shiftMonth(-1)">
          <Icon name="chevronLeft" :size="16" />
        </button>
        <button type="button" class="btn btn--ghost" @click="goToday">今天</button>
        <button type="button" class="btn btn--icon btn--ghost" title="下个月" aria-label="下个月" @click="shiftMonth(1)">
          <Icon name="chevronRight" :size="16" />
        </button>
      </div>
    </header>

    <div class="calendar__summary">
      <span>{{ monthEntries.length }} 篇日记</span>
      <span>约 {{ monthWords }} 字</span>
    </div>

    <div class="calendar__grid calendar__weekdays">
      <span v-for="weekday in weekdays" :key="weekday" class="calendar__weekday">{{ weekday }}</span>
    </div>

    <div class="calendar__grid">
      <button
        v-for="cell in cells"
        :key="cell.iso"
        type="button"
        class="calendar__cell"
        :class="{
          'calendar__cell--out': !cell.inMonth,
          'calendar__cell--today': cell.iso === today,
          'calendar__cell--on': cell.iso === selectedDate,
        }"
        :style="dayInfo.get(cell.iso)?.mood ? { '--mood-color': `var(--mood-${dayInfo.get(cell.iso)!.mood})` } : {}"
        :aria-label="`${cell.iso}，${dayInfo.get(cell.iso)?.count ?? 0} 篇日记`"
        @click="pickDay(cell.iso)"
      >
        <span class="calendar__day">{{ cell.day }}</span>
        <span v-if="dayInfo.get(cell.iso)" class="calendar__marks">
          <span class="calendar__dot" />
          <WeatherGlyph
            v-if="dayInfo.get(cell.iso)!.weather"
            :weather="dayInfo.get(cell.iso)!.weather!"
            :size="11"
          />
        </span>
        <span v-if="(dayInfo.get(cell.iso)?.count ?? 0) > 1" class="calendar__count">
          {{ dayInfo.get(cell.iso)!.count }}
        </span>
      </button>
    </div>

    <section class="calendar__day-panel" data-testid="calendar-day-panel">
      <header class="calendar__day-head">
        <h3>{{ formatShortDate(selectedDate) }}的记录</h3>
        <span v-if="selectedEntries.length === 0" class="calendar__day-empty">这天还空着，点上面的日期可以补一篇</span>
      </header>
      <article
        v-for="entry in selectedEntries"
        :key="entry.id"
        class="calendar__day-card"
        @click="entries.setActive(entry.id)"
      >
        <span
          v-if="entry.mood"
          class="calendar__day-mood"
          :style="{ background: `var(--mood-${entry.mood})` }"
          :title="moodMeta(entry.mood)?.label"
        />
        <div class="calendar__day-body">
          <strong>{{ entry.title || '无题' }}</strong>
          <p>{{ excerpt(entry) }}</p>
        </div>
        <WeatherGlyph v-if="entry.weather" :weather="entry.weather" :size="14" />
      </article>
    </section>
  </div>
</template>

<style scoped>
.calendar {
  max-width: 760px;
  margin: 0 auto;
  padding: var(--space-5) var(--space-4) var(--space-7);
}

.calendar__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.calendar__title {
  font-family: var(--font-serif);
  font-size: 21px;
}

.calendar__nav {
  display: flex;
  align-items: center;
  gap: 2px;
}

.calendar__summary {
  display: flex;
  gap: var(--space-4);
  margin: var(--space-2) 0 var(--space-4);
  color: var(--text-3);
  font-size: 12px;
}

.calendar__grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 5px;
}

.calendar__weekdays {
  margin-bottom: 6px;
}

.calendar__weekday {
  color: var(--text-3);
  font-size: 11px;
  font-weight: 700;
  text-align: center;
}

.calendar__cell {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  min-width: 0;
  min-height: 44px;
  aspect-ratio: 1;
  padding: 6px 2px;
  border: 1px solid transparent;
  border-radius: var(--radius-s);
  background: var(--surface);
  color: var(--text-2);
  transition: all var(--transition-fast);
}

.calendar__cell:hover {
  border-color: var(--border-strong);
}

.calendar__cell--out {
  opacity: 0.35;
}

.calendar__cell--today {
  border-color: var(--accent);
  font-weight: 700;
}

.calendar__cell--on {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.calendar__day {
  font-size: 13px;
}

.calendar__marks {
  display: flex;
  align-items: center;
  gap: 2px;
  color: var(--text-3);
}

.calendar__dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-full);
  background: var(--mood-color, var(--text-3));
}

.calendar__count {
  position: absolute;
  top: 3px;
  right: 4px;
  color: var(--text-3);
  font-size: 9px;
}

.calendar__day-panel {
  margin-top: var(--space-5);
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
}

.calendar__day-head {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
  margin-bottom: var(--space-3);
}

.calendar__day-head h3 {
  font-family: var(--font-serif);
  font-size: 15px;
}

.calendar__day-empty {
  color: var(--text-3);
  font-size: 12px;
}

.calendar__day-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  border-radius: var(--radius-s);
  cursor: pointer;
  transition: background var(--transition-fast);
}

.calendar__day-card:hover {
  background: var(--surface-2);
}

.calendar__day-mood {
  flex: none;
  width: 9px;
  height: 9px;
  border-radius: var(--radius-full);
}

.calendar__day-body {
  flex: 1;
  min-width: 0;
}

.calendar__day-body strong {
  display: block;
  font-size: 14px;
}

.calendar__day-body p {
  margin: 2px 0 0;
  color: var(--text-2);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
