<script setup lang="ts">
import Icon from './Icon.vue';
import { useToastStore } from '@/stores/toast';

const toast = useToastStore();
</script>

<template>
  <teleport to="body">
    <div class="toast-host">
      <transition-group name="fade">
        <div v-for="t in toast.toasts" :key="t.id" class="toast" :class="`toast--${t.tone}`">
          <Icon :name="t.tone === 'danger' ? 'trash' : t.tone === 'success' ? 'check' : 'spark'" :size="14" />
          <span>{{ t.message }}</span>
        </div>
      </transition-group>
    </div>
  </teleport>
</template>

<style scoped>
.toast-host {
  position: fixed;
  bottom: var(--space-5);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  z-index: 200;
  pointer-events: none;
}

.toast {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 16px;
  border-radius: var(--radius-full);
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-2);
  font-size: 13px;
  color: var(--text);
}

.toast--success {
  border-color: var(--success);
  color: var(--success);
}

.toast--danger {
  border-color: var(--danger);
  color: var(--danger);
}
</style>
