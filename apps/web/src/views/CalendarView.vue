<script setup lang="ts">
import MonthCalendar from '@/components/MonthCalendar.vue';
</script>

<template>
  <div class="calendar-view" data-testid="calendar-page">
    <MonthCalendar />
  </div>
</template>

<style scoped>
.calendar-view {
  min-height: 100%;
}
</style>
