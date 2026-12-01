<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import Icon from './Icon.vue';
import MoodPicker from './MoodPicker.vue';
import WeatherPicker from './WeatherPicker.vue';
import TagField from './TagField.vue';
import BaseDialog from './BaseDialog.vue';
import MarkdownEditor from './MarkdownEditor.vue';
import RichTextEditor from './RichTextEditor.vue';
import AttachmentButton from './AttachmentButton.vue';
import { useEntriesStore } from '@/stores/entries';
import { useToastStore } from '@/stores/toast';
import { useUiStore } from '@/stores/ui';
import { createEmptyDoc, docToMarkdown, markdownToDoc } from '@/core/doc';
import { todayISO } from '@/core/date';
import type { Doc, EditMode, MoodId, WeatherId } from '@/core/types';

const entries = useEntriesStore();
const toast = useToastStore();
const ui = useUiStore();

const title = ref('');
const doc = ref<Doc>(createEmptyDoc());
const date = ref(todayISO());
const mood = ref<MoodId | null>(null);
const weather = ref<WeatherId | null>(null);
const location = ref('');
const tags = ref<string[]>([]);
const editMode = ref<EditMode>('markdown');

const saveState = ref<'saved' | 'dirty'>('saved');
/**
 * 应用来自 store 的外部更新时置位。
 * 同步回来的内容不应被当成用户编辑再保存一次，
 * 否则「服务端广播 → 本地同步 → 触发自动保存 → 再次推送」会形成自触发循环。
 */
let applyingExternal = false;
const confirmDelete = ref(false);
const pendingMode = ref<EditMode | null>(null);
let saveTimer: number | undefined;

const fontSize = computed(() => `${Math.round(15 * ui.settings.fontScale)}px`);
const editorView = computed(() => ui.settings.editorMode);
const entry = computed(() => entries.activeEntry);

const wordCount = computed(() => {
  const text = docToMarkdown(doc.value) + ' ' + title.value;
  const trimmed = text.replace(/\s+/g, '');
  return trimmed.length;
});

/**
 * 当前草稿所属的条目 id。
 * 用来区分「同一条日记的外部更新」与「切换到另一条日记」：
 * 前者要保护用户未保存的输入，后者必须加载新条目的内容。
 */
let draftId = '';

/** 当激活条目变化时，把草稿同步为条目内容 */
watch(
  entry,
  (next) => {
    if (!next) {
      title.value = '';
      doc.value = createEmptyDoc();
      date.value = todayISO();
      mood.value = null;
      weather.value = null;
      location.value = '';
      tags.value = [];
      editMode.value = 'markdown';
      saveState.value = 'saved';
      draftId = '';
      return;
    }
    const switching = next.id !== draftId;
    draftId = next.id;
    // 同一条日记上本地还有未保存的改动时，不用 store 里的版本覆盖正在编辑的内容。
    // 否则「新建日记 → 填标题 → 新建时的 persist 姗姗来迟地回填旧条目」会把
    // 用户刚输入的标题清空，最终连服务端存的都是空标题版本（跨端同步后显示「无题」）。
    if (!switching && saveState.value === 'dirty') return;
    applyingExternal = true;
    title.value = next.title;
    doc.value = next.doc ?? createEmptyDoc();
    date.value = next.date;
    mood.value = next.mood;
    weather.value = next.weather;
    location.value = next.location;
    tags.value = [...next.tags];
    editMode.value = next.edit_mode ?? 'markdown';
    saveState.value = 'saved';
    void nextTick(() => {
      applyingExternal = false;
    });
  },
  { immediate: true },
);

watch([title, doc, date, mood, weather, location, tags], () => {
  if (!entry.value) return;
  if (applyingExternal) return;
  saveState.value = 'dirty';
  if (saveTimer) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    void flush();
  }, 600);
}, { deep: true });

async function flush(): Promise<void> {
  if (saveTimer) window.clearTimeout(saveTimer);
  const current = entry.value;
  if (!current) return;
  const cleanTags = [...new Set(tags.value.map((t) => t.trim()).filter(Boolean))];
  await entries.updateEntry(current.id, {
    title: title.value.trim(),
    doc: doc.value,
    date: date.value,
    mood: mood.value,
    weather: weather.value,
    location: location.value.trim(),
    tags: cleanTags,
    edit_mode: editMode.value,
  });
  saveState.value = 'saved';
}

async function toggleFlag(key: 'pinned' | 'favorite'): Promise<void> {
  if (!entry.value) return;
  await entries.toggleFlag(entry.value.id, key);
  toast.push(key === 'pinned' ? '已切换置顶' : '已切换收藏', 'success');
}

async function onDelete(): Promise<void> {
  if (!entry.value) return;
  await entries.removeEntry(entry.value.id);
  confirmDelete.value = false;
  toast.push('已删除', 'danger');
}

function requestMode(mode: EditMode): void {
  if (!entry.value || editMode.value === mode) return;
  pendingMode.value = mode;
}

async function confirmModeSwitch(): Promise<void> {
  if (!entry.value || !pendingMode.value) return;
  // 模式转换必须先落草稿，再让 store 在同一 doc 上规范化
  await flush();
  const target = pendingMode.value;
  try {
    await entries.convertEntryMode(entry.value.id, target);
    editMode.value = target;
    toast.push(target === 'markdown' ? '已切换为 Markdown' : '已切换为富文本', 'success');
  } catch (err) {
    toast.push(`切换失败：${(err as Error).message}`, 'danger');
  } finally {
    pendingMode.value = null;
  }
}

function onMarkdownChange(markdown: string): void {
  doc.value = markdownToDoc(markdown);
}

function onRichTextChange(nextDoc: Doc): void {
  doc.value = nextDoc;
}

async function onAttachmentInserted(payload: { attachmentId: string; pending: boolean }): Promise<void> {
  // 在 markdown 末尾追加图片语法；doc 通过 markdownToDoc 转回 Block
  const md = docToMarkdown(doc.value);
  const line = `\n\n![图片](attachment:${payload.attachmentId})\n`;
  doc.value = markdownToDoc(md + line);
  await flush();
}

function focusEditor(): void {
  nextTick(() => {
    const el = document.querySelector<HTMLElement>(
      editMode.value === 'markdown' ? '[data-testid="markdown-source"]' : '[data-testid="richtext-surface"]',
    );
    el?.focus();
  });
}

async function onCreate(): Promise<void> {
  await entries.createEntry();
  ui.mobileEditorOpen = true;
}

defineExpose({ flush, focusEditor, onCreate });
</script>

<template>
  <div v-if="entry" class="editor">
    <header class="editor__bar">
      <input v-model="date" class="editor__date" type="date" title="日记日期" data-testid="editor-date" />
      <div class="editor__modes" role="group" aria-label="编辑模式">
        <button
          type="button"
          class="editor__mode"
          :class="{ 'editor__mode--on': editMode === 'markdown' }"
          data-testid="edit-mode-markdown"
          @click="requestMode('markdown')"
        >Markdown</button>
        <button
          type="button"
          class="editor__mode"
          :class="{ 'editor__mode--on': editMode === 'richtext' }"
          data-testid="edit-mode-richtext"
          @click="requestMode('richtext')"
        >富文本</button>
      </div>
      <div class="editor__bar-spacer" />
      <span class="editor__save" :class="`editor__save--${saveState}`">
        {{ saveState === 'saved' ? '已保存' : '保存中…' }}
      </span>
      <AttachmentButton @inserted="onAttachmentInserted" />
      <button type="button" class="btn btn--icon btn--ghost" title="收藏" @click="toggleFlag('favorite')">
        <Icon name="star" :size="16" :style="{ color: entry.favorite ? 'var(--accent)' : '' }" />
      </button>
      <button type="button" class="btn btn--icon btn--ghost" title="置顶" @click="toggleFlag('pinned')">
        <Icon name="pin" :size="16" :style="{ color: entry.pinned ? 'var(--accent)' : '' }" />
      </button>
      <button type="button" class="btn btn--icon btn--ghost" title="删除" data-testid="delete-entry" @click="confirmDelete = true">
        <Icon name="trash" :size="16" />
      </button>
    </header>

    <div class="editor__scroll">
      <div class="editor__meta">
        <input
          v-model="title"
          class="editor__title"
          data-testid="editor-title"
          type="text"
          placeholder="给这一天起个标题…"
        />
      </div>

      <div class="editor__attrs">
        <div class="editor__attr">
          <span class="editor__attr-label">心情</span>
          <MoodPicker v-model="mood" compact />
        </div>
        <div class="editor__attr">
          <span class="editor__attr-label">天气</span>
          <WeatherPicker v-model="weather" />
        </div>
        <div class="editor__attr editor__attr--row">
          <span class="editor__attr-label">地点</span>
          <input v-model="location" class="input editor__location" type="text" placeholder="在哪里写的？" />
        </div>
        <div class="editor__attr editor__attr--row">
          <span class="editor__attr-label">标签</span>
          <TagField v-model="tags" />
        </div>
      </div>

      <MarkdownEditor
        v-if="editMode === 'markdown'"
        :doc="doc"
        :view="editorView"
        :font-size="fontSize"
        @change="onMarkdownChange"
      />
      <RichTextEditor
        v-else
        :doc="doc"
        :font-size="fontSize"
        @change="onRichTextChange"
      />
    </div>

    <footer class="editor__status">
      <span>{{ wordCount }} 字</span>
      <span v-if="location">📍 {{ location }}</span>
      <span class="editor__status-spacer" />
      <span class="editor__status-hint">⌘/Ctrl + S 立即保存</span>
    </footer>

    <BaseDialog v-model="confirmDelete" title="删除这篇日记？">
      <p>删除后无法恢复，建议先导出备份。</p>
      <template #foot>
        <button type="button" class="btn" @click="confirmDelete = false">取消</button>
        <button type="button" class="btn btn--danger" @click="onDelete">删除</button>
      </template>
    </BaseDialog>

    <BaseDialog
      :model-value="pendingMode !== null"
      title="切换编辑模式？"
      @update:model-value="(v) => { if (!v) pendingMode = null; }"
    >
      <p>
        切换编辑模式会重新解析正文，部分格式（表格、脚注、复杂排版）可能会被简化或丢失。
        此操作会立即保存当前草稿。
      </p>
      <template #foot>
        <button type="button" class="btn" @click="pendingMode = null">取消</button>
        <button type="button" class="btn btn--primary" @click="confirmModeSwitch">确认切换</button>
      </template>
    </BaseDialog>
  </div>

  <div v-else class="editor editor--empty">
    <div class="editor__welcome">
      <div class="editor__welcome-icon"><Icon name="pen" :size="26" /></div>
      <h2>开始书写</h2>
      <p>选择左侧的一篇日记，或点击「写一篇」记录此刻。</p>
      <button type="button" class="btn btn--primary" @click="onCreate">
        <Icon name="plus" :size="15" />
        写一篇
      </button>
    </div>
  </div>
</template>

<style scoped>
.editor {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  min-height: 0;
  min-width: 0;
}

.editor__bar {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: var(--space-2) var(--space-4);
  border-bottom: 1px solid var(--border);
  background: var(--bg);
  flex-wrap: wrap;
}

.editor__bar-spacer {
  flex: 1;
}

.editor__modes {
  display: inline-flex;
  border: 1px solid var(--border);
  border-radius: var(--radius-full);
  overflow: hidden;
}

.editor__mode {
  padding: 4px 10px;
  background: transparent;
  border: none;
  color: var(--text-2);
  font-size: 12px;
  cursor: pointer;
}

.editor__mode--on {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.editor__date {
  padding: 5px 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-s);
  background: var(--surface);
  font-size: 12px;
  color: var(--text-2);
}

.editor__save {
  margin-right: 8px;
  font-size: 11px;
  color: var(--text-3);
}

.editor__save--dirty {
  color: var(--accent);
}

.editor__scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: var(--space-5) var(--space-6) var(--space-6);
  max-width: 860px;
  width: 100%;
  margin: 0 auto;
}

.editor__meta {
  margin-bottom: var(--space-5);
}

.editor__title {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  font-family: var(--font-serif);
  font-size: 27px;
  font-weight: 700;
  color: var(--text);
}

.editor__title::placeholder {
  color: var(--text-3);
}

.editor__attrs {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-4);
  padding: var(--space-4);
  margin-bottom: var(--space-5);
  border-radius: var(--radius-m);
  background: var(--surface);
  border: 1px solid var(--border);
}

.editor__attr--row {
  grid-column: 1 / -1;
}

.editor__attr-label {
  display: block;
  margin-bottom: 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--text-3);
}

.editor__location {
  font-size: 13px;
}

.editor__status {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  padding: var(--space-2) var(--space-4);
  border-top: 1px solid var(--border);
  font-size: 11px;
  color: var(--text-3);
}

.editor__status-spacer {
  flex: 1;
}

.editor__status-hint {
  opacity: 0.7;
}

.editor--empty {
  display: grid;
  place-items: center;
}

.editor__welcome {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  text-align: center;
  color: var(--text-2);
}

.editor__welcome-icon {
  display: grid;
  place-items: center;
  width: 52px;
  height: 52px;
  border-radius: var(--radius-l);
  background: var(--accent-soft);
  color: var(--accent);
}

.editor__welcome h2 {
  font-family: var(--font-serif);
  color: var(--text);
}

.editor__welcome p {
  margin: 0;
  font-size: 13px;
}

:deep(.markdown-body) h1,
:deep(.markdown-body) h2,
:deep(.markdown-body) h3 {
  margin: 1em 0 0.5em;
  font-family: var(--font-serif);
}

:deep(.markdown-body) blockquote {
  margin: 0.8em 0;
  padding: 2px 0 2px 14px;
  border-left: 3px solid var(--accent);
  color: var(--text-2);
}

:deep(.markdown-body) code {
  padding: 2px 5px;
  border-radius: 5px;
  background: var(--surface-2);
  font-family: var(--font-mono);
  font-size: 0.88em;
}

:deep(.markdown-body) pre {
  padding: 12px 14px;
  border-radius: var(--radius-s);
  background: var(--surface-2);
  overflow-x: auto;
}

:deep(.markdown-body) ul,
:deep(.markdown-body) ol {
  padding-left: 1.4em;
}

:deep(.markdown-body) img {
  max-width: 100%;
  border-radius: var(--radius-s);
}

@media (max-width: 900px) {
  .editor__attrs {
    grid-template-columns: 1fr;
  }

  .editor__scroll {
    padding: var(--space-4);
  }
}
</style>
