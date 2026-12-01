<script setup lang="ts">
import { computed } from 'vue';
import type { WeatherId } from '@/domain/types';

const props = withDefaults(defineProps<{ weather: WeatherId; size?: number }>(), { size: 18 });

const S = computed(() => props.size);
</script>

<template>
  <svg
    :width="S"
    :height="S"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="weather-glyph"
  >
    <!-- 晴 -->
    <template v-if="weather === 'sunny'">
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.2 5.2l1.4 1.4M17.4 17.4l1.4 1.4M5.2 18.8l1.4-1.4M17.4 6.6l1.4-1.4" />
    </template>
    <!-- 多云 -->
    <template v-else-if="weather === 'partly'">
      <circle cx="9" cy="8.5" r="3.2" />
      <path d="M9 2.8v1.6M3.8 8.5h1.6M5.1 4.6l1.1 1.1M12.9 4.6l-1.1 1.1" />
      <path d="M8 20h9.5a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 8.3 15 3 3 0 0 0 8 20z" fill="currentColor" stroke="none" opacity="0.25" />
      <path d="M8 20h9.5a3.5 3.5 0 0 0 .3-7A5 5 0 0 0 8.3 15 3 3 0 0 0 8 20z" />
    </template>
    <!-- 阴 -->
    <template v-else-if="weather === 'cloudy'">
      <path d="M7 19h10.5a3.5 3.5 0 0 0 .3-7A5.2 5.2 0 0 0 7.6 14.3 3 3 0 0 0 7 19z" />
    </template>
    <!-- 霾 -->
    <template v-else-if="weather === 'overcast'">
      <path d="M7 14h10.5a3.5 3.5 0 0 0 .3-7A5.2 5.2 0 0 0 7.6 9.3 3 3 0 0 0 7 14z" />
      <path d="M4 18h16M6 21h12" opacity="0.7" />
    </template>
    <!-- 雨 -->
    <template v-else-if="weather === 'rain'">
      <path d="M7 14h10.5a3.5 3.5 0 0 0 .3-7A5.2 5.2 0 0 0 7.6 9.3 3 3 0 0 0 7 14z" />
      <path d="M8.5 17.5l-.8 2.5M12.5 17.5l-.8 2.5M16.5 17.5l-.8 2.5" />
    </template>
    <!-- 雷雨 -->
    <template v-else-if="weather === 'storm'">
      <path d="M7 13h10.5a3.5 3.5 0 0 0 .3-7A5.2 5.2 0 0 0 7.6 8.3 3 3 0 0 0 7 13z" />
      <path d="M13 15l-3 4h3l-1.5 3.5" />
    </template>
    <!-- 雪 -->
    <template v-else-if="weather === 'snow'">
      <path d="M7 13h10.5a3.5 3.5 0 0 0 .3-7A5.2 5.2 0 0 0 7.6 8.3 3 3 0 0 0 7 13z" />
      <path d="M9 17.5h.01M12.5 19.5h.01M16 17.5h.01" stroke-width="2.4" />
    </template>
    <!-- 雾 -->
    <template v-else-if="weather === 'fog'">
      <path d="M7 12h10.5a3.5 3.5 0 0 0 .3-7A5.2 5.2 0 0 0 7.6 7.3 3 3 0 0 0 7 12z" />
      <path d="M4 15.5h16M6 18.5h14M8.5 21.5h10" opacity="0.75" />
    </template>
    <!-- 风 -->
    <template v-else-if="weather === 'wind'">
      <path d="M3 8h11a3 3 0 1 0-3-3" />
      <path d="M3 12.5h15" />
      <path d="M3 17h9a2.5 2.5 0 1 1-2.5 2.5" />
    </template>
  </svg>
</template>
