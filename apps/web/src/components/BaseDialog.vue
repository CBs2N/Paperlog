<script setup lang="ts">
import { onMounted, onUnmounted, watch } from 'vue';
import Icon from './Icon.vue';

const props = defineProps<{
  modelValue: boolean;
  title?: string;
}>();

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void;
}>();

function close(): void {
  emit('update:modelValue', false);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') close();
}

watch(
  () => props.modelValue,
  (open) => {
    document.body.style.overflow = open ? 'hidden' : '';
  },
);

onMounted(() => document.addEventListener('keydown', onKeydown));
onUnmounted(() => document.removeEventListener('keydown', onKeydown));
</script>

<template>
  <teleport to="body">
    <transition name="fade">
      <div v-if="modelValue" class="dialog-backdrop" @click.self="close">
        <div class="dialog" role="dialog" aria-modal="true">
          <header class="dialog__head">
            <h3>{{ title }}</h3>
            <button type="button" class="btn btn--icon btn--ghost" title="关闭" @click="close">
              <Icon name="close" :size="15" />
            </button>
          </header>
          <div class="dialog__body">
            <slot />
          </div>
          <footer v-if="$slots.foot" class="dialog__foot">
            <slot name="foot" />
          </footer>
        </div>
      </div>
    </transition>
  </teleport>
</template>

<style scoped>
.dialog-backdrop {
  position: fixed;
  inset: 0;
  display: grid;
  place-items: center;
  padding: var(--space-4);
  background: rgb(0 0 0 / 0.56);
  z-index: 100;
}

.dialog {
  width: min(440px, 100%);
  border-radius: var(--radius-l);
  background: var(--surface);
  border: 1px solid var(--border);
  box-shadow: var(--shadow-pop);
  overflow: hidden;
}

.dialog__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--border);
}

.dialog__head h3 {
  font-size: 15px;
}

.dialog__body {
  padding: var(--space-4);
  font-size: 13px;
  color: var(--text-2);
  line-height: 1.7;
}

.dialog__foot {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border-top: 1px solid var(--border);
}
</style>
