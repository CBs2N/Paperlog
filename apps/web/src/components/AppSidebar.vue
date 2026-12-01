<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import Icon from './Icon.vue';
import { THEMES, useUiStore } from '@/stores/ui';
import { useEntriesStore } from '@/stores/entries';
import { useAuthStore } from '@/stores/auth';

const ui = useUiStore();
const entries = useEntriesStore();
const auth = useAuthStore();
const router = useRouter();
const themeOpen = ref(false);
const creating = ref(false);
const root = ref<HTMLElement | null>(null);

const navItems = [
  { to: '/', label: '日记', icon: 'book' as const },
  { to: '/search', label: '搜索', icon: 'search' as const },
  { to: '/calendar', label: '日历', icon: 'calendar' as const },
  { to: '/stats', label: '统计', icon: 'chart' as const },
  { to: '/settings', label: '设置', icon: 'settings' as const },
];

function onDocClick(event: MouseEvent): void {
  if (themeOpen.value && root.value && !root.value.contains(event.target as Node)) {
    themeOpen.value = false;
  }
}

async function newEntry(): Promise<void> {
  if (creating.value) return;
  creating.value = true;
  try {
    await entries.createEntry();
    await router.push('/');
  } finally {
    creating.value = false;
  }
}

async function logout(): Promise<void> {
  await auth.logout();
  await router.replace('/login');
}

onMounted(() => document.addEventListener('click', onDocClick));
onUnmounted(() => document.removeEventListener('click', onDocClick));
</script>

<template>
  <aside ref="root" class="sidebar">
    <div class="sidebar__brand">
      <div class="sidebar__logo"><Icon name="pen" :size="18" /></div>
      <div class="sidebar__brand-text"><strong>纸间</strong><span>Paperlog</span></div>
    </div>

    <button class="sidebar__new" data-testid="new-entry" type="button" :disabled="creating" @click="newEntry">
      <Icon name="plus" :size="16" />
      {{ creating ? '创建中…' : '写一篇' }}
    </button>

    <nav class="sidebar__nav" aria-label="主导航">
      <RouterLink
        v-for="item in navItems"
        :key="item.to"
        :to="item.to"
        class="sidebar__nav-item"
        active-class="sidebar__nav-item--on"
      >
        <Icon :name="item.icon" :size="17" />
        {{ item.label }}
      </RouterLink>
    </nav>

    <div class="sidebar__section">
      <div class="sidebar__section-head"><span>标签</span><span>{{ entries.tags.length }}</span></div>
      <div v-if="entries.tags.length === 0" class="sidebar__empty">还没有标签</div>
      <button
        v-for="tag in entries.tags.slice(0, 16)"
        :key="tag.tag"
        type="button"
        class="sidebar__tag"
        :class="{ 'sidebar__tag--on': entries.filters.tag === tag.tag }"
        @click="entries.setFilters({ tag: entries.filters.tag === tag.tag ? null : tag.tag }); router.push('/')"
      >
        <span class="sidebar__tag-name">#{{ tag.tag }}</span>
        <span class="sidebar__tag-count">{{ tag.count }}</span>
      </button>
    </div>

    <div class="sidebar__foot">
      <button type="button" class="sidebar__theme" @click="themeOpen = !themeOpen">
        <Icon :name="ui.theme === 'paper' || ui.theme === 'moss' ? 'sun' : 'moon'" :size="16" />
        <span>{{ THEMES.find((item) => item.id === ui.theme)?.label ?? '主题' }}</span>
        <Icon name="chevronRight" :size="13" class="sidebar__theme-caret" />
      </button>
      <div v-if="themeOpen" class="sidebar__theme-pop">
        <button
          v-for="theme in THEMES"
          :key="theme.id"
          type="button"
          class="sidebar__theme-opt"
          @click="ui.setTheme(theme.id); themeOpen = false"
        >
          <span class="sidebar__theme-dot" :class="`dot--${theme.id}`" />
          <span><strong>{{ theme.label }}</strong><em>{{ theme.hint }}</em></span>
        </button>
      </div>
      <div class="sidebar__account">
        <span :title="auth.user?.email">{{ auth.user?.email }}</span>
        <button type="button" title="退出登录" data-testid="logout" :disabled="auth.busy" @click="logout">
          <Icon name="chevronRight" :size="15" />
          {{ auth.busy ? '退出中…' : '退出' }}
        </button>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.sidebar {
  position: relative;
  display: flex;
  flex-direction: column;
  width: var(--sidebar-w);
  height: 100%;
  padding: var(--space-4) var(--space-3);
  overflow-y: auto;
  border-right: 1px solid var(--border);
  background: var(--bg-deep);
}
.sidebar__brand { display: flex; align-items: center; gap: 10px; padding: 0 var(--space-2) var(--space-4); }
.sidebar__logo { display: grid; place-items: center; width: 34px; height: 34px; border-radius: 10px; background: var(--accent); color: var(--accent-contrast); }
.sidebar__brand-text { display: flex; flex-direction: column; line-height: 1.2; }
.sidebar__brand-text strong { font-family: var(--font-serif); font-size: 16px; letter-spacing: 0.06em; }
.sidebar__brand-text span { color: var(--text-3); font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; }
.sidebar__new { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 40px; margin-bottom: var(--space-4); border-radius: var(--radius-s); background: var(--accent); color: var(--accent-contrast); font-size: 14px; font-weight: 650; }
.sidebar__new:hover { background: var(--accent-strong); }
.sidebar__new:disabled { opacity: 0.6; }
.sidebar__nav { display: flex; flex-direction: column; gap: 2px; }
.sidebar__nav-item { display: flex; align-items: center; gap: 9px; min-height: 38px; padding: 8px 10px; border-radius: var(--radius-s); color: var(--text-2); font-size: 14px; font-weight: 550; }
.sidebar__nav-item:hover { background: var(--surface-2); color: var(--text); }
.sidebar__nav-item--on { background: var(--surface); color: var(--accent); box-shadow: var(--shadow-1); }
.sidebar__section { margin-top: var(--space-5); }
.sidebar__section-head { display: flex; justify-content: space-between; padding: 0 var(--space-2); margin-bottom: 6px; color: var(--text-3); font-size: 11px; font-weight: 700; letter-spacing: 0.1em; }
.sidebar__empty { padding: 0 var(--space-2); color: var(--text-3); font-size: 12px; }
.sidebar__tag { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 30px; padding: 5px 10px; border-radius: var(--radius-s); color: var(--text-2); font-size: 13px; text-align: left; }
.sidebar__tag:hover { background: var(--surface-2); }
.sidebar__tag--on { background: var(--accent-soft); color: var(--accent); }
.sidebar__tag-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sidebar__tag-count { color: var(--text-3); font-size: 11px; }
.sidebar__foot { margin-top: auto; padding-top: var(--space-4); }
.sidebar__theme { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 38px; padding: 8px 10px; border: 1px solid var(--border); border-radius: var(--radius-s); background: var(--surface); color: var(--text-2); font-size: 13px; }
.sidebar__theme-caret { margin-left: auto; }
.sidebar__theme-pop { position: absolute; right: var(--space-3); bottom: 98px; left: var(--space-3); z-index: 20; display: flex; flex-direction: column; padding: 6px; border: 1px solid var(--border); border-radius: var(--radius-m); background: var(--surface); box-shadow: var(--shadow-pop); }
.sidebar__theme-opt { display: flex; align-items: center; gap: 9px; padding: 7px 8px; border-radius: var(--radius-s); text-align: left; }
.sidebar__theme-opt:hover { background: var(--surface-2); }
.sidebar__theme-opt strong { display: block; font-size: 13px; }
.sidebar__theme-opt em { display: block; color: var(--text-3); font-size: 11px; font-style: normal; }
.sidebar__theme-dot { width: 18px; height: 18px; border: 1px solid var(--border-strong); border-radius: 50%; }
.dot--paper { background: linear-gradient(135deg, #fdfbf4 55%, #a45a2a 55%); }
.dot--ink { background: linear-gradient(135deg, #1c1f26 55%, #d9a25f 55%); }
.dot--moss { background: linear-gradient(135deg, #f8faf4 55%, #4f7a45 55%); }
.dot--dusk { background: linear-gradient(135deg, #221e2f 55%, #c98a5e 55%); }
.sidebar__account { display: flex; align-items: center; gap: 4px; margin-top: var(--space-2); color: var(--text-3); font-size: 11px; }
.sidebar__account > span { flex: 1; min-width: 0; padding-left: 4px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sidebar__account button { display: flex; align-items: center; gap: 2px; padding: 6px; color: var(--text-2); font-size: 11px; }
</style>
