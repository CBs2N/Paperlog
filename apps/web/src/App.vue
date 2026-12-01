<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import AppSidebar from './components/AppSidebar.vue';
import BottomNav from './components/BottomNav.vue';
import ToastHost from './components/ToastHost.vue';
import Icon from './components/Icon.vue';
import { useAuthStore } from './stores/auth';
import { useEntriesStore } from './stores/entries';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const entries = useEntriesStore();
const narrow = ref(window.innerWidth < 900);

const isLogin = computed(() => route.name === 'login');
const errorMessage = computed(() => entries.network.lastError || entries.lastError);
const syncText = computed(() => {
  if (entries.network.syncing) return '正在同步…';
  if (!entries.network.online) return '离线，更改会保存在本机';
  if (entries.network.pending > 0) return `${entries.network.pending} 项待同步`;
  return '已同步';
});
const showOffline = computed(() => !entries.network.online || entries.network.pending > 0);

function onResize(): void {
  narrow.value = window.innerWidth < 900;
}

async function focusSearch(): Promise<void> {
  if (route.name !== 'search') await router.push('/search');
  await nextTick();
  document.querySelector<HTMLInputElement>('[data-testid="search-input"]')?.focus();
}

function onKeydown(event: KeyboardEvent): void {
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  if (key === 's' && !isLogin.value) {
    event.preventDefault();
    window.dispatchEvent(new Event('paperlog:save'));
  } else if (key === 'k' && !isLogin.value) {
    event.preventDefault();
    void focusSearch();
  }
}

watch(
  () => auth.user,
  async (user) => {
    await entries.hydrate();
    if (user && route.name === 'login') await router.replace('/');
    if (!user && route.meta.requiresAuth) await router.replace('/login');
  },
);

onMounted(() => {
  window.addEventListener('resize', onResize);
  document.addEventListener('keydown', onKeydown);
});
onUnmounted(() => {
  window.removeEventListener('resize', onResize);
  document.removeEventListener('keydown', onKeydown);
});
</script>

<template>
  <div class="app" :class="{ 'app--narrow': narrow, 'app--auth': isLogin, 'app--entry': route.name === 'entry' }">
    <AppSidebar v-if="!narrow && !isLogin" class="app__sidebar" />

    <main class="app__main">
      <template v-if="!isLogin">
        <div v-if="showOffline" class="app__offline" data-testid="offline-banner">
          <Icon name="clock" :size="14" />
          <span>{{ syncText }}</span>
        </div>
        <div v-if="errorMessage" class="app__error" data-testid="error-state" role="alert">
          <span>{{ errorMessage }}</span>
          <button type="button" class="btn" data-testid="attachment-retry" @click="entries.syncNow">重试同步</button>
        </div>
        <div class="app__sync" data-testid="sync-status" aria-live="polite">
          <span class="app__sync-dot" :class="{ 'app__sync-dot--pending': showOffline }" />
          {{ syncText }}
        </div>
      </template>

      <div class="app__route">
        <router-view v-slot="{ Component }">
          <transition name="fade" mode="out-in">
            <component :is="Component" />
          </transition>
        </router-view>
      </div>
    </main>

    <BottomNav v-if="narrow && !isLogin" />
    <ToastHost />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}

.app__sidebar {
  flex: none;
}

.app__main {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.app__route {
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

.app__offline,
.app__error {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-height: 36px;
  padding: 6px var(--space-4);
  font-size: 13px;
}

.app__offline {
  background: var(--surface-3);
  color: var(--text-2);
}

.app__error {
  justify-content: space-between;
  background: var(--danger);
  color: var(--accent-contrast);
}

.app__error .btn {
  min-height: 28px;
  padding: 2px 10px;
  color: inherit;
  border-color: currentColor;
  background: transparent;
}

.app__sync {
  position: absolute;
  right: var(--space-3);
  bottom: var(--space-2);
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: var(--radius-full);
  background: var(--surface);
  color: var(--text-3);
  font-size: 10px;
  pointer-events: none;
}

.app__sync-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--success);
}

.app__sync-dot--pending {
  background: var(--accent);
}

.app--auth .app__route {
  overflow-y: auto;
}

@media (max-width: 899px) {
  .app__main {
    padding-bottom: calc(var(--nav-h) + env(safe-area-inset-bottom, 0px));
  }

  .app--auth .app__main,
  .app--entry .app__main {
    padding-bottom: 0;
  }

  .app__route {
    overflow-y: auto;
  }

  .app__sync {
    bottom: var(--space-1);
  }

  .app__error {
    align-items: flex-start;
    font-size: 12px;
  }
}
</style>
