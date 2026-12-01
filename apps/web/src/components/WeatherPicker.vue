<script setup lang="ts">
import { WEATHERS } from '@/domain/weather';
import type { WeatherId } from '@/domain/types';
import WeatherGlyph from './WeatherGlyph.vue';

defineProps<{
  modelValue: WeatherId | null;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: WeatherId | null): void;
}>();
</script>

<template>
  <div class="weather-picker">
    <button
      v-for="w in WEATHERS"
      :key="w.id"
      type="button"
      class="weather-picker__item"
      :class="{ 'weather-picker__item--on': modelValue === w.id }"
      :title="w.label"
      @click="emit('update:modelValue', modelValue === w.id ? null : w.id)"
    >
      <WeatherGlyph :weather="w.id" :size="17" />
      <span class="weather-picker__label">{{ w.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.weather-picker {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(64px, 1fr));
  gap: 6px;
}

.weather-picker__item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 8px 4px;
  border-radius: var(--radius-s);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-2);
  font-size: 12px;
  transition: all var(--transition-fast);
}

.weather-picker__item:hover {
  border-color: var(--border-strong);
  color: var(--text);
}

.weather-picker__item--on {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}
</style>
