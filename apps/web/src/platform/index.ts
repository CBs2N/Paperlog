import type { PaperlogPlatform } from './types';

export * from './types';

export async function createPlatform(): Promise<PaperlogPlatform> {
  const candidate = window as Window & { __TAURI_INTERNALS__?: unknown };
  if (candidate.__TAURI_INTERNALS__) {
    const { createTauriPlatform } = await import('./tauri');
    return createTauriPlatform();
  }
  const { createWebPlatform } = await import('./web');
  return createWebPlatform();
}