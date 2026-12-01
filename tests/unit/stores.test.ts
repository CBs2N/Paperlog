// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useAuthStore } from '@/stores/auth';
import { useEntriesStore } from '@/stores/entries';
import type { DiaryEntry } from '@/core/types';

const h = vi.hoisted(() => {
  const session: { current: any } = { current: null };
  const entries: { current: DiaryEntry[] } = { current: [] };
  const flags = { failSave: false, staleSnapshot: false };
  const network = { online: true, pending: 0, syncing: false, lastError: null as string | null };
  const platform = {
    kind: 'web' as const,
    restore: async () => session.current,
    register: async (email: string) => {
      session.current = {
        token: 'token-1',
        user: { id: 'user-1', email },
        vault: {
          kdf_salt: 'AA==',
          kdf_iterations: 310000,
          password_wrapped_key: 'AA==',
          recovery_salt: 'AA==',
          recovery_wrapped_key: 'AA==',
        },
        recoveryCode: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH',
      };
      return session.current;
    },
    login: async (email: string) => {
      session.current = {
        token: 'token-1',
        user: { id: 'user-1', email },
        vault: session.current?.vault ?? {
          kdf_salt: 'AA==',
          kdf_iterations: 310000,
          password_wrapped_key: 'AA==',
          recovery_salt: 'AA==',
          recovery_wrapped_key: 'AA==',
        },
      };
      return session.current;
    },
    recover: async () => session.current,
    logout: async () => {
      session.current = null;
    },
    loadEntries: async () => ({ entries: [...entries.current], versions: {}, pending: 0 }),
    saveEntry: async (entry: DiaryEntry, baseVersion: number) => {
      if (flags.failSave) throw new Error('模拟平台故障');
      const index = entries.current.findIndex((item) => item.id === entry.id);
      if (index >= 0) entries.current[index] = entry;
      else entries.current.push(entry);
      // staleSnapshot 模拟「迟到的保存回执」：回执里带的是保存那一刻之前的旧快照。
      if (flags.staleSnapshot) {
        return { entry: { ...entry, title: '' }, version: baseVersion + 1, synced: true, conflictMerged: false, pending: 0 };
      }
      return { entry, version: baseVersion + 1, synced: true, conflictMerged: false, pending: 0 };
    },
    deleteEntry: async (id: string, baseVersion: number) => {
      const target = entries.current.find((item) => item.id === id);
      const entry = { ...target!, deleted: true };
      return { entry, version: baseVersion + 1, synced: true, conflictMerged: false, pending: 0 };
    },
    sync: async () => ({ entries: [...entries.current], versions: {}, pending: 0 }),
    subscribe: () => () => {},
    onNetwork: () => () => {},
    saveAttachment: async () => ({ id: 'att-1', pending: false }),
    getAttachmentUrl: async () => 'blob:mock',
    retryAttachments: async () => 0,
  };
  return { session, entries, flags, network, platform };
});

vi.mock('@/platform', () => ({ createPlatform: async () => h.platform }));

beforeEach(() => {
  setActivePinia(createPinia());
  h.session.current = null;
  h.entries.current = [];
  h.flags.failSave = false;
  h.flags.staleSnapshot = false;
  localStorage.clear();
});

describe('C-STORE@1 useAuthStore', () => {
  it('注册后建立会话并展示一次性恢复码', async () => {
    const auth = useAuthStore();
    await auth.register('writer@paperlog.test', 'correct horse battery staple');
    expect(auth.user?.email).toBe('writer@paperlog.test');
    expect(auth.recoveryCode).toBe('AAAA-BBBB-CCCC-DDDD-EEEE-FFFF-GGGG-HHHH');
    expect(auth.error).toBeNull();
  });

  it('restore 恢复会话，logout 清理账号', async () => {
    const auth = useAuthStore();
    await auth.register('writer@paperlog.test', 'pw-12345678');
    await auth.logout();
    expect(auth.user).toBeNull();
    h.session.current = { token: 'token-1', user: { id: 'user-1', email: 'writer@paperlog.test' }, vault: {} };
    await auth.restore();
    expect(auth.user?.email).toBe('writer@paperlog.test');
  });
});

describe('C-STORE@1 useEntriesStore', () => {
  it('未登录 hydrate 为空', async () => {
    const store = useEntriesStore();
    await store.hydrate();
    expect(store.entries).toEqual([]);
    expect(store.visibleSorted).toEqual([]);
  });

  it('createEntry 使用 UUID、本地日期与 UTC 时间戳', async () => {
    await useAuthStore().register('writer@paperlog.test', 'pw-12345678');
    const store = useEntriesStore();
    await store.hydrate();
    const id = await store.createEntry({ title: '第一篇' });
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    const entry = store.entries.find((item) => item.id === id)!;
    expect(entry.title).toBe('第一篇');
    expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(entry.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(entry.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/);
    expect(entry.deleted).toBe(false);
  });

  it('updateEntry 修改标题，convertEntryMode 切换编辑模式', async () => {
    await useAuthStore().register('writer@paperlog.test', 'pw-12345678');
    const store = useEntriesStore();
    await store.hydrate();
    const id = await store.createEntry({ title: '原始' });
    await store.updateEntry(id, { title: '更新后' });
    expect(store.entries.find((item) => item.id === id)?.title).toBe('更新后');
    await store.convertEntryMode(id, 'richtext');
    expect(store.entries.find((item) => item.id === id)?.edit_mode).toBe('richtext');
  });

  it('平台错误写入 lastError，本地状态不回滚', async () => {
    await useAuthStore().register('writer@paperlog.test', 'pw-12345678');
    const store = useEntriesStore();
    await store.hydrate();
    const id = await store.createEntry({ title: '保留我' });
    h.flags.failSave = true;
    await store.updateEntry(id, { title: '离线修改' }).catch(() => {});
    expect(store.lastError).toBeTruthy();
    expect(store.entries.find((item) => item.id === id)?.title).toBe('离线修改');
  });

  it('迟到的保存回执不会把内存里更新后的标题回退掉', async () => {
    await useAuthStore().register('writer@paperlog.test', 'pw-12345678');
    const store = useEntriesStore();
    await store.hydrate();
    // 新建日记时标题是空的；随后用户补上标题并保存。
    const id = await store.createEntry({ title: '' });
    // 迟到的回执带着旧快照回来，不能覆盖内存中已经更新过的内容。
    h.flags.staleSnapshot = true;
    await store.updateEntry(id, { title: '刚输入的标题' });
    expect(store.entries.find((item) => item.id === id)?.title).toBe('刚输入的标题');
  });

  it('删除后 activeId 指向下一篇或 null', async () => {
    await useAuthStore().register('writer@paperlog.test', 'pw-12345678');
    const store = useEntriesStore();
    await store.hydrate();
    const first = await store.createEntry({ title: '一' });
    const second = await store.createEntry({ title: '二' });
    store.setActive(first);
    await store.removeEntry(first);
    expect([second, null]).toContain(store.activeId);
    await store.removeEntry(second);
    expect(store.activeId).toBeNull();
  });
});