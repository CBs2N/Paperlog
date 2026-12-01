import {

  createEnrollment,
  decryptAttachment,
  decryptEntry,
  encryptAttachment,
  encryptEntry,
  generateRecoveryCode,
  unlockWithPassword,
  unlockWithRecoveryCode,
  unwrapDeviceVaultKey,
  wrapDeviceVaultKey,
} from '../core/crypto';
import { assertDoc } from '../core/document';
import { mergeEntries } from '../core/merge';
import type { DiaryEntry, VaultEnrollment } from '../core/types';
import {
  ApiError,
  AuthError,
  type AttachmentRecord,
  type EncryptedEntry,
  type LocalSnapshot,
  type NetworkState,
  type OutboxItem,
  type PaperlogPlatform,
  type SaveOutcome,
  type Session,
  type StoredEntry,
} from './types';

const DATABASE_NAME = 'paperlog-cloud@1';
const SESSION_KEY = 'paperlog.session.v1';
const DEVICE_KEY = 'paperlog.device.v1';
const API_PREFIX = '/api';

interface AuthResponse {
  token: string;
  user: { id: string; email: string };
  vault: VaultEnrollment;
}

interface MetaRecord<T = unknown> {
  key: string;
  value: T;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 请求失败'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('IndexedDB 事务已中止'));
    transaction.onerror = () => reject(transaction.error ?? new Error('IndexedDB 事务失败'));
  });
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      database.createObjectStore('entries', { keyPath: 'id' });
      database.createObjectStore('ancestors', { keyPath: 'id' });
      const outbox = database.createObjectStore('outbox', { keyPath: 'change_id' });
      outbox.createIndex('by_entry', 'id', { unique: true });
      const attachments = database.createObjectStore('attachments', { keyPath: 'key' });
      attachments.createIndex('by_id', 'id', { unique: false });
      database.createObjectStore('attachment_outbox', { keyPath: 'key' });
      database.createObjectStore('meta', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('无法打开 IndexedDB'));
    request.onblocked = () => reject(new Error('IndexedDB 升级被其他页面阻塞'));
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class WebPlatform implements PaperlogPlatform {
  readonly kind: 'web' | 'tauri';

  private databasePromise: Promise<IDBDatabase> | null = null;
  private session: Session | null = null;
  private vaultKey: Uint8Array | null = null;
  private readonly listeners = new Set<() => void>();
  private readonly networkListeners = new Set<(state: NetworkState) => void>();
  private network: NetworkState = {
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    pending: 0,
    syncing: false,
    lastError: null,
  };
  private syncPromise: Promise<LocalSnapshot> | null = null;
  private flushPromise: Promise<void> | null = null;
  private attachmentPromise: Promise<number> | null = null;
  private socket: WebSocket | null = null;
  private pollTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private realtimeActive = false;
  private readonly objectUrls = new Map<string, string>();

  constructor(kind: 'web' | 'tauri' = 'web') {
    this.kind = kind;
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.setNetwork({ online: true, lastError: null });
        this.configureRealtime();
        void this.sync().catch(() => undefined);
      });
      window.addEventListener('offline', () => {
        this.setNetwork({ online: false });
        this.configureRealtime();
      });
      window.addEventListener('resize', () => this.configureRealtime());
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && !this.isWide()) void this.poll();
      });
    }
  }

  protected database(): Promise<IDBDatabase> {
    this.databasePromise ??= openDatabase();
    return this.databasePromise;
  }

  protected async getDeviceKey(): Promise<CryptoKey> {
    const existing = await this.getMeta<CryptoKey>('deviceKey');
    if (existing) return existing;
    const key = await globalThis.crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await this.setMeta('deviceKey', key);
    return key;
  }

  private async getMeta<T>(key: string): Promise<T | null> {
    const database = await this.database();
    const transaction = database.transaction('meta', 'readonly');
    const record = await requestResult(transaction.objectStore('meta').get(key)) as MetaRecord<T> | undefined;
    await transactionDone(transaction);
    return record?.value ?? null;
  }

  private async setMeta<T>(key: string, value: T): Promise<void> {
    const database = await this.database();
    const transaction = database.transaction('meta', 'readwrite');
    transaction.objectStore('meta').put({ key, value } satisfies MetaRecord<T>);
    await transactionDone(transaction);
  }

  private setNetwork(patch: Partial<NetworkState>): void {
    this.network = { ...this.network, ...patch };
    const snapshot = { ...this.network };
    for (const listener of this.networkListeners) listener(snapshot);
  }

  private async pendingCount(): Promise<number> {
    if (!this.session) return 0;
    const database = await this.database();
    const transaction = database.transaction(['outbox', 'attachment_outbox'], 'readonly');
    const entries = await requestResult(transaction.objectStore('outbox').getAll()) as OutboxItem[];
    const attachments = await requestResult(transaction.objectStore('attachment_outbox').getAll()) as AttachmentRecord[];
    await transactionDone(transaction);
    const userId = this.session.user.id;
    return entries.filter((item) => item.userId === userId).length
      + attachments.filter((item) => item.userId === userId).length;
  }

  private async refreshPending(): Promise<number> {
    const pending = await this.pendingCount();
    this.setNetwork({ pending });
    return pending;
  }

  private requireUnlocked(): { session: Session; key: Uint8Array } {
    if (!this.session || !this.vaultKey) throw new AuthError('请先登录并解锁日记');
    return { session: this.session, key: this.vaultKey };
  }

  private async request(path: string, init: RequestInit = {}, authenticated = true): Promise<Response> {
    const headers = new Headers(init.headers);
    const token = this.session?.token ?? localStorage.getItem(SESSION_KEY);
    if (authenticated && token) headers.set('Authorization', `Bearer ${token}`);
    let response: Response;
    try {
      response = await fetch(`${API_PREFIX}${path}`, { ...init, headers });
    } catch (error) {
      this.setNetwork({ online: false, lastError: errorMessage(error) });
      throw error;
    }
    this.setNetwork({ online: true });
    if (response.status === 401) {
      localStorage.removeItem(SESSION_KEY);
      this.session = null;
      this.vaultKey = null;
      this.closeConnections();
      throw new AuthError();
    }
    return response;
  }

  private async ensureOk(response: Response): Promise<void> {
    if (response.ok) return;
    let payload: { error?: string; message?: string } = {};
    try {
      payload = await response.json() as { error?: string; message?: string };
    } catch {
      // 非 JSON 错误响应仍按 HTTP 状态处理。
    }
    throw new ApiError(response.status, payload.error ?? `HTTP_${response.status}`, payload.message);
  }

  private async json<T>(response: Response): Promise<T> {
    await this.ensureOk(response);
    return response.json() as Promise<T>;
  }

  private async establishSession(session: Session, key: Uint8Array): Promise<Session> {
    this.session = session;
    this.vaultKey = key;
    localStorage.setItem(SESSION_KEY, session.token);
    try {
      const deviceKey = await this.getDeviceKey();
      const envelope = await wrapDeviceVaultKey(key, deviceKey);
      localStorage.setItem(DEVICE_KEY, JSON.stringify(envelope));
    } catch (error) {
      this.setNetwork({ lastError: `设备密钥不可用，下次请使用密码解锁：${errorMessage(error)}` });
    }
    await this.refreshPending();
    if (this.realtimeActive) this.configureRealtime();
    return session;
  }

  async restore(): Promise<Session | null> {
    const token = localStorage.getItem(SESSION_KEY);
    if (!token) return null;
    const response = await this.request('/auth/me');
    const data = await this.json<{ user: Session['user']; vault: VaultEnrollment }>(response);
    const rawEnvelope = localStorage.getItem(DEVICE_KEY);
    if (!rawEnvelope) {
      localStorage.removeItem(SESSION_KEY);
      return null;
    }
    const deviceKey = await this.getDeviceKey();
    const key = await unwrapDeviceVaultKey(JSON.parse(rawEnvelope) as { nonce: string; wrapped: string }, deviceKey);
    return this.establishSession({ token, user: data.user, vault: data.vault }, key);
  }

  async register(email: string, password: string): Promise<Session> {
    const recoveryCode = generateRecoveryCode();
    const enrollment = await createEnrollment(password, recoveryCode);
    const response = await this.request('/auth/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, enrollment }),
    }, false);
    const data = await this.json<AuthResponse>(response);
    const key = await unlockWithPassword(data.vault, password);
    return this.establishSession({ ...data, recoveryCode }, key);
  }

  async login(email: string, password: string): Promise<Session> {
    const response = await this.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }, false);
    const data = await this.json<AuthResponse>(response);
    const key = await unlockWithPassword(data.vault, password);
    return this.establishSession(data, key);
  }

  async recover(email: string, password: string, recoveryCode: string): Promise<Session> {
    const response = await this.request('/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    }, false);
    const data = await this.json<AuthResponse>(response);
    const key = await unlockWithRecoveryCode(data.vault, recoveryCode);
    return this.establishSession(data, key);
  }

  async logout(): Promise<void> {
    try {
      if (this.session?.token) {
        const response = await this.request('/auth/logout', { method: 'POST' });
        if (response.status !== 204) await this.ensureOk(response);
      }
    } catch (error) {
      this.setNetwork({ lastError: errorMessage(error) });
    } finally {
      localStorage.removeItem(SESSION_KEY);
      this.session = null;
      this.vaultKey = null;
      this.closeConnections();
      for (const url of this.objectUrls.values()) URL.revokeObjectURL(url);
      this.objectUrls.clear();
      this.setNetwork({ pending: 0, syncing: false });
    }
  }

  private async decryptRecord(record: StoredEntry): Promise<DiaryEntry> {
    const { key } = this.requireUnlocked();
    return decryptEntry(record.ciphertext, record.nonce, key);
  }

  async loadEntries(): Promise<LocalSnapshot> {
    if (!this.session || !this.vaultKey) return { entries: [], versions: {}, pending: 0 };
    const database = await this.database();
    const transaction = database.transaction('entries', 'readonly');
    const records = await requestResult(transaction.objectStore('entries').getAll()) as StoredEntry[];
    await transactionDone(transaction);
    const owned = records.filter((record) => record.userId === this.session!.user.id);
    const entries = await Promise.all(owned.map((record) => this.decryptRecord(record)));
    entries.sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt.localeCompare(a.updatedAt));
    const versions = Object.fromEntries(owned.map((record) => [record.id, record.version]));
    return { entries, versions, pending: await this.refreshPending() };
  }

  async saveEntry(entry: DiaryEntry, baseVersion: number): Promise<SaveOutcome> {
    const { session, key } = this.requireUnlocked();
    if (!Number.isSafeInteger(baseVersion) || baseVersion < 0) throw new Error('baseVersion 必须是非负整数');
    assertDoc(entry.doc);
    const encrypted = await encryptEntry(entry, key);
    const changeId = globalThis.crypto.randomUUID();
    const record: StoredEntry = {
      id: entry.id,
      userId: session.user.id,
      version: baseVersion,
      change_id: changeId,
      ciphertext: encrypted.ciphertext,
      nonce: encrypted.nonce,
      deleted: entry.deleted,
      client_updated_at: entry.updatedAt,
      server_seq: 0,
    };
    const outbox: OutboxItem = {
      id: entry.id,
      userId: session.user.id,
      base_version: baseVersion,
      change_id: changeId,
      client_id: entry.id,
      ciphertext: encrypted.ciphertext,
      nonce: encrypted.nonce,
      deleted: entry.deleted,
      client_updated_at: entry.updatedAt,
    };

    const database = await this.database();
    const transaction = database.transaction(['entries', 'outbox'], 'readwrite');
    const outboxStore = transaction.objectStore('outbox');
    const previous = await requestResult(outboxStore.index('by_entry').get(entry.id)) as OutboxItem | undefined;
    if (previous) outboxStore.delete(previous.change_id);
    transaction.objectStore('entries').put(record);
    outboxStore.put(outbox);
    await transactionDone(transaction);
    const pending = await this.refreshPending();
    this.queueFlush();
    return { entry, version: baseVersion, synced: false, conflictMerged: false, pending };
  }

  async deleteEntry(id: string, baseVersion: number): Promise<SaveOutcome> {
    const { session } = this.requireUnlocked();
    const database = await this.database();
    const transaction = database.transaction('entries', 'readonly');
    const record = await requestResult(transaction.objectStore('entries').get(id)) as StoredEntry | undefined;
    await transactionDone(transaction);
    if (!record || record.userId !== session.user.id) throw new Error('找不到要删除的本地日记');
    const entry = await this.decryptRecord(record);
    return this.saveEntry({ ...entry, deleted: true, updatedAt: new Date().toISOString() }, baseVersion);
  }

  private queueFlush(): void {
    if (!this.network.online || !this.session) return;
    void this.flushOutbox()
      .then(() => {
        this.setNetwork({ lastError: null });
        this.notifyEntries();
      })
      .catch((error: unknown) => this.setNetwork({ lastError: errorMessage(error) }));
  }

  private flushOutbox(): Promise<void> {
    if (this.flushPromise) return this.flushPromise;
    this.flushPromise = this.flushOutboxInner().finally(() => {
      this.flushPromise = null;
    });
    return this.flushPromise;
  }

  private async flushOutboxInner(): Promise<void> {
    if (!this.session || !this.network.online) return;
    // 循环推送：推送过程中用户可能又改了同一条日记（outbox 里会写入新的 change_id），
    // 单次快照会把那条新版本漏掉，导致它永远留在 outbox 里、服务端停在旧版本。
    for (let round = 0; round < 20; round += 1) {
      const database = await this.database();
      const transaction = database.transaction('outbox', 'readonly');
      const records = await requestResult(transaction.objectStore('outbox').getAll()) as OutboxItem[];
      await transactionDone(transaction);
      const owned = records
        .filter((record) => record.userId === this.session!.user.id)
        .sort((a, b) => a.client_updated_at.localeCompare(b.client_updated_at));
      if (owned.length === 0) break;
      for (const record of owned) await this.pushOutbox(record.change_id);
      // 本轮推送后 outbox 仍非空，说明期间又写入了新版本，继续下一轮。
      const check = await this.database();
      const checkTransaction = check.transaction('outbox', 'readonly');
      const left = await requestResult(checkTransaction.objectStore('outbox').count()) as number;
      await transactionDone(checkTransaction);
      if (left === 0) break;
    }
    await this.refreshPending();
  }

  private async pushOutbox(changeId: string): Promise<void> {
    const database = await this.database();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const readTransaction = database.transaction('outbox', 'readonly');
      const item = await requestResult(readTransaction.objectStore('outbox').get(changeId)) as OutboxItem | undefined;
      await transactionDone(readTransaction);
      if (!item || item.userId !== this.session?.user.id) return;

      const response = await this.request(`/entries/${encodeURIComponent(item.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base_version: item.base_version,
          change_id: item.change_id,
          client_id: item.client_id,
          ciphertext: item.ciphertext,
          nonce: item.nonce,
          deleted: item.deleted,
          client_updated_at: item.client_updated_at,
        }),
      });
      if (response.ok) {
        const payload = await this.json<{ entry: EncryptedEntry }>(response);
        await this.acceptPush(item.change_id, payload.entry);
        return;
      }
      if (response.status !== 409) {
        await this.ensureOk(response);
        return;
      }
      const conflict = await response.json() as { error?: string; current?: EncryptedEntry };
      if (conflict.error !== 'VERSION_CONFLICT' || !conflict.current) {
        throw new ApiError(409, conflict.error ?? 'VERSION_CONFLICT');
      }
      const nextChangeId = await this.resolveConflict(item, conflict.current);
      if (!nextChangeId) return;
      changeId = nextChangeId;
    }
  }

  private async acceptPush(changeId: string, remote: EncryptedEntry): Promise<void> {
    const { session } = this.requireUnlocked();
    const stored: StoredEntry = { ...remote, userId: session.user.id };
    const database = await this.database();
    const transaction = database.transaction(['entries', 'ancestors', 'outbox'], 'readwrite');
    transaction.objectStore('ancestors').put(stored);
    const outboxStore = transaction.objectStore('outbox');
    const current = await requestResult(outboxStore.index('by_entry').get(remote.id)) as OutboxItem | undefined;
    if (!current || current.change_id === changeId) {
      if (current) outboxStore.delete(current.change_id);
      transaction.objectStore('entries').put(stored);
    }
    await transactionDone(transaction);
  }

  private async resolveConflict(item: OutboxItem, remote: EncryptedEntry): Promise<string | null> {
    const { session, key } = this.requireUnlocked();
    const database = await this.database();
    const readTransaction = database.transaction('ancestors', 'readonly');
    const ancestor = await requestResult(readTransaction.objectStore('ancestors').get(item.id)) as StoredEntry | undefined;
    await transactionDone(readTransaction);
    const local = await decryptEntry(item.ciphertext, item.nonce, key);
    const remoteEntry = await decryptEntry(remote.ciphertext, remote.nonce, key);
    const base = ancestor ? await decryptEntry(ancestor.ciphertext, ancestor.nonce, key) : local;
    const merged = mergeEntries(base, local, remoteEntry);
    const encrypted = await encryptEntry(merged, key);
    const nextChangeId = globalThis.crypto.randomUUID();
    const storedRemote: StoredEntry = { ...remote, userId: session.user.id };
    const storedLocal: StoredEntry = {
      ...storedRemote,
      change_id: nextChangeId,
      ciphertext: encrypted.ciphertext,
      nonce: encrypted.nonce,
      deleted: merged.deleted,
      client_updated_at: merged.updatedAt,
    };
    const nextOutbox: OutboxItem = {
      id: merged.id,
      userId: session.user.id,
      base_version: remote.version,
      change_id: nextChangeId,
      client_id: merged.id,
      ciphertext: encrypted.ciphertext,
      nonce: encrypted.nonce,
      deleted: merged.deleted,
      client_updated_at: merged.updatedAt,
    };

    const transaction = database.transaction(['entries', 'ancestors', 'outbox'], 'readwrite');
    const outboxStore = transaction.objectStore('outbox');
    const current = await requestResult(outboxStore.index('by_entry').get(item.id)) as OutboxItem | undefined;
    if (!current || current.change_id !== item.change_id) {
      await transactionDone(transaction);
      return null;
    }
    outboxStore.delete(item.change_id);
    outboxStore.put(nextOutbox);
    transaction.objectStore('entries').put(storedLocal);
    transaction.objectStore('ancestors').put(storedRemote);
    await transactionDone(transaction);
    return nextChangeId;
  }

  sync(): Promise<LocalSnapshot> {
    if (this.syncPromise) return this.syncPromise;
    this.setNetwork({ syncing: true });
    this.syncPromise = this.performSync()
      .catch(async (error: unknown) => {
        this.setNetwork({ lastError: errorMessage(error) });
        if (error instanceof AuthError) throw error;
        return this.loadEntries();
      })
      .finally(async () => {
        this.setNetwork({ syncing: false });
        await this.refreshPending();
        this.syncPromise = null;
      });
    return this.syncPromise;
  }

  private async performSync(): Promise<LocalSnapshot> {
    const { session, key } = this.requireUnlocked();
    if (!this.network.online) return this.loadEntries();
    await this.flushOutbox();
    const cursor = await this.getMeta<number>(`cursor:${session.user.id}`) ?? 0;
    const response = await this.request(`/entries?since=${cursor}`);
    const payload = await this.json<{ server_time: number; changes: EncryptedEntry[] }>(response);
    const changes = [...payload.changes].sort((a, b) => a.server_seq - b.server_seq);
    const database = await this.database();
    const readTransaction = database.transaction(['entries', 'ancestors', 'outbox'], 'readonly');
    const currentEntries = await requestResult(readTransaction.objectStore('entries').getAll()) as StoredEntry[];
    const ancestors = await requestResult(readTransaction.objectStore('ancestors').getAll()) as StoredEntry[];
    const outboxItems = await requestResult(readTransaction.objectStore('outbox').getAll()) as OutboxItem[];
    await transactionDone(readTransaction);
    const entryMap = new Map(currentEntries.map((record) => [record.id, record]));
    const ancestorMap = new Map(ancestors.map((record) => [record.id, record]));
    const pendingMap = new Map(outboxItems.map((record) => [record.id, record]));
    const mergedRecords: StoredEntry[] = [];
    const mergedOutbox: OutboxItem[] = [];
    const remoteRecords: StoredEntry[] = [];
    let nextCursor = cursor;

    for (const remote of changes) {
      nextCursor = Math.max(nextCursor, remote.server_seq);
      const storedRemote: StoredEntry = { ...remote, userId: session.user.id };
      const pending = pendingMap.get(remote.id);
      const current = entryMap.get(remote.id);
      if (!pending || !current) {
        remoteRecords.push(storedRemote);
        continue;
      }
      // 若远端版本已不早于本地待推的那一次改动，说明服务端已经吸收了本地这次写入
      // （或本地内容已被远端覆盖），本地 pending 不需要再推一次。
      // 否则重新入 outbox 会与「服务端广播 → 客户端再同步」形成写-通知-再写的死循环，
      // 表现为 PUT 不断产生新版本、SQLite 写锁被压满、其他设备迟迟拉不到数据。
      if (remote.client_updated_at >= pending.client_updated_at) {
        remoteRecords.push(storedRemote);
        continue;
      }
      const local = await decryptEntry(current.ciphertext, current.nonce, key);
      const remoteEntry = await decryptEntry(remote.ciphertext, remote.nonce, key);
      const ancestor = ancestorMap.get(remote.id);
      const base = ancestor ? await decryptEntry(ancestor.ciphertext, ancestor.nonce, key) : local;
      const merged = mergeEntries(base, local, remoteEntry);
      const encrypted = await encryptEntry(merged, key);
      const nextChangeId = globalThis.crypto.randomUUID();
      mergedRecords.push({
        ...storedRemote,
        change_id: nextChangeId,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        deleted: merged.deleted,
        client_updated_at: merged.updatedAt,
      });
      mergedOutbox.push({
        id: merged.id,
        userId: session.user.id,
        base_version: remote.version,
        change_id: nextChangeId,
        client_id: merged.id,
        ciphertext: encrypted.ciphertext,
        nonce: encrypted.nonce,
        deleted: merged.deleted,
        client_updated_at: merged.updatedAt,
      });
    }

    const writeTransaction = database.transaction(['entries', 'ancestors', 'outbox', 'meta'], 'readwrite');
    for (const remote of remoteRecords) {
      writeTransaction.objectStore('entries').put(remote);
      writeTransaction.objectStore('ancestors').put(remote);
    }
    for (let index = 0; index < mergedRecords.length; index += 1) {
      const record = mergedRecords[index]!;
      const outbox = mergedOutbox[index]!;
      const previous = pendingMap.get(record.id);
      if (previous) writeTransaction.objectStore('outbox').delete(previous.change_id);
      writeTransaction.objectStore('entries').put(record);

      const remote = changes.find((item) => item.id === record.id)!;
      writeTransaction.objectStore('ancestors').put({ ...remote, userId: session.user.id });
      writeTransaction.objectStore('outbox').put(outbox);
    }
    writeTransaction.objectStore('meta').put({ key: `cursor:${session.user.id}`, value: nextCursor });
    await transactionDone(writeTransaction);
    await this.retryAttachments();
    this.setNetwork({ lastError: null });
    this.notifyEntries();
    return this.loadEntries();
  }

  async saveAttachment(file: Blob, mime: string, id = globalThis.crypto.randomUUID()): Promise<{ id: string; pending: boolean }> {
    const { session, key } = this.requireUnlocked();
    const plaintext = new Uint8Array(await file.arrayBuffer());
    const encrypted = await encryptAttachment(plaintext, key);
    const record: AttachmentRecord = {
      key: `${id}:false`,
      id,
      userId: session.user.id,
      thumb: false,
      ciphertext: new Blob([encrypted.ciphertext], { type: 'application/octet-stream' }),
      nonce: encrypted.nonce,
      mime,
      size: plaintext.byteLength,
      createdAt: new Date().toISOString(),
    };
    const database = await this.database();
    const transaction = database.transaction(['attachments', 'attachment_outbox'], 'readwrite');
    transaction.objectStore('attachments').put(record);
    transaction.objectStore('attachment_outbox').put(record);
    await transactionDone(transaction);
    await this.refreshPending();
    if (this.network.online) {
      void this.retryAttachments().catch((error: unknown) => this.setNetwork({ lastError: errorMessage(error) }));
    }
    return { id, pending: true };
  }

  async getAttachmentUrl(id: string, thumb = false): Promise<string> {
    const { session, key } = this.requireUnlocked();
    const cacheKey = `${id}:${thumb}`;
    const existingUrl = this.objectUrls.get(cacheKey);
    if (existingUrl) return existingUrl;
    const database = await this.database();
    const readTransaction = database.transaction('attachments', 'readonly');
    let record = await requestResult(readTransaction.objectStore('attachments').get(cacheKey)) as AttachmentRecord | undefined;
    await transactionDone(readTransaction);

    if (!record || record.userId !== session.user.id) {
      const response = await this.request(`/attachments/${encodeURIComponent(id)}?thumb=${thumb}`);
      await this.ensureOk(response);
      const nonce = response.headers.get('X-Paperlog-Nonce');
      const mime = response.headers.get('X-Paperlog-Mime') ?? 'application/octet-stream';
      if (!nonce) throw new Error('附件响应缺少 nonce');
      const ciphertext = new Blob([await response.arrayBuffer()], { type: 'application/octet-stream' });
      record = {
        key: cacheKey,
        id,
        userId: session.user.id,
        thumb,
        ciphertext,
        nonce,
        mime,
        size: ciphertext.size,
        createdAt: new Date().toISOString(),
      };
      const writeTransaction = database.transaction('attachments', 'readwrite');
      writeTransaction.objectStore('attachments').put(record);
      await transactionDone(writeTransaction);
    }

    const ciphertext = new Uint8Array(await record.ciphertext.arrayBuffer());
    const plaintext = await decryptAttachment(ciphertext, record.nonce, key);
    const url = URL.createObjectURL(new Blob([plaintext], { type: record.mime }));
    this.objectUrls.set(cacheKey, url);
    return url;
  }

  retryAttachments(): Promise<number> {
    if (this.attachmentPromise) return this.attachmentPromise;
    this.attachmentPromise = this.retryAttachmentsInner().finally(() => {
      this.attachmentPromise = null;
    });
    return this.attachmentPromise;
  }

  private async retryAttachmentsInner(): Promise<number> {
    if (!this.session || !this.network.online) return 0;
    const database = await this.database();
    const transaction = database.transaction('attachment_outbox', 'readonly');
    const records = await requestResult(transaction.objectStore('attachment_outbox').getAll()) as AttachmentRecord[];
    await transactionDone(transaction);
    let completed = 0;
    for (const record of records.filter((item) => item.userId === this.session!.user.id)) {
      try {
        const response = await this.request(`/attachments/${encodeURIComponent(record.id)}?thumb=${record.thumb}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Paperlog-Nonce': record.nonce,
            'X-Paperlog-Mime': record.mime,
          },
          body: record.ciphertext,
        });
        await this.ensureOk(response);
        const deleteTransaction = database.transaction('attachment_outbox', 'readwrite');
        deleteTransaction.objectStore('attachment_outbox').delete(record.key);
        await transactionDone(deleteTransaction);
        completed += 1;
      } catch (error) {
        this.setNetwork({ lastError: errorMessage(error) });
        if (error instanceof AuthError) throw error;
        break;
      }
    }
    await this.refreshPending();
    return completed;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    this.realtimeActive = true;
    this.configureRealtime();
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) {
        this.realtimeActive = false;
        this.closeConnections();
      }
    };
  }

  onNetwork(listener: (state: NetworkState) => void): () => void {
    this.networkListeners.add(listener);
    listener({ ...this.network });
    return () => this.networkListeners.delete(listener);
  }

  private notifyEntries(): void {
    for (const listener of this.listeners) listener();
  }

  private isWide(): boolean {
    return typeof window !== 'undefined' && window.matchMedia('(min-width: 900px)').matches;
  }

  private closeConnections(): void {
    if (this.socket) {
      this.socket.onclose = null;
      this.socket.close();
      this.socket = null;
    }
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private configureRealtime(): void {
    if (typeof window === 'undefined') return;
    this.closeConnections();
    if (!this.realtimeActive || !this.session || !this.network.online) return;
    if (this.isWide()) {
      const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${protocol}//${location.host}/api/ws?token=${encodeURIComponent(this.session.token)}`);
      this.socket = socket;
      socket.onmessage = () => this.notifyEntries();
      socket.onerror = () => socket.close();
      socket.onclose = () => {
        if (this.socket === socket) this.socket = null;
        if (this.realtimeActive && this.session && this.network.online && this.isWide()) {
          this.reconnectTimer = window.setTimeout(() => this.configureRealtime(), 3000);
        }
      };
    } else {
      this.pollTimer = window.setInterval(() => void this.poll(), 15_000);
    }
  }

  private async poll(): Promise<void> {
    if (!this.session || !this.network.online || document.hidden) return;
    try {
      await this.sync();
      this.notifyEntries();
    } catch {
      // sync 已更新 NetworkState，轮询保持静默。
    }
  }
}

export function createWebPlatform(): PaperlogPlatform {
  return new WebPlatform();
}