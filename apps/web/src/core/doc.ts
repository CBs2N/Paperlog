import type { Block, DiaryEntry, Doc, Inline, InlineMark } from './types';

export class DocumentError extends Error {
  override readonly name = 'DocumentError';

  constructor(message: string) {
    super(message);
  }
}

export function createEmptyDoc(): Doc {
  return { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [] }] };
}

function sameMarks(a: Inline, b: Inline): boolean {
  return a.href === b.href && JSON.stringify(a.marks ?? []) === JSON.stringify(b.marks ?? []);
}

function pushInline(target: Inline[], text: string, marks: InlineMark[], href?: string): void {
  if (!text) return;
  const item: Inline = { text };
  if (marks.length) item.marks = [...new Set(marks)];
  if (href) item.href = href;
  const previous = target[target.length - 1];
  if (previous && sameMarks(previous, item)) previous.text += text;
  else target.push(item);
}

function parseInline(source: string, inherited: InlineMark[] = [], href?: string): Inline[] {
  const result: Inline[] = [];
  let plain = '';
  let index = 0;
  const flush = () => {
    pushInline(result, plain, inherited, href);
    plain = '';
  };

  while (index < source.length) {
    if (source[index] === '\\' && index + 1 < source.length) {
      plain += source[index + 1];
      index += 2;
      continue;
    }

    const rest = source.slice(index);
    let marker: string | null = null;
    let mark: InlineMark | null = null;
    if (rest.startsWith('`')) {
      marker = '`';
      mark = 'code';
    } else if (rest.startsWith('**') || rest.startsWith('__')) {
      marker = rest.slice(0, 2);
      mark = 'bold';
    } else if (rest.startsWith('*') || rest.startsWith('_')) {
      marker = rest[0]!;
      mark = 'italic';
    }

    if (marker && mark) {
      const close = source.indexOf(marker, index + marker.length);
      if (close > index + marker.length) {
        flush();
        const inner = source.slice(index + marker.length, close);
        result.push(...parseInline(inner, [...inherited, mark], href));
        index = close + marker.length;
        continue;
      }
    }

    const link = /^\[([^\]]+)\]\(([^)]+)\)/.exec(rest);
    if (link) {
      flush();
      result.push(...parseInline(link[1]!, [...inherited, 'link'], link[2]!.trim()));
      index += link[0].length;
      continue;
    }

    plain += source[index];
    index += 1;
  }
  flush();
  return result;
}

function parseImage(line: string): Block | null {
  const match = /^!\[([^\]]*)\]\((?:attachment:(?:\/\/)?)?([^\s)]+)\)$/.exec(line.trim());
  if (!match) return null;
  return { type: 'image', alt: match[1]!.replace(/\\([\]\[])/g, '$1'), attachmentId: match[2]! };
}

function isSpecialBlock(line: string): boolean {
  return /^(```|~~~|#{1,6}\s+|>\s?|[-*+]\s+|!\[[^\]]*\]\()/.test(line);
}

export function markdownToDoc(markdown: string): Doc {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const content: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index]!;
    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = /^(```|~~~)\s*([^\s`]*)\s*$/.exec(line);
    if (fence) {
      const language = fence[2];
      const body: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index]!.startsWith(fence[1]!)) {
        body.push(lines[index]!);
        index += 1;
      }
      if (index < lines.length) index += 1;
      content.push({ type: 'code', text: body.join('\n'), ...(language ? { language } : {}) });
      continue;
    }

    const heading = /^(#{1,6})\s+(.+)$/.exec(line);
    if (heading) {
      content.push({
        type: 'heading',
        level: heading[1]!.length as 1 | 2 | 3 | 4 | 5 | 6,
        content: parseInline(heading[2]!),
      });
      index += 1;
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index]!)) {
        quoted.push(lines[index]!.replace(/^>\s?/, ''));
        index += 1;
      }
      content.push({ type: 'quote', content: parseInline(quoted.join('\n')) });
      continue;
    }

    if (/^[-*+]\s+/.test(line)) {
      while (index < lines.length) {
        const bullet = /^[-*+]\s+(.+)$/.exec(lines[index]!);
        if (!bullet) break;
        content.push({ type: 'bullet', content: parseInline(bullet[1]!) });
        index += 1;
      }
      continue;
    }

    const image = parseImage(line);
    if (image) {
      content.push(image);
      index += 1;
      continue;
    }

    const paragraph: string[] = [];
    while (index < lines.length && lines[index]!.trim() && !isSpecialBlock(lines[index]!)) {
      paragraph.push(lines[index]!);
      index += 1;
    }
    if (paragraph.length === 0) {
      paragraph.push(line);
      index += 1;
    }
    content.push({ type: 'paragraph', content: parseInline(paragraph.join('\n')) });
  }

  return { type: 'doc', version: 1, content: content.length ? content : createEmptyDoc().content };
}

function assertInline(value: unknown): asserts value is Inline {
  if (!value || typeof value !== 'object' || typeof (value as Inline).text !== 'string') {
    throw new DocumentError('文档 Inline 节点无效');
  }
  const inline = value as Inline;
  if (inline.marks && (!Array.isArray(inline.marks) || inline.marks.some((mark) => !['bold', 'italic', 'code', 'link'].includes(mark)))) {
    throw new DocumentError('文档 Inline 标记无效');
  }
}

export function assertDoc(doc: unknown): asserts doc is Doc {
  if (!doc || typeof doc !== 'object') throw new DocumentError('文档必须是对象');
  const candidate = doc as Doc;
  if (candidate.type !== 'doc' || candidate.version !== 1 || !Array.isArray(candidate.content)) {
    throw new DocumentError('文档类型或版本无效');
  }
  for (const block of candidate.content) {
    if (!block || typeof block !== 'object') throw new DocumentError('文档 Block 节点无效');
    if (block.type === 'paragraph' || block.type === 'heading' || block.type === 'quote' || block.type === 'bullet') {
      if (!Array.isArray(block.content)) throw new DocumentError(`Block ${block.type} 缺少 content`);
      block.content.forEach(assertInline);
      if (block.type === 'heading' && (!Number.isInteger(block.level) || block.level < 1 || block.level > 6)) {
        throw new DocumentError('标题级别无效');
      }
    } else if (block.type === 'code') {
      if (typeof block.text !== 'string') throw new DocumentError('代码块缺少 text');
    } else if (block.type === 'image') {
      if (typeof block.attachmentId !== 'string' || typeof block.alt !== 'string') {
        throw new DocumentError('图片块缺少附件或替代文本');
      }
    } else {
      throw new DocumentError(`不支持的 Block 类型: ${String((block as { type?: unknown }).type)}`);
    }
  }
}

function escapeMarkdown(text: string): string {
  return text.replace(/([\\`*_[\]])/g, '\\$1');
}

function inlineToMarkdown(inline: Inline): string {
  const marks = new Set(inline.marks ?? []);
  let text = marks.has('code') ? inline.text.replace(/`/g, '\\`') : escapeMarkdown(inline.text);
  if (marks.has('link')) text = `[${text}](${inline.href ?? ''})`;
  if (marks.has('italic')) text = `*${text}*`;
  if (marks.has('bold')) text = `**${text}**`;
  if (marks.has('code')) text = `\`${text}\``;
  return text;
}

function contentToMarkdown(content: Inline[]): string {
  return content.map(inlineToMarkdown).join('');
}

export function docToMarkdown(doc: Doc): string {
  assertDoc(doc);
  return doc.content
    .map((block) => {
      switch (block.type) {
        case 'paragraph':
          return contentToMarkdown(block.content);
        case 'heading':
          return `${'#'.repeat(block.level)} ${contentToMarkdown(block.content)}`;
        case 'quote':
          return contentToMarkdown(block.content).split('\n').map((line) => `> ${line}`).join('\n');
        case 'bullet':
          return `- ${contentToMarkdown(block.content)}`;
        case 'code': {
          const fence = block.text.includes('```') ? '~~~' : '```';
          return `${fence}${block.language ?? ''}\n${block.text}\n${fence}`;
        }
        case 'image':
          return `![${block.alt.replace(/([\[\]])/g, '\\$1')}](attachment:${block.attachmentId})`;
      }
    })
    .join('\n\n');
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]!);
}

function safeHref(href: string | undefined): string {
  if (!href) return '#';
  return /^(https?:|mailto:|attachment:)/i.test(href) ? href : '#';
}

function inlineToHtml(inline: Inline): string {
  const marks = new Set(inline.marks ?? []);
  let html = escapeHtml(inline.text).replace(/\n/g, '<br>');
  if (marks.has('code')) html = `<code>${html}</code>`;
  if (marks.has('italic')) html = `<em>${html}</em>`;
  if (marks.has('bold')) html = `<strong>${html}</strong>`;
  if (marks.has('link')) html = `<a href="${escapeHtml(safeHref(inline.href))}" rel="noreferrer">${html}</a>`;
  return html;
}

function contentToHtml(content: Inline[]): string {
  return content.map(inlineToHtml).join('');
}

export function docToHtml(doc: Doc): string {
  assertDoc(doc);
  const output: string[] = [];
  let bullets: string[] = [];
  const flushBullets = () => {
    if (bullets.length) output.push(`<ul>${bullets.join('')}</ul>`);
    bullets = [];
  };

  for (const block of doc.content) {
    if (block.type !== 'bullet') flushBullets();
    switch (block.type) {
      case 'paragraph':
        output.push(`<p>${contentToHtml(block.content)}</p>`);
        break;
      case 'heading':
        output.push(`<h${block.level}>${contentToHtml(block.content)}</h${block.level}>`);
        break;
      case 'quote':
        output.push(`<blockquote><p>${contentToHtml(block.content)}</p></blockquote>`);
        break;
      case 'code':
        output.push(`<pre><code${block.language ? ` class="language-${escapeHtml(block.language)}"` : ''}>${escapeHtml(block.text)}</code></pre>`);
        break;
      case 'bullet':
        bullets.push(`<li>${contentToHtml(block.content)}</li>`);
        break;
      case 'image':
        output.push(`<img src="attachment:${escapeHtml(block.attachmentId)}" alt="${escapeHtml(block.alt)}" data-attachment-id="${escapeHtml(block.attachmentId)}">`);
        break;
    }
  }
  flushBullets();
  return output.join('\n');
}

export function docToText(doc: Doc): string {
  assertDoc(doc);
  return doc.content
    .map((block) => block.type === 'code'
      ? block.text
      : block.type === 'image'
        ? block.alt
        : block.content.map((inline) => inline.text).join(''))
    .join('\n');
}

export function entryToText(entry: DiaryEntry): string {
  return `${entry.title}\n${docToText(entry.doc)}`;
}