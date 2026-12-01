import { createRouter, createWebHashHistory } from 'vue-router';
import AuthView from '@/views/AuthView.vue';
import JournalView from '@/views/JournalView.vue';
import EntryView from '@/views/EntryView.vue';
import SearchView from '@/views/SearchView.vue';
import CalendarView from '@/views/CalendarView.vue';
import StatsView from '@/views/StatsView.vue';
import SettingsView from '@/views/SettingsView.vue';
import NotFoundView from '@/views/NotFoundView.vue';
import { useAuthStore } from '@/stores/auth';

const routes = [
  { path: '/login', name: 'login', component: AuthView, meta: { title: '登录' } },
  { path: '/', name: 'journal', component: JournalView, meta: { title: '日记', requiresAuth: true } },
  { path: '/entry/:id', name: 'entry', component: EntryView, meta: { title: '阅读日记', requiresAuth: true } },
  { path: '/search', name: 'search', component: SearchView, meta: { title: '搜索', requiresAuth: true } },
  { path: '/calendar', name: 'calendar', component: CalendarView, meta: { title: '日历', requiresAuth: true } },
  { path: '/stats', name: 'stats', component: StatsView, meta: { title: '统计', requiresAuth: true } },
  { path: '/settings', name: 'settings', component: SettingsView, meta: { title: '设置', requiresAuth: true } },
  { path: '/:pathMatch(.*)*', name: 'not-found', component: NotFoundView, meta: { title: '未找到', requiresAuth: true } },
];

export const router = createRouter({
  history: createWebHashHistory(),
  routes,
  scrollBehavior: () => ({ top: 0 }),
});

router.beforeEach((to) => {
  const auth = useAuthStore();
  if (!auth.ready) return true;
  if (to.meta.requiresAuth && !auth.user) {
    return { name: 'login', query: { redirect: to.fullPath } };
  }
  if (to.name === 'login' && auth.user) return { name: 'journal' };
  return true;
});

router.afterEach((to) => {
  document.title = to.meta.title ? `${to.meta.title as string} · 纸间 Paperlog` : '纸间 Paperlog';
});
