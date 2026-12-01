import { defineStore } from 'pinia';
import { ref } from 'vue';
import { getPlatform } from './platform';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '账号操作失败，请稍后重试';
}

export const useAuthStore = defineStore('auth', () => {
  const user = ref<{ id: string; email: string } | null>(null);
  const ready = ref(false);
  const busy = ref(false);
  const error = ref<string | null>(null);
  const recoveryCode = ref<string | null>(null);

  async function restore(): Promise<void> {
    busy.value = true;
    error.value = null;
    try {
      const session = await (await getPlatform()).restore();
      user.value = session?.user ?? null;
      recoveryCode.value = session?.recoveryCode ?? null;
    } catch (cause) {
      user.value = null;
      error.value = errorMessage(cause);
    } finally {
      ready.value = true;
      busy.value = false;
    }
  }

  async function authenticate(
    action: 'register' | 'login',
    email: string,
    password: string,
  ): Promise<void> {
    busy.value = true;
    error.value = null;
    recoveryCode.value = null;
    try {
      const platform = await getPlatform();
      const session = await platform[action](email.trim(), password);
      user.value = session.user;
      recoveryCode.value = session.recoveryCode ?? null;
      ready.value = true;
    } catch (cause) {
      error.value = errorMessage(cause);
    } finally {
      busy.value = false;
    }
  }

  async function register(email: string, password: string): Promise<void> {
    await authenticate('register', email, password);
  }

  async function login(email: string, password: string): Promise<void> {
    await authenticate('login', email, password);
  }

  async function logout(): Promise<void> {
    busy.value = true;
    error.value = null;
    try {
      await (await getPlatform()).logout();
    } catch (cause) {
      error.value = errorMessage(cause);
    } finally {
      user.value = null;
      recoveryCode.value = null;
      busy.value = false;
    }
  }

  return {
    user,
    ready,
    busy,
    error,
    recoveryCode,
    restore,
    register,
    login,
    logout,
  };
});