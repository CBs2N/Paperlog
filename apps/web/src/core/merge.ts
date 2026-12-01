import { docToMarkdown, markdownToDoc } from './doc';
import type { DiaryEntry } from './types';

function equalLines(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((line, index) => line === b[index]);
}

function lcsMatches(a: string[], b: string[]): Array<[number, number]> {
  const rows = a.length + 1;
  const columns = b.length + 1;
  const table = Array.from({ length: rows }, () => new Uint32Array(columns));
  for (let left = a.length - 1; left >= 0; left -= 1) {
    for (let right = b.length - 1; right >= 0; right -= 1) {
      table[left]![right] = a[left] === b[right]
        ? table[left + 1]![right + 1]! + 1
        : Math.max(table[left + 1]![right]!, table[left]![right + 1]!);
    }
  }
  const matches: Array<[number, number]> = [];
  let left = 0;
  let right = 0;
  while (left < a.length && right < b.length) {
    if (a[left] === b[right]) {
      matches.push([left, right]);
      left += 1;
      right += 1;
    } else if (table[left + 1]![right]! >= table[left]![right + 1]!) {
      left += 1;
    } else {
      right += 1;
    }
  }
  return matches;
}

function mergeLines(base: string[], local: string[], remote: string[]): string[] {
  if (equalLines(local, remote)) return [...local];
  if (equalLines(base, local)) return [...remote];
  if (equalLines(base, remote)) return [...local];

  const localMatches = lcsMatches(base, local);
  const remoteByBase = new Map(lcsMatches(base, remote).map(([baseIndex, remoteIndex]) => [baseIndex, remoteIndex]));
  const anchor = localMatches.find(([baseIndex]) => remoteByBase.has(baseIndex));
  if (!anchor) return [...local, '', '---', '', ...remote];

  const [baseIndex, localIndex] = anchor;
  const remoteIndex = remoteByBase.get(baseIndex)!;
  const before = mergeLines(
    base.slice(0, baseIndex),
    local.slice(0, localIndex),
    remote.slice(0, remoteIndex),
  );
  const after = mergeLines(
    base.slice(baseIndex + 1),
    local.slice(localIndex + 1),
    remote.slice(remoteIndex + 1),
  );
  return [...before, base[baseIndex]!, ...after];
}

function mergeTags(base: string[], local: string[], remote: string[]): string[] {
  const baseSet = new Set(base);
  const localSet = new Set(local);
  const remoteSet = new Set(remote);
  const ordered = [...new Set([...base, ...local, ...remote])];
  return ordered.filter((tag) =>
    (localSet.has(tag) && remoteSet.has(tag))
    || (!baseSet.has(tag) && (localSet.has(tag) || remoteSet.has(tag))),
  );
}

function scalarValue<K extends 'title' | 'date' | 'mood' | 'weather' | 'location' | 'pinned' | 'favorite'>(
  base: DiaryEntry,
  local: DiaryEntry,
  remote: DiaryEntry,
  key: K,
): DiaryEntry[K] {
  const localChanged = !Object.is(base[key], local[key]);
  const remoteChanged = !Object.is(base[key], remote[key]);
  if (localChanged && !remoteChanged) return local[key];
  if (remoteChanged && !localChanged) return remote[key];
  if (localChanged && remoteChanged) {
    return local.updatedAt >= remote.updatedAt ? local[key] : remote[key];
  }
  return base[key];
}

export function mergeEntries(base: DiaryEntry, local: DiaryEntry, remote: DiaryEntry): DiaryEntry {
  const baseLines = docToMarkdown(base.doc).split('\n');
  const localLines = docToMarkdown(local.doc).split('\n');
  const remoteLines = docToMarkdown(remote.doc).split('\n');
  const mergedMarkdown = mergeLines(baseLines, localLines, remoteLines).join('\n');

  return {
    id: local.id,
    title: scalarValue(base, local, remote, 'title'),
    doc: markdownToDoc(mergedMarkdown),
    edit_mode: remote.edit_mode,
    date: scalarValue(base, local, remote, 'date'),
    mood: scalarValue(base, local, remote, 'mood'),
    weather: scalarValue(base, local, remote, 'weather'),
    location: scalarValue(base, local, remote, 'location'),
    tags: mergeTags(base.tags, local.tags, remote.tags),
    pinned: scalarValue(base, local, remote, 'pinned'),
    favorite: scalarValue(base, local, remote, 'favorite'),
    createdAt: local.createdAt,
    updatedAt: local.updatedAt >= remote.updatedAt ? local.updatedAt : remote.updatedAt,
    deleted: local.deleted === remote.deleted ? local.deleted : false,
  };
}