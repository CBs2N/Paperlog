<script setup lang="ts">
import { RouterLink } from 'vue-router';
import Icon from '@/components/Icon.vue';
</script>

<template>
  <div class="notfound">
    <h2>404</h2>
    <p>这一页还没有被写进日记里。</p>
    <RouterLink to="/" class="btn btn--primary">
      <Icon name="book" :size="15" />
      回到日记
    </RouterLink>
  </div>
</template>

<style scoped>
.notfound {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  height: 100%;
  color: var(--text-2);
}

.notfound h2 {
  font-family: var(--font-serif);
  font-size: 42px;
  color: var(--text-3);
}
</style>
