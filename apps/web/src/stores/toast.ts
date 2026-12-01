import { defineStore } from 'pinia';
import { ref } from 'vue';

export interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'danger';
}

let seq = 0;

export const useToastStore = defineStore('toast', () => {
  const toasts = ref<Toast[]>([]);

  function push(message: string, tone: Toast['tone'] = 'info'): void {
    const id = ++seq;
    toasts.value = [...toasts.value, { id, message, tone }];
    setTimeout(() => dismiss(id), 3200);
  }

  function dismiss(id: number): void {
    toasts.value = toasts.value.filter((t) => t.id !== id);
  }

  return { toasts, push, dismiss };
});
