<script setup lang="ts">
import { computed, ref } from 'vue';
import Icon from '@/components/Icon.vue';
import { todayISO } from '@/core/date';
import { collectAttachmentIds } from '@/core/document';
import {
  createPdfBlob,
  createZipBackup,
  downloadBlob,
  downloadText,
  entriesToMarkdown,
  parseZipBackup,
} from '@/core/export';
import type { DiaryEntry } from '@/core/types';
import type { PaperlogPlatform } from '@/platform/types';
import { getPlatform } from '@/stores/platform';
import { useAuthStore } from '@/stores/auth';
import { useEntriesStore } from '@/stores/entries';
import { useToastStore } from '@/stores/toast';
import { THEMES, useUiStore } from '@/stores/ui';
import type { EditorMode } from '@/domain/types';

const auth = useAuthStore();
const ui = useUiStore();
const entries = useEntriesStore();
const toast = useToastStore();

const importing = ref(false);
const exporting = ref<'markdown' | 'pdf' | 'zip' | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);

const editorModes: Array<{ id: EditorMode; label: string }> = [
  { id: 'write', label: '纯编辑' },
  { id: 'split', label: '分屏预览' },
  { id: 'preview', label: '纯预览' },
];

const exportableEntries = computed(() => entries.entries.filter((entry) => !entry.deleted));

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function collectAttachments(
  platform: PaperlogPlatform,
  source: DiaryEntry[],
): Promise<Record<string, Blob>> {
  const attachments: Record<string, Blob> = {};
  const ids = new Set(source.flatMap((entry) => collectAttachmentIds(entry)));
  for (const id of ids) {
    const url = await platform.getAttachmentUrl(id);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`读取附件 ${id} 失败`);
    attachments[id] = await response.blob();
  }
  return attachments;
}

async function runExport(kind: 'markdown' | 'pdf' | 'zip', action: () => Promise<void>): Promise<void> {
  if (exporting.value || exportableEntries.value.length === 0) return;
  exporting.value = kind;
  try {
    await action();
    toast.push('导出完成', 'success');
  } catch (error) {
    toast.push(`导出失败：${errorMessage(error)}`, 'danger');
  } finally {
    exporting.value = null;
  }
}

async function onExportMarkdown(): Promise<void> {
  await runExport('markdown', async () => {
    downloadText(
      `paperlog-${todayISO()}.md`,
      entriesToMarkdown(exportableEntries.value),
      'text/markdown;charset=utf-8',
    );
  });
}

async function onExportPdf(): Promise<void> {
  await runExport('pdf', async () => {
    const blob = await createPdfBlob(exportableEntries.value);
    downloadBlob(blob, `paperlog-${todayISO()}.pdf`);
  });
}

async function onExportZip(): Promise<void> {
  await runExport('zip', async () => {
    const platform = await getPlatform();
    const attachments = await collectAttachments(platform, exportableEntries.value);
    const blob = await createZipBackup(exportableEntries.value, attachments);
    downloadBlob(blob, `paperlog-backup-${todayISO()}.zip`);
  });
}

function triggerImport(): void {
  if (!importing.value) fileInput.value?.click();
}

async function onImport(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  importing.value = true;
  try {
    const backup = await parseZipBackup(await file.arrayBuffer());
    if (backup.entries.length === 0 && Object.keys(backup.attachments).length === 0) {
      toast.push('备份中没有可恢复的日记或附件', 'danger');
      return;
    }

    const platform = await getPlatform();
    for (const [id, blob] of Object.entries(backup.attachments)) {
      await platform.saveAttachment(blob, blob.type || 'application/octet-stream', id);
    }
    await entries.importEntries(backup.entries);
    toast.push(
      `已恢复 ${backup.entries.length} 篇日记和 ${Object.keys(backup.attachments).length} 个附件`,
      'success',
    );
  } catch (error) {
    toast.push(`导入失败：${errorMessage(error)}`, 'danger');
  } finally {
    importing.value = false;
    input.value = '';
  }
}

async function copyRecoveryCode(): Promise<void> {
  if (!auth.recoveryCode) return;
  try {
    if (!navigator.clipboard) throw new Error('当前环境不支持剪贴板，请手动复制');
    await navigator.clipboard.writeText(auth.recoveryCode);
    toast.push('恢复码已复制', 'success');
  } catch (error) {
    toast.push(errorMessage(error), 'danger');
  }
}
</script>

<template>
  <div class="settings" data-testid="settings-page">
    <h2 class="settings__title">设置</h2>

    <section v-if="auth.recoveryCode" class="settings__panel settings__recovery">
      <h3>保存恢复码</h3>
      <p class="settings__hint">恢复码仅在本次注册后展示。请离线妥善保存，它可用于重设密码并恢复加密日记。</p>
      <code class="settings__recovery-code" data-testid="recovery-code">{{ auth.recoveryCode }}</code>
      <button type="button" class="btn" @click="copyRecoveryCode">复制恢复码</button>
    </section>

    <section class="settings__panel">
      <h3>外观主题</h3>
      <div class="settings__themes">
        <button
          v-for="theme in THEMES"
          :key="theme.id"
          type="button"
          class="settings__theme"
          :class="{ 'settings__theme--on': ui.settings.theme === theme.id }"
          @click="ui.setTheme(theme.id)"
        >
          <span class="settings__theme-dot" :class="`dot--${theme.id}`" />
          <strong>{{ theme.label }}</strong>
          <em>{{ theme.hint }}</em>
          <Icon
            v-if="ui.settings.theme === theme.id"
            name="check"
            :size="14"
            class="settings__theme-check"
          />
        </button>
      </div>
    </section>

    <section class="settings__panel">
      <h3>编辑器</h3>
      <div class="settings__row">
        <span>默认显示模式</span>
        <div class="settings__seg">
          <button
            v-for="mode in editorModes"
            :key="mode.id"
            type="button"
            class="chip"
            :class="{ 'chip--on': ui.settings.editorMode === mode.id }"
            @click="ui.setEditorMode(mode.id)"
          >
            {{ mode.label }}
          </button>
        </div>
      </div>
      <div class="settings__row">
        <span>正文字号</span>
        <div class="settings__seg">
          <button
            type="button"
            class="btn btn--icon"
            aria-label="减小正文字号"
            :disabled="ui.settings.fontScale <= 0.85"
            @click="ui.setFontScale(ui.settings.fontScale - 0.1)"
          >
            <Icon name="close" :size="12" />
          </button>
          <span class="settings__scale-value">{{ Math.round(ui.settings.fontScale * 100) }}%</span>
          <button
            type="button"
            class="btn btn--icon"
            aria-label="增大正文字号"
            :disabled="ui.settings.fontScale >= 1.4"
            @click="ui.setFontScale(ui.settings.fontScale + 0.1)"
          >
            <Icon name="plus" :size="12" />
          </button>
        </div>
      </div>
      <div class="settings__row">
        <span>每周起始</span>
        <div class="settings__seg">
          <button
            type="button"
            class="chip"
            :class="{ 'chip--on': ui.settings.weekStart === 1 }"
            @click="ui.setWeekStart(1)"
          >周一</button>
          <button
            type="button"
            class="chip"
            :class="{ 'chip--on': ui.settings.weekStart === 0 }"
            @click="ui.setWeekStart(0)"
          >周日</button>
        </div>
      </div>
    </section>

    <section class="settings__panel">
      <h3>导出与恢复</h3>
      <p class="settings__hint">
        Markdown 与 PDF 适合阅读，ZIP 备份包含文档和附件，可用于幂等恢复。当前共
        {{ exportableEntries.length }} 篇 · {{ entries.stats.totalWords }} 字。
      </p>
      <div class="settings__actions">
        <button
          type="button"
          class="btn"
          data-testid="export-markdown"
          :disabled="exporting !== null || exportableEntries.length === 0"
          @click="onExportMarkdown"
        >
          <Icon name="download" :size="15" />
          {{ exporting === 'markdown' ? '导出中…' : '导出全部 Markdown' }}
        </button>
        <button
          type="button"
          class="btn"
          data-testid="export-pdf"
          :disabled="exporting !== null || exportableEntries.length === 0"
          @click="onExportPdf"
        >
          <Icon name="download" :size="15" />
          {{ exporting === 'pdf' ? '导出中…' : '导出 PDF' }}
        </button>
        <button
          type="button"
          class="btn"
          data-testid="export-zip"
          :disabled="exporting !== null || importing || exportableEntries.length === 0"
          @click="onExportZip"
        >
          <Icon name="download" :size="15" />
          {{ exporting === 'zip' ? '打包中…' : '导出 ZIP 备份' }}
        </button>
        <button
          type="button"
          class="btn"
          data-testid="import-zip"
          :disabled="importing || exporting !== null"
          @click="triggerImport"
        >
          <Icon name="upload" :size="15" />
          {{ importing ? '恢复中…' : '导入 ZIP 备份' }}
        </button>
        <input
          ref="fileInput"
          type="file"
          accept="application/zip,.zip"
          data-testid="import-input"
          hidden
          @change="onImport"
        />
      </div>
      <p class="settings__note">ZIP 导出会包含附件明文，请像保护日记原文一样保护备份文件。</p>
    </section>

    <section class="settings__panel settings__about">
      <h3>关于</h3>
      <p><strong>纸间 Paperlog</strong> v0.1.0</p>
      <p>本地优先的端到端加密日记应用，Web、桌面与移动端共享同一套文档和同步核心。</p>
    </section>
  </div>
</template>

<style scoped>
.settings {
  max-width: 680px;
  margin: 0 auto;
  padding: var(--space-5) var(--space-4) var(--space-7);
}

.settings__title {
  margin-bottom: var(--space-4);
  font-family: var(--font-serif);
  font-size: 21px;
}

.settings__panel {
  margin-bottom: var(--space-4);
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
}

.settings__panel h3 {
  margin-bottom: var(--space-3);
  font-size: 14px;
}

.settings__hint {
  margin: 0 0 var(--space-3);
  color: var(--text-3);
  font-size: 12px;
  line-height: 1.6;
}

.settings__recovery {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.settings__recovery-code {
  display: block;
  margin-bottom: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-s);
  background: var(--surface);
  font-family: monospace;
  font-size: 14px;
  line-height: 1.8;
  overflow-wrap: anywhere;
  user-select: all;
}

.settings__themes {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: var(--space-2);
}

.settings__theme {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-height: 44px;
  padding: var(--space-3) 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface-2);
  transition: all var(--transition-fast);
}

.settings__theme:hover {
  border-color: var(--border-strong);
}

.settings__theme--on {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.settings__theme strong {
  font-size: 13px;
}

.settings__theme em {
  color: var(--text-3);
  font-size: 10px;
  font-style: normal;
}

.settings__theme-dot {
  width: 22px;
  height: 22px;
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-full);
}

.settings__theme-check {
  position: absolute;
  top: 6px;
  right: 6px;
  color: var(--accent);
}

.settings__row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-2) 0;
  font-size: 13px;
}

.settings__row + .settings__row {
  border-top: 1px dashed var(--border);
}

.settings__seg {
  display: flex;
  align-items: center;
  gap: 5px;
}

.settings__scale-value {
  min-width: 44px;
  color: var(--text-2);
  font-size: 12px;
  text-align: center;
}

.settings__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.settings__note {
  margin: var(--space-3) 0 0;
  color: var(--text-3);
  font-size: 12px;
}

.settings__about p {
  margin: 0 0 6px;
  color: var(--text-2);
  font-size: 12px;
}

.dot--paper { background: linear-gradient(135deg, #fdfbf4 55%, #a45a2a 55%); }
.dot--ink { background: linear-gradient(135deg, #1c1f26 55%, #d9a25f 55%); }
.dot--moss { background: linear-gradient(135deg, #f8faf4 55%, #4f7a45 55%); }
.dot--dusk { background: linear-gradient(135deg, #221e2f 55%, #c98a5e 55%); }

@media (max-width: 900px) {
  .settings__themes {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 480px) {
  .settings__row {
    align-items: flex-start;
    flex-direction: column;
  }

  .settings__seg {
    flex-wrap: wrap;
  }
}
</style>
