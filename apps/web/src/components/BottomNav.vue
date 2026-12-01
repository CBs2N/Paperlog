<script setup lang="ts">
import { ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import Icon from './Icon.vue';
import { useEntriesStore } from '@/stores/entries';
import { useUiStore } from '@/stores/ui';

const entries = useEntriesStore();
const ui = useUiStore();
const router = useRouter();
const creating = ref(false);
const items = [
  { to: '/', label: '日记', icon: 'book' as const },
  { to: '/search', label: '搜索', icon: 'search' as const },
  { to: '/calendar', label: '日历', icon: 'calendar' as const },
  { to: '/stats', label: '统计', icon: 'chart' as const },
  { to: '/settings', label: '设置', icon: 'settings' as const },
];

async function newEntry(): Promise<void> {
  if (creating.value) return;
  creating.value = true;
  try {
    const id = await entries.createEntry();
    ui.setMobileEditorOpen(true);
    await router.push(`/entry/${id}?edit=1`);
  } finally {
    creating.value = false;
  }
}
</script>

<template>
  <nav class="bottom-nav" aria-label="移动导航">
    <RouterLink to="/" class="bottom-nav__item" active-class="bottom-nav__item--on">
      <Icon name="book" :size="19" /><span>日记</span>
    </RouterLink>
    <RouterLink to="/search" class="bottom-nav__item" active-class="bottom-nav__item--on">
      <Icon name="search" :size="19" /><span>搜索</span>
    </RouterLink>
    <button type="button" class="bottom-nav__item bottom-nav__new" data-testid="new-entry" :disabled="creating" @click="newEntry">
      <Icon name="plus" :size="20" /><span>{{ creating ? '创建中' : '写一篇' }}</span>
    </button>
    <RouterLink
      v-for="item in items.slice(2)"
      :key="item.to"
      :to="item.to"
      class="bottom-nav__item"
      active-class="bottom-nav__item--on"
    >
      <Icon :name="item.icon" :size="19" /><span>{{ item.label }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
.bottom-nav {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 50;
  display: flex;
  height: calc(var(--nav-h) + env(safe-area-inset-bottom, 0px));
  padding-bottom: env(safe-area-inset-bottom, 0px);
  border-top: 1px solid var(--border);
  background: var(--surface);
}
.bottom-nav__item {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 44px;
  gap: 2px;
  color: var(--text-3);
  font-size: 10px;
}
.bottom-nav__item--on { color: var(--accent); }
.bottom-nav__new { color: var(--accent); }
.bottom-nav__new:disabled { opacity: 0.5; }
</style>
