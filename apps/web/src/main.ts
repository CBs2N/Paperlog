import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { router } from './router';
import { useAuthStore } from './stores/auth';
import { useUiStore } from './stores/ui';
import { useEntriesStore } from './stores/entries';

import './styles/tokens.css';
import './styles/themes.css';
import './styles/base.css';

async function bootstrap(): Promise<void> {
  const app = createApp(App);
  const pinia = createPinia();
  app.use(pinia);
  app.use(router);

  const ui = useUiStore();
  const auth = useAuthStore();
  await ui.init();
  await auth.restore();
  await router.isReady();

  const current = router.currentRoute.value;
  if (!auth.user && current.meta.requiresAuth) {
    await router.replace({ name: 'login', query: { redirect: current.fullPath } });
  } else if (auth.user && current.name === 'login') {
    await router.replace('/');
  }

  if (auth.user) await useEntriesStore().hydrate();
  app.mount('#app');
}

void bootstrap();
