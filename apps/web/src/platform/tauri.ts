import { invoke } from '@tauri-apps/api/core';
import { base64ToBytes, bytesToBase64, CryptoError } from '../core/crypto';
import type { PaperlogPlatform } from './types';
import { WebPlatform } from './web';

const DEVICE_KEY = 'paperlog.device.v1';

class TauriPlatform extends WebPlatform {
  constructor() {
    super('tauri');
  }

  override async logout(): Promise<void> {
    await super.logout();
    try {
      await invoke<void>('secure_delete', { key: DEVICE_KEY });
    } catch (error) {
      throw new CryptoError('无法删除设备密钥', { cause: error });
    }
  }

  protected override async getDeviceKey(): Promise<CryptoKey> {
    try {
      const stored = await invoke<string | null>('secure_get', { key: DEVICE_KEY });
      if (stored) {
        return await globalThis.crypto.subtle.importKey(
          'raw',
          base64ToBytes(stored),
          'AES-GCM',
          false,
          ['encrypt', 'decrypt'],
        );
      }
      const raw = new Uint8Array(32);
      globalThis.crypto.getRandomValues(raw);
      await invoke<void>('secure_set', { key: DEVICE_KEY, value: bytesToBase64(raw) });
      return globalThis.crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
    } catch (error) {
      throw new CryptoError('系统安全存储不可用，请使用密码解锁', { cause: error });
    }
  }
}

export function createTauriPlatform(): PaperlogPlatform {
  return new TauriPlatform();
}