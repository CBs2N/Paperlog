<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAttachmentUrls } from '@/composables/useAttachmentUrls';
import { docToHtml, docToMarkdown } from '@/core/doc';
import type { Doc } from '@/core/types';

const props = defineProps<{
  doc: Doc;
  view: 'write' | 'split' | 'preview';
  fontSize?: string;
}>();

const emit = defineEmits<{
  (e: 'change', markdown: string): void;
}>();

const source = computed({
  get: () => docToMarkdown(props.doc),
  set: (value: string) => emit('change', value),
});

const rawPreviewHtml = computed(() => docToHtml(props.doc));
const previewHtml = ref('');
useAttachmentUrls(previewHtml, () => rawPreviewHtml.value);

function onInput(event: Event): void {
  const target = event.target as HTMLTextAreaElement;
  emit('change', target.value);
}
</script>

<template>
  <div class="md-editor" :class="`md-editor--${view}`">
    <textarea
      v-show="view !== 'preview'"
      class="md-editor__source"
      data-testid="markdown-source"
      :style="{ fontSize }"
      :value="source"
      placeholder="今天发生了什么？支持 Markdown 语法…"
      @input="onInput"
    ></textarea>
    <div
      v-show="view !== 'write'"
      class="md-editor__preview markdown-body"
      data-testid="markdown-preview"
      :style="{ fontSize }"
    >
      <div v-if="!source.trim()" class="md-editor__preview-empty">预览区域</div>
      <div v-else v-html="previewHtml"></div>
    </div>
  </div>
</template>

<style scoped>
.md-editor {
  display: grid;
  gap: var(--space-4);
  min-height: 320px;
}

.md-editor--split {
  grid-template-columns: 1fr 1fr;
}

.md-editor--write,
.md-editor--preview {
  grid-template-columns: 1fr;
}

.md-editor__source {
  width: 100%;
  min-height: 320px;
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-serif);
  line-height: 1.9;
  resize: vertical;
  outline: none;
  transition: border-color var(--transition-fast);
}

.md-editor__source:focus {
  border-color: var(--accent);
}

.md-editor__preview {
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
  font-family: var(--font-serif);
  line-height: 1.9;
  overflow-x: auto;
  color: var(--text);
}

.md-editor__preview-empty {
  color: var(--text-3);
  font-family: var(--font-sans);
  font-size: 13px;
}

@media (max-width: 900px) {
  .md-editor--split {
    grid-template-columns: 1fr;
  }
}
</style>