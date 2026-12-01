<script setup lang="ts">
import { MOODS } from '@/domain/mood';
import type { MoodId } from '@/domain/types';

defineProps<{
  modelValue: MoodId | null;
  compact?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: MoodId | null): void;
}>();
</script>

<template>
  <div class="mood-picker" :class="{ 'mood-picker--compact': compact }">
    <button
      v-for="m in MOODS"
      :key="m.id"
      type="button"
      class="mood-picker__item"
      :class="{ 'mood-picker__item--on': modelValue === m.id }"
      :style="{ '--mood-color': `var(--mood-${m.id})` }"
      :title="m.label"
      @click="emit('update:modelValue', modelValue === m.id ? null : m.id)"
    >
      <span class="mood-picker__glyph">{{ m.glyph }}</span>
      <span v-if="!compact" class="mood-picker__label">{{ m.label }}</span>
    </button>
  </div>
</template>

<style scoped>
.mood-picker {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.mood-picker__item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-radius: var(--radius-full);
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-2);
  font-size: 13px;
  font-weight: 550;
  transition: all var(--transition-fast);
}

.mood-picker__item:hover {
  border-color: var(--mood-color);
  color: var(--text);
}

.mood-picker__item--on {
  border-color: var(--mood-color);
  background: color-mix(in srgb, var(--mood-color) 16%, var(--surface));
  color: var(--text);
  box-shadow: inset 0 0 0 1px var(--mood-color);
}

.mood-picker__glyph {
  font-size: 15px;
  line-height: 1;
}

.mood-picker--compact .mood-picker__item {
  padding: 6px;
  border-radius: var(--radius-s);
}
</style>
