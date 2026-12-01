import JSZip from 'jszip';
import { assertDoc, docToMarkdown, docToText } from './document';
import type { DiaryEntry } from './types';

const MAX_FILE_SIZE = 20 * 1024 * 1024;
const MAX_TOTAL_SIZE = 200 * 1024 * 1024;

function yamlString(value: string): string {
  return JSON.stringify(value);
}

export function entryToMarkdown(entry: DiaryEntry): string {
  assertDoc(entry.doc);
  const metadata = [
    '---',
    `id: ${yamlString(entry.id)}`,
    `date: ${yamlString(entry.date)}`,
    `createdAt: ${yamlString(entry.createdAt)}`,
    `updatedAt: ${yamlString(entry.updatedAt)}`,
    `mood: ${yamlString(entry.mood ?? '')}`,
    `weather: ${yamlString(entry.weather ?? '')}`,
    `location: ${yamlString(entry.location)}`,
    `tags: ${yamlString(JSON.stringify(entry.tags))}`,
    `pinned: ${entry.pinned}`,
    `favorite: ${entry.favorite}`,
    '---',
  ];
  return `${metadata.join('\n')}\n\n# ${entry.title}\n\n${docToMarkdown(entry.doc)}\n`;
}

export function entriesToMarkdown(entries: DiaryEntry[]): string {
  return entries.filter((entry) => !entry.deleted).map(entryToMarkdown).join('\n\n---\n\n');
}

export async function createPdfBlob(entries: DiaryEntry[]): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({ unit: 'mm', format: 'a4' });
  const active = entries.filter((entry) => !entry.deleted);
  let firstPage = true;

  for (const entry of active) {
    if (!firstPage) pdf.addPage();
    firstPage = false;
    let y = 20;
    pdf.setFontSize(18);
    const titleLines = pdf.splitTextToSize(entry.title || entry.date, 170) as string[];
    pdf.text(titleLines, 20, y);
    y += titleLines.length * 8 + 4;
    pdf.setFontSize(10);
    pdf.text(entry.date, 20, y);
    y += 8;
    pdf.setFontSize(12);
    const lines = pdf.splitTextToSize(docToText(entry.doc), 170) as string[];
    for (const line of lines) {
      if (y > 278) {
        pdf.addPage();
        y = 20;
        pdf.setFontSize(12);
      }
      pdf.text(line, 20, y);
      y += 6;
    }
  }

  if (firstPage) {
    pdf.setFontSize(14);
    pdf.text('Paperlog', 20, 20);
  }
  return pdf.output('blob');
}

export async function createZipBackup(
  entries: DiaryEntry[],
  attachments: Record<string, Blob>,
): Promise<Blob> {
  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify({ app: 'paperlog', version: 1, entries }));
  for (const [id, blob] of Object.entries(attachments)) {
    if (blob.size > MAX_FILE_SIZE) throw new Error(`附件 ${id} 超过 20MB 限制`);
    zip.file(`attachments/${id}`, blob);
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

function validateEntry(value: unknown): DiaryEntry {
  if (!value || typeof value !== 'object') throw new Error('ZIP manifest 包含无效日记');
  const entry = value as DiaryEntry;
  if (
    typeof entry.id !== 'string'
    || typeof entry.title !== 'string'
    || !['markdown', 'richtext'].includes(entry.edit_mode)
    || typeof entry.date !== 'string'
    || typeof entry.location !== 'string'
    || !Array.isArray(entry.tags)
    || entry.tags.some((tag) => typeof tag !== 'string')
    || typeof entry.pinned !== 'boolean'
    || typeof entry.favorite !== 'boolean'
    || typeof entry.createdAt !== 'string'
    || typeof entry.updatedAt !== 'string'
    || typeof entry.deleted !== 'boolean'
  ) {
    throw new Error('ZIP manifest 的日记字段不完整');
  }
  assertDoc(entry.doc);
  return entry;
}

export async function parseZipBackup(
  data: ArrayBuffer,
): Promise<{ entries: DiaryEntry[]; attachments: Record<string, Blob> }> {
  if (data.byteLength > MAX_TOTAL_SIZE) throw new Error('ZIP 超过 200MB 总大小限制');
  const zip = await JSZip.loadAsync(data);
  const contents = new Map<string, ArrayBuffer>();
  let totalSize = 0;
  for (const file of Object.values(zip.files)) {
    if (file.dir || file.name.includes('..')) continue;
    const content = await file.async('arraybuffer');
    if (content.byteLength > MAX_FILE_SIZE) throw new Error(`ZIP 文件 ${file.name} 超过 20MB 限制`);
    totalSize += content.byteLength;
    if (totalSize > MAX_TOTAL_SIZE) throw new Error('ZIP 解压后超过 200MB 总大小限制');
    contents.set(file.name, content);
  }

  const manifestData = contents.get('manifest.json');
  if (!manifestData) throw new Error('ZIP 缺少 manifest.json');
  const manifest = JSON.parse(new TextDecoder().decode(manifestData)) as {
    app?: string;
    version?: number;
    entries?: unknown[];
  };
  if (manifest.app !== 'paperlog' || manifest.version !== 1 || !Array.isArray(manifest.entries)) {
    throw new Error('不是受支持的 Paperlog ZIP 备份');
  }
  const entries = manifest.entries.map(validateEntry);
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length) {
    throw new Error('ZIP manifest 包含重复日记 id');
  }

  const attachments: Record<string, Blob> = {};
  for (const [name, content] of contents) {
    if (!name.startsWith('attachments/')) continue;
    const id = name.slice('attachments/'.length);
    if (!id || id.includes('/')) continue;
    attachments[id] = new Blob([content]);
  }
  return { entries, attachments };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export function downloadText(filename: string, text: string, mime = 'text/plain;charset=utf-8'): void {
  downloadBlob(new Blob([text], { type: mime }), filename);
}