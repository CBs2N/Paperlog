<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import Icon from '@/components/Icon.vue';
import { useAuthStore } from '@/stores/auth';

/** 与服务端 validate_password 保持一致的最小密码长度（按字符计）。 */
const MIN_PASSWORD_LENGTH = 8;

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const mode = ref<'login' | 'register'>('login');
const email = ref('');
const password = ref('');
const localError = ref<string | null>(null);
const copied = ref(false);

const isRegister = computed(() => mode.value === 'register');
const visibleError = computed(() => localError.value || auth.error);

function destination(): string {
  const redirect = route.query.redirect;
  return typeof redirect === 'string' && redirect.startsWith('/') ? redirect : '/';
}

function toggleMode(): void {
  mode.value = isRegister.value ? 'login' : 'register';
  localError.value = null;
  auth.error = null;
}

async function submit(): Promise<void> {
  localError.value = null;
  if (!email.value.trim() || !password.value) {
    localError.value = '请输入邮箱和密码';
    return;
  }
  if (isRegister.value && password.value.length < MIN_PASSWORD_LENGTH) {
    localError.value = `密码至少需要 ${MIN_PASSWORD_LENGTH} 个字符`;
    return;
  }
  if (isRegister.value) await auth.register(email.value, password.value);
  else await auth.login(email.value, password.value);
  if (auth.user && !auth.recoveryCode) await router.replace(destination());
}

async function copyRecoveryCode(): Promise<void> {
  if (!auth.recoveryCode) return;
  await navigator.clipboard.writeText(auth.recoveryCode);
  copied.value = true;
}
</script>

<template>
  <main class="auth">
    <section class="auth__card" aria-labelledby="auth-title">
      <div class="auth__brand">
        <span class="auth__logo"><Icon name="pen" :size="22" /></span>
        <div>
          <h1 id="auth-title">纸间 Paperlog</h1>
          <p>把每一天，安心地写下来。</p>
        </div>
      </div>

      <div v-if="auth.recoveryCode" class="auth__recovery">
        <Icon name="check" :size="28" />
        <h2>账号已创建</h2>
        <p>恢复码只显示这一次。请离线妥善保存，它是忘记密码时恢复加密日记的唯一方式。</p>
        <code class="auth__code" data-testid="recovery-code">{{ auth.recoveryCode }}</code>
        <button type="button" class="btn" @click="copyRecoveryCode">
          <Icon name="copy" :size="15" />
          {{ copied ? '已复制' : '复制恢复码' }}
        </button>
        <button type="button" class="btn btn--primary" @click="router.replace('/')">我已保存，进入日记</button>
      </div>

      <template v-else>
        <div class="auth__heading">
          <h2>{{ isRegister ? '创建加密账号' : '欢迎回来' }}</h2>
          <p>{{ isRegister ? '注册后请立即备份恢复码。' : '登录以解密并同步你的日记。' }}</p>
        </div>

        <form class="auth__form" @submit.prevent="submit">
          <label class="field">
            <span class="field__label">邮箱</span>
            <input
              v-model="email"
              class="input"
              data-testid="login-email"
              type="email"
              autocomplete="email"
              placeholder="you@example.com"
              required
            />
          </label>
          <label class="field">
            <span class="field__label">密码</span>
            <input
              v-model="password"
              class="input"
              data-testid="login-password"
              type="password"
              :autocomplete="isRegister ? 'new-password' : 'current-password'"
              placeholder="输入密码"
              required
            />
          </label>

          <p v-if="visibleError" class="auth__error" data-testid="error-state" role="alert">{{ visibleError }}</p>

          <button class="btn btn--primary auth__submit" data-testid="login-submit" type="submit" :disabled="auth.busy">
            {{ auth.busy ? '请稍候…' : isRegister ? '注册并创建密钥' : '登录' }}
          </button>
        </form>

        <p class="auth__switch">
          {{ isRegister ? '已经有账号？' : '第一次使用纸间？' }}
          <button type="button" data-testid="register-link" @click="toggleMode">
            {{ isRegister ? '返回登录' : '创建账号' }}
          </button>
        </p>
        <p class="auth__privacy">正文与元数据在你的设备上加密，服务端只保存密文。</p>
      </template>
    </section>
  </main>
</template>

<style scoped>
.auth {
  display: grid;
  place-items: center;
  min-height: 100vh;
  min-height: 100dvh;
  padding: var(--space-5);
  background:
    radial-gradient(circle at 15% 10%, var(--accent-soft), transparent 38%),
    var(--bg);
}

.auth__card {
  width: min(420px, 100%);
  padding: var(--space-6);
  border: 1px solid var(--border);
  border-radius: var(--radius-l);
  background: var(--surface);
  box-shadow: var(--shadow-2);
}

.auth__brand {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  margin-bottom: var(--space-6);
}

.auth__logo {
  display: grid;
  place-items: center;
  width: 46px;
  height: 46px;
  border-radius: var(--radius-m);
  background: var(--accent);
  color: var(--accent-contrast);
}

.auth__brand h1 {
  font-family: var(--font-serif);
  font-size: 22px;
}

.auth__brand p,
.auth__heading p,
.auth__recovery p {
  margin: 4px 0 0;
  color: var(--text-2);
  font-size: 13px;
}

.auth__heading {
  margin-bottom: var(--space-5);
}

.auth__heading h2,
.auth__recovery h2 {
  font-size: 20px;
}

.auth__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.auth__submit {
  min-height: 44px;
  margin-top: var(--space-2);
}

.auth__error {
  margin: 0;
  color: var(--danger);
  font-size: 13px;
}

.auth__switch {
  margin: var(--space-5) 0 0;
  text-align: center;
  color: var(--text-2);
  font-size: 13px;
}

.auth__switch button {
  padding: 4px;
  color: var(--accent);
  font-weight: 650;
}

.auth__privacy {
  margin: var(--space-5) 0 0;
  padding-top: var(--space-4);
  border-top: 1px solid var(--border);
  color: var(--text-3);
  font-size: 12px;
  text-align: center;
}

.auth__recovery {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: var(--space-3);
  text-align: center;
}

.auth__recovery > .icon {
  align-self: center;
  color: var(--success);
}

.auth__code {
  padding: var(--space-4);
  border: 1px dashed var(--accent);
  border-radius: var(--radius-s);
  background: var(--accent-soft);
  color: var(--text);
  font-family: var(--font-mono);
  font-size: 14px;
  line-height: 1.8;
  overflow-wrap: anywhere;
  user-select: all;
}

@media (max-width: 480px) {
  .auth {
    padding: var(--space-3);
  }

  .auth__card {
    padding: var(--space-5);
  }
}
</style>