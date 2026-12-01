import type { DiaryEntry } from './types';

export * from './doc';

export function collectAttachmentIds(entry: DiaryEntry): string[] {
  return entry.doc.content
    .filter((block) => block.type === 'image')
    .map((block) => block.attachmentId);
}