import { defineStore } from 'pinia';
import { computed, ref, watch } from 'vue';
import { loadSettings, saveSettings } from '@/data/settingsRepository';
import { DEFAULT_SETTINGS, type Settings, type ThemeId } from '@/domain/types';

export const THEMES: Array<{ id: ThemeId; label: string; hint: string }> = [
  { id: 'paper', label: '晨纸', hint: '暖白纸面' },
  { id: 'ink', label: '夜墨', hint: '深色护眼' },
  { id: 'moss', label: '苔原', hint: '低饱和绿' },
  { id: 'dusk', label: '暮霞', hint: '暗紫晚霞' },
];

export const useUiStore = defineStore('ui', () => {
  const settings = ref<Settings>({ ...DEFAULT_SETTINGS });
  const ready = ref(false);
  const mobileEditorOpen = ref(false);
  let initialized = false;

  const theme = computed(() => settings.value.theme);
  const fontScale = computed(() => settings.value.fontScale);
  const weekStart = computed(() => settings.value.weekStart);

  function applyTheme(): void {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = settings.value.theme;
    document.documentElement.style.setProperty('--font-scale', String(settings.value.fontScale));
  }

  async function init(): Promise<void> {
    if (initialized) return;
    initialized = true;
    try {
      settings.value = await loadSettings();
    } catch {
      settings.value = { ...DEFAULT_SETTINGS };
    } finally {
      ready.value = true;
      applyTheme();
    }
    watch(
      settings,
      (value) => {
        void saveSettings({ ...value });
      },
      { deep: true },
    );
  }

  function setTheme(id: ThemeId): void {
    settings.value.theme = id;
    applyTheme();
  }

  function setEditorMode(mode: Settings['editorMode']): void {
    settings.value.editorMode = mode;
  }

  function setFontScale(scale: number): void {
    settings.value.fontScale = Math.min(1.4, Math.max(0.85, Math.round(scale * 100) / 100));
    applyTheme();
  }

  function setWeekStart(weekStart: 0 | 1): void {
    settings.value.weekStart = weekStart;
  }

  function setMobileEditorOpen(open: boolean): void {
    mobileEditorOpen.value = open;
  }

  return {
    settings,
    ready,
    theme,
    fontScale,
    weekStart,
    mobileEditorOpen,
    init,
    applyTheme,
    setTheme,
    setEditorMode,
    setFontScale,
    setWeekStart,
    setMobileEditorOpen,
  };
});
