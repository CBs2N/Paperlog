import { createPlatform, type PaperlogPlatform } from '@/platform';

let platformPromise: Promise<PaperlogPlatform> | null = null;

export function getPlatform(): Promise<PaperlogPlatform> {
  platformPromise ??= createPlatform();
  return platformPromise;
}