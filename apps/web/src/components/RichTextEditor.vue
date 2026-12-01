<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { docToHtml, markdownToDoc } from '@/core/doc';
import type { Doc } from '@/core/types';

const props = defineProps<{
  doc: Doc;
  fontSize?: string;
}>();

const emit = defineEmits<{
  (e: 'change', doc: Doc): void;
}>();

const surface = ref<HTMLDivElement | null>(null);
let internal = false;
let lastEmitted: Doc | null = null;

const BLOCK_TAGS = new Set([
  'P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'BLOCKQUOTE', 'PRE', 'UL', 'OL', 'LI', 'HR',
]);

function escapeInline(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/([`*_[\]])/g, '\\$1');
}

function codeSpan(text: string): string {
  const runs = text.match(/`+/g) ?? [];
  const delimiter = '`'.repeat(Math.max(1, ...runs.map((run) => run.length + 1)));
  return `${delimiter} ${text} ${delimiter}`;
}

function imageMarkdown(element: HTMLElement): string {
  const src = element.getAttribute('src') ?? '';
  const attachmentId =
    element.getAttribute('data-attachment-id') ??
    element.getAttribute('data-attachment') ??
    (src.startsWith('attachment:') ? src.slice('attachment:'.length) : '');
  if (!attachmentId) return '';
  const alt = escapeInline(element.getAttribute('alt') ?? '图片');
  return `![${alt}](attachment:${attachmentId})`;
}

function inlineMarkdown(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return escapeInline(node.textContent ?? '');
  if (node.nodeType !== Node.ELEMENT_NODE) return '';

  const element = node as HTMLElement;
  const tag = element.tagName;
  if (tag === 'BR') return '\n';
  if (tag === 'CODE') return codeSpan(element.textContent ?? '');
  if (tag === 'IMG') return imageMarkdown(element);

  const content = Array.from(element.childNodes).map(inlineMarkdown).join('');
  if (!content) return '';
  if (tag === 'STRONG' || tag === 'B') return `**${content}**`;
  if (tag === 'EM' || tag === 'I') return `*${content}*`;
  if (tag === 'A') {
    const href = element.getAttribute('href');
    return href ? `[${content}](${href})` : content;
  }
  return content;
}

function childrenInlineMarkdown(element: HTMLElement): string {
  return Array.from(element.childNodes).map(inlineMarkdown).join('');
}

function hasBlockChildren(element: HTMLElement): boolean {
  return Array.from(element.children).some((child) => BLOCK_TAGS.has(child.tagName));
}

function listMarkdown(list: HTMLElement): string {
  const lines: string[] = [];
  for (const item of Array.from(list.children)) {
    if (item.tagName !== 'LI') continue;
    const own = Array.from(item.childNodes)
      .filter((node) => {
        return !(node.nodeType === Node.ELEMENT_NODE && ['UL', 'OL'].includes((node as HTMLElement).tagName));
      })
      .map(inlineMarkdown)
      .join('')
      .trim();
    lines.push(`- ${own}`);
    for (const nested of Array.from(item.children)) {
      if (nested.tagName === 'UL' || nested.tagName === 'OL') {
        // paperlog-doc@1 仅定义 bullet，嵌套/有序列表降级为同级 bullet，保留全部文字。
        lines.push(...listMarkdown(nested as HTMLElement).split('\n'));
      }
    }
  }
  return lines.join('\n');
}

function blockMarkdown(root: HTMLElement): string {
  const blocks: string[] = [];
  let inlineBuffer = '';

  const flushInline = (): void => {
    const paragraph = inlineBuffer.trim();
    if (paragraph) blocks.push(paragraph);
    inlineBuffer = '';
  };

  for (const node of Array.from(root.childNodes)) {
    if (node.nodeType !== Node.ELEMENT_NODE) {
      inlineBuffer += inlineMarkdown(node);
      continue;
    }

    const element = node as HTMLElement;
    const tag = element.tagName;
    if (!BLOCK_TAGS.has(tag)) {
      inlineBuffer += inlineMarkdown(element);
      continue;
    }

    flushInline();
    if (/^H[1-6]$/.test(tag)) {
      blocks.push(`${'#'.repeat(Number(tag[1]))} ${childrenInlineMarkdown(element).trim()}`);
    } else if (tag === 'BLOCKQUOTE') {
      const content = hasBlockChildren(element)
        ? blockMarkdown(element)
        : childrenInlineMarkdown(element).trim();
      blocks.push(content.split('\n').map((line) => `> ${line}`).join('\n'));
    } else if (tag === 'PRE') {
      const text = (element.textContent ?? '').replace(/\n+$/, '');
      const runs = text.match(/`+/g) ?? [];
      const fence = '`'.repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
      blocks.push(`${fence}\n${text}\n${fence}`);
    } else if (tag === 'UL' || tag === 'OL') {
      blocks.push(listMarkdown(element));
    } else if (tag === 'HR') {
      blocks.push('---');
    } else if (hasBlockChildren(element)) {
      blocks.push(blockMarkdown(element));
    } else {
      const paragraph = childrenInlineMarkdown(element).trim();
      if (paragraph) blocks.push(paragraph);
    }
  }

  flushInline();
  return blocks.filter(Boolean).join('\n\n');
}

function htmlToDoc(root: HTMLElement): Doc {
  return markdownToDoc(blockMarkdown(root));
}

function render(): void {
  if (!surface.value) return;
  const html = docToHtml(props.doc);
  if (surface.value.innerHTML !== html) {
    internal = true;
    surface.value.innerHTML = html;
    internal = false;
  }
}

onMounted(render);
watch(
  () => props.doc,
  (next) => {
    if (next !== lastEmitted) render();
  },
  { deep: true },
);

function onInput(): void {
  if (internal || !surface.value) return;
  const next = htmlToDoc(surface.value);
  lastEmitted = next;
  emit('change', next);
}

function exec(command: string, value?: string): void {
  document.execCommand(command, false, value);
  surface.value?.focus();
  onInput();
}

function onPaste(event: ClipboardEvent): void {
  event.preventDefault();
  const text = event.clipboardData?.getData('text/plain') ?? '';
  document.execCommand('insertText', false, text);
}

function onKeydown(event: KeyboardEvent): void {
  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return;
  const key = event.key.toLowerCase();
  if (key === 'b') {
    event.preventDefault();
    exec('bold');
  } else if (key === 'i') {
    event.preventDefault();
    exec('italic');
  }
}
</script>

<template>
  <div class="rt-editor">
    <div class="rt-editor__toolbar" role="toolbar" aria-label="富文本工具">
      <button type="button" class="rt-editor__tool" title="加粗 (Ctrl+B)" @click="exec('bold')"><strong>B</strong></button>
      <button type="button" class="rt-editor__tool" title="斜体 (Ctrl+I)" @click="exec('italic')"><em>I</em></button>
      <button type="button" class="rt-editor__tool" title="标题" @click="exec('formatBlock', 'h2')">H2</button>
      <button type="button" class="rt-editor__tool" title="引用" @click="exec('formatBlock', 'blockquote')">"</button>
      <button type="button" class="rt-editor__tool" title="无序列表" @click="exec('insertUnorderedList')">•</button>
      <button type="button" class="rt-editor__tool" title="有序列表" @click="exec('insertOrderedList')">1.</button>
      <button type="button" class="rt-editor__tool" title="代码块" @click="exec('formatBlock', 'pre')">&lt;/&gt;</button>
      <button type="button" class="rt-editor__tool" title="清除格式" @click="exec('removeFormat')">⌫</button>
    </div>
    <div
      ref="surface"
      class="rt-editor__surface markdown-body"
      data-testid="richtext-surface"
      contenteditable="true"
      role="textbox"
      aria-multiline="true"
      :style="{ fontSize }"
      @input="onInput"
      @paste="onPaste"
      @keydown="onKeydown"
    ></div>
  </div>
</template>

<style scoped>
.rt-editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.rt-editor__toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  padding: 6px;
  border: 1px solid var(--border);
  border-radius: var(--radius-s);
  background: var(--surface);
}

.rt-editor__tool {
  min-width: 32px;
  height: 30px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: var(--radius-s);
  background: transparent;
  color: var(--text-2);
  font-size: 13px;
  cursor: pointer;
  transition: all var(--transition-fast);
}

.rt-editor__tool:hover {
  background: var(--accent-soft);
  color: var(--accent);
}

.rt-editor__surface {
  min-height: 320px;
  padding: var(--space-4);
  border: 1px solid var(--border);
  border-radius: var(--radius-m);
  background: var(--surface);
  color: var(--text);
  font-family: var(--font-serif);
  line-height: 1.9;
  outline: none;
  overflow-x: auto;
}

.rt-editor__surface:focus {
  border-color: var(--accent);
}
</style>