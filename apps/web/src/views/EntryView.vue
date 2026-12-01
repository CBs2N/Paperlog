<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import EntryEditor from '@/components/EntryEditor.vue';
import Icon from '@/components/Icon.vue';
import { useAttachmentUrls } from '@/composables/useAttachmentUrls';
import { docToHtml } from '@/core/document';
import { useEntriesStore } from '@/stores/entries';
import { useUiStore } from '@/stores/ui';

const route = useRoute();
const router = useRouter();
const entries = useEntriesStore();
const ui = useUiStore();
const editorRef = ref<InstanceType<typeof EntryEditor> | null>(null);
const editing = ref(route.query.edit === '1');
const entry = computed(() => entries.activeEntry);
const rawRenderedDoc = computed(() => (entry.value ? docToHtml(entry.value.doc) : ''));
const renderedDoc = ref('');
useAttachmentUrls(renderedDoc, () => rawRenderedDoc.value);

async function flush(): Promise<void> {
  await editorRef.value?.flush();
}

async function back(): Promise<void> {
  await flush();
  ui.setMobileEditorOpen(false);
  await router.push('/');
}

async function startEditing(): Promise<void> {
  editing.value = true;
  ui.setMobileEditorOpen(true);
  await nextTick();
  editorRef.value?.focusEditor();
}

watch(
  () => route.params.id,
  (id) => {
    entries.setActive(typeof id === 'string' ? id : null);
    editing.value = route.query.edit === '1';
  },
  { immediate: true },
);

onMounted(() => window.addEventListener('paperlog:save', flush));
onUnmounted(() => {
  window.removeEventListener('paperlog:save', flush);
  ui.setMobileEditorOpen(false);
});
</script>

<template>
  <section class="entry-view">
    <header class="entry-view__bar">
      <button type="button" class="btn btn--ghost" @click="back">
        <Icon name="chevronLeft" :size="17" />
        返回列表
      </button>
      <button v-if="entry && !editing" type="button" class="btn btn--primary" @click="startEditing">
        <Icon name="edit" :size="15" />
        编辑
      </button>
      <button v-else-if="entry" type="button" class="btn" @click="flush">
        <Icon name="check" :size="15" />
        保存
      </button>
    </header>

    <div v-if="!entries.hydrated" class="entry-view__state">正在读取日记…</div>
    <div v-else-if="!entry" class="entry-view__state" data-testid="error-state">
      <Icon name="book" :size="30" />
      <p>这篇日记不存在或已被删除。</p>
      <button type="button" class="btn" @click="router.replace('/')">返回日记列表</button>
    </div>

    <EntryEditor v-else-if="editing" ref="editorRef" />

    <article v-else class="reading-view" data-testid="reading-view">
      <header class="reading-view__head">
        <time :datetime="entry.createdAt">{{ entry.date }}</time>
        <h1>{{ entry.title || '无题' }}</h1>
        <div class="reading-view__meta">
          <span v-if="entry.location">{{ entry.location }}</span>
          <span v-for="tag in entry.tags" :key="tag">#{{ tag }}</span>
        </div>
      </header>
      <div class="reading-view__content" v-html="renderedDoc" />
      <footer class="reading-view__foot">最后更新于 {{ new Date(entry.updatedAt).toLocaleString() }}</footer>
    </article>
  </section>
</template>

<style scoped>
.entry-view {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  min-height: 0;
  background: var(--bg);
}

.entry-view__bar {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  min-height: 56px;
  padding: var(--space-2) var(--space-4);
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}

.entry-view__state {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: var(--space-3);
  color: var(--text-3);
}

.reading-view {
  flex: 1;
  width: min(760px, 100%);
  margin: 0 auto;
  padding: var(--space-7) var(--space-6);
  overflow-y: auto;
  font-family: var(--font-serif);
  font-size: 16px;
  line-height: 1.9;
}

.reading-view__head {
  margin-bottom: var(--space-6);
  padding-bottom: var(--space-5);
  border-bottom: 1px solid var(--border);
}

.reading-view__head time {
  color: var(--text-3);
  font-family: var(--font-sans);
  font-size: 12px;
}

.reading-view__head h1 {
  margin: var(--space-2) 0 var(--space-3);
  font-size: clamp(28px, 5vw, 42px);
  overflow-wrap: anywhere;
}

.reading-view__meta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  color: var(--accent);
  font-family: var(--font-sans);
  font-size: 12px;
}

.reading-view__content {
  overflow-wrap: anywhere;
}

.reading-view__content :deep(img) {
  max-width: 100%;
  height: auto;
}

.reading-view__content :deep(pre) {
  max-width: 100%;
  padding: var(--space-4);
  overflow-x: auto;
  border-radius: var(--radius-s);
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: 14px;
}

.reading-view__content :deep(blockquote) {
  margin-left: 0;
  padding-left: var(--space-4);
  border-left: 3px solid var(--accent);
  color: var(--text-2);
}

.reading-view__foot {
  margin-top: var(--space-7);
  padding-top: var(--space-4);
  border-top: 1px solid var(--border);
  color: var(--text-3);
  font-family: var(--font-sans);
  font-size: 11px;
}

@media (max-width: 899px) {
  .entry-view {
    padding-bottom: calc(var(--nav-h) + env(safe-area-inset-bottom, 0px));
  }

  .entry-view__bar .btn {
    min-height: 44px;
  }

  .reading-view {
    padding: var(--space-5) var(--space-4);
    font-size: 16px;
  }
}
</style>