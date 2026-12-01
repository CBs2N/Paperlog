<script setup lang="ts">
import { ref } from 'vue';
import { getPlatform } from '@/stores/platform';
import { useToastStore } from '@/stores/toast';
import Icon from './Icon.vue';

const emit = defineEmits<{
  (e: 'inserted', payload: { attachmentId: string; pending: boolean }): void;
}>();

const toast = useToastStore();
const busy = ref(false);
const fileInput = ref<HTMLInputElement | null>(null);

function pick(): void {
  fileInput.value?.click();
}

async function onFileChange(event: Event): Promise<void> {
  const target = event.target as HTMLInputElement;
  const file = target.files?.[0];
  target.value = '';
  if (!file) return;
  busy.value = true;
  try {
    // 必须复用 store 持有的单例，否则会拿到未解锁（无 session/vaultKey）的新实例
    const platform = await getPlatform();
    const result = await platform.saveAttachment(file, file.type || 'image/png');
    emit('inserted', { attachmentId: result.id, pending: result.pending });
    toast.push(result.pending ? '图片已保存，待同步' : '图片已上传', result.pending ? 'info' : 'success');
  } catch (err) {
    toast.push(`图片保存失败：${(err as Error).message}`, 'danger');
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <button
    type="button"
    class="btn btn--icon btn--ghost"
    title="插入图片"
    :disabled="busy"
    @click="pick"
  >
    <Icon name="upload" :size="16" />
  </button>
  <input
    ref="fileInput"
    type="file"
    accept="image/*"
    data-testid="attachment-input"
    style="display: none"
    @change="onFileChange"
  />
</template>