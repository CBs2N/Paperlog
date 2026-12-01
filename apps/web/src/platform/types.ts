import type { DiaryEntry, VaultEnrollment } from '../core/types';

export type { DiaryEntry, VaultEnrollment } from '../core/types';

export interface Session {
  token: string;
  user: { id: string; email: string };
  vault: VaultEnrollment;
  recoveryCode?: string;
}

export interface LocalSnapshot {
  entries: DiaryEntry[];
  versions: Record<string, number>;
  pending: number;
}

export interface SaveOutcome {
  entry: DiaryEntry;
  version: number;
  synced: boolean;
  conflictMerged: boolean;
  pending: number;
}

export interface NetworkState {
  online: boolean;
  pending: number;
  syncing: boolean;
  lastError: string | null;
}

export interface PaperlogPlatform {
  kind: 'web' | 'tauri';
  restore(): Promise<Session | null>;
  register(email: string, password: string): Promise<Session>;
  login(email: string, password: string): Promise<Session>;
  recover(email: string, password: string, recoveryCode: string): Promise<Session>;
  logout(): Promise<void>;
  loadEntries(): Promise<LocalSnapshot>;
  saveEntry(entry: DiaryEntry, baseVersion: number): Promise<SaveOutcome>;
  deleteEntry(id: string, baseVersion: number): Promise<SaveOutcome>;
  sync(): Promise<LocalSnapshot>;
  subscribe(listener: () => void): () => void;
  onNetwork(listener: (state: NetworkState) => void): () => void;
  saveAttachment(file: Blob, mime: string, id?: string): Promise<{ id: string; pending: boolean }>;
  getAttachmentUrl(id: string, thumb?: boolean): Promise<string>;
  retryAttachments(): Promise<number>;
}

export interface EncryptedEntry {
  id: string;
  version: number;
  change_id: string;
  ciphertext: string;
  nonce: string;
  deleted: boolean;
  client_updated_at: string;
  server_seq: number;
}

export interface StoredEntry extends EncryptedEntry {
  userId: string;
}

export interface OutboxItem {
  id: string;
  userId: string;
  base_version: number;
  change_id: string;
  client_id: string;
  ciphertext: string;
  nonce: string;
  deleted: boolean;
  client_updated_at: string;
}

export interface AttachmentRecord {
  key: string;
  id: string;
  userId: string;
  thumb: boolean;
  ciphertext: Blob;
  nonce: string;
  mime: string;
  size: number;
  createdAt: string;
}

export class AuthError extends Error {
  override readonly name = 'AuthError';

  constructor(message = '登录状态已失效，请重新登录') {
    super(message);
  }
}

export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}