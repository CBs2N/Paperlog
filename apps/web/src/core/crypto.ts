import type { DiaryEntry, VaultEnrollment } from './types';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const ENTRY_AAD = encoder.encode('paperlog:v1:entry');
const ATTACHMENT_AAD = encoder.encode('paperlog:v1:attachment');
const RECOVERY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export class CryptoError extends Error {
  override readonly name = 'CryptoError';

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
  }
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch (error) {
    throw new CryptoError('无效的 Base64 密文', { cause: error });
  }
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  return bytes;
}

function checkAesInputs(key: Uint8Array, nonce: Uint8Array): void {
  if (key.byteLength !== 32) throw new CryptoError('AES-256-GCM 密钥必须为 32 字节');
  if (nonce.byteLength !== 12) throw new CryptoError('AES-GCM nonce 必须为 12 字节');
}

export async function pbkdf2Sha256(
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  if (!Number.isSafeInteger(iterations) || iterations <= 0) {
    throw new CryptoError('PBKDF2 迭代次数必须为正整数');
  }
  try {
    const material = await globalThis.crypto.subtle.importKey('raw', password, 'PBKDF2', false, ['deriveBits']);
    const bits = await globalThis.crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
      material,
      256,
    );
    return new Uint8Array(bits);
  } catch (error) {
    throw new CryptoError('PBKDF2 密钥派生失败', { cause: error });
  }
}

export async function aesGcmEncrypt(
  key: Uint8Array,
  nonce: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array,
): Promise<Uint8Array> {
  checkAesInputs(key, nonce);
  try {
    const cryptoKey = await globalThis.crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['encrypt']);
    const encrypted = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: aad, tagLength: 128 },
      cryptoKey,
      plaintext,
    );
    return new Uint8Array(encrypted);
  } catch (error) {
    throw new CryptoError('AES-GCM 加密失败', { cause: error });
  }
}

export async function aesGcmDecrypt(
  key: Uint8Array,
  nonce: Uint8Array,
  ciphertextAndTag: Uint8Array,
  aad: Uint8Array,
): Promise<Uint8Array> {
  checkAesInputs(key, nonce);
  if (ciphertextAndTag.byteLength < 16) throw new CryptoError('AES-GCM 密文缺少认证标签');
  try {
    const cryptoKey = await globalThis.crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: nonce, additionalData: aad, tagLength: 128 },
      cryptoKey,
      ciphertextAndTag,
    );
    return new Uint8Array(decrypted);
  } catch (error) {
    throw new CryptoError('AES-GCM 解密或认证失败', { cause: error });
  }
}

export function generateRecoveryCode(): string {
  const bytes = randomBytes(25);
  let bits = 0;
  let bitCount = 0;
  let output = '';
  for (const byte of bytes) {
    bits = (bits << 8) | byte;
    bitCount += 8;
    while (bitCount >= 5) {
      bitCount -= 5;
      output += RECOVERY_ALPHABET[(bits >>> bitCount) & 31];
    }
  }
  if (bitCount > 0) output += RECOVERY_ALPHABET[(bits << (5 - bitCount)) & 31];
  return output.match(/.{1,5}/g)!.join('-').toUpperCase();
}

export function normalizeRecoveryCode(code: string): string {
  return code
    .toUpperCase()
    .replace(/[OIL]/g, (character) => ({ O: '0', I: '1', L: '1' })[character]!)
    .replace(/[^0-9A-Z]/g, '');
}

async function deriveWrappingKey(secret: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  return pbkdf2Sha256(encoder.encode(secret), salt, iterations);
}

async function wrapKey(vaultKey: Uint8Array, secret: string, salt: Uint8Array, iterations: number): Promise<string> {
  const wrappingKey = await deriveWrappingKey(secret, salt, iterations);
  const nonce = randomBytes(12);
  const encrypted = await aesGcmEncrypt(wrappingKey, nonce, vaultKey, encoder.encode('paperlog:v1:vault'));
  const envelope = new Uint8Array(nonce.length + encrypted.length);
  envelope.set(nonce);
  envelope.set(encrypted, nonce.length);
  return bytesToBase64(envelope);
}

async function unwrapKey(envelope: string, secret: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const bytes = base64ToBytes(envelope);
  if (bytes.length < 29) throw new CryptoError('Vault key 包装数据不完整');
  const wrappingKey = await deriveWrappingKey(secret, salt, iterations);
  return aesGcmDecrypt(
    wrappingKey,
    bytes.slice(0, 12),
    bytes.slice(12),
    encoder.encode('paperlog:v1:vault'),
  );
}

export async function createEnrollment(password: string, recoveryCode: string): Promise<VaultEnrollment> {
  const vaultKey = randomBytes(32);
  const passwordSalt = randomBytes(16);
  const recoverySalt = randomBytes(16);
  const normalizedRecovery = normalizeRecoveryCode(recoveryCode);
  if (normalizedRecovery.length !== 40) throw new CryptoError('恢复码必须为 8 组 Crockford Base32 字符');
  const [passwordWrapped, recoveryWrapped] = await Promise.all([
    wrapKey(vaultKey, password, passwordSalt, 310000),
    wrapKey(vaultKey, normalizedRecovery, recoverySalt, 310000),
  ]);
  return {
    kdf_salt: bytesToBase64(passwordSalt),
    kdf_iterations: 310000,
    password_wrapped_key: passwordWrapped,
    recovery_salt: bytesToBase64(recoverySalt),
    recovery_wrapped_key: recoveryWrapped,
  };
}

export async function unlockWithPassword(enrollment: VaultEnrollment, password: string): Promise<Uint8Array> {
  return unwrapKey(
    enrollment.password_wrapped_key,
    password,
    base64ToBytes(enrollment.kdf_salt),
    enrollment.kdf_iterations,
  );
}

export async function unlockWithRecoveryCode(
  enrollment: VaultEnrollment,
  recoveryCode: string,
): Promise<Uint8Array> {
  return unwrapKey(
    enrollment.recovery_wrapped_key,
    normalizeRecoveryCode(recoveryCode),
    base64ToBytes(enrollment.recovery_salt),
    enrollment.kdf_iterations,
  );
}

export async function encryptEntry(
  entry: DiaryEntry,
  key: Uint8Array,
): Promise<{ ciphertext: string; nonce: string }> {
  const nonce = randomBytes(12);
  const encrypted = await aesGcmEncrypt(key, nonce, encoder.encode(JSON.stringify(entry)), ENTRY_AAD);
  return { ciphertext: bytesToBase64(encrypted), nonce: bytesToBase64(nonce) };
}

export async function decryptEntry(
  ciphertext: string,
  nonce: string,
  key: Uint8Array,
): Promise<DiaryEntry> {
  const plaintext = await aesGcmDecrypt(key, base64ToBytes(nonce), base64ToBytes(ciphertext), ENTRY_AAD);
  try {
    return JSON.parse(decoder.decode(plaintext)) as DiaryEntry;
  } catch (error) {
    throw new CryptoError('解密后的日记不是有效 JSON', { cause: error });
  }
}

export async function encryptAttachment(
  plaintext: Uint8Array,
  key: Uint8Array,
): Promise<{ ciphertext: Uint8Array; nonce: string }> {
  const nonce = randomBytes(12);
  const encrypted = await aesGcmEncrypt(key, nonce, plaintext, ATTACHMENT_AAD);
  return { ciphertext: encrypted, nonce: bytesToBase64(nonce) };
}

export async function decryptAttachment(
  ciphertext: Uint8Array,
  nonce: string,
  key: Uint8Array,
): Promise<Uint8Array> {
  return aesGcmDecrypt(key, base64ToBytes(nonce), ciphertext, ATTACHMENT_AAD);
}

export async function wrapDeviceVaultKey(
  vaultKey: Uint8Array,
  deviceKey: CryptoKey,
): Promise<{ nonce: string; wrapped: string }> {
  const nonce = randomBytes(12);
  const wrapped = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: encoder.encode('paperlog:v1:device'), tagLength: 128 },
    deviceKey,
    vaultKey,
  );
  return { nonce: bytesToBase64(nonce), wrapped: bytesToBase64(new Uint8Array(wrapped)) };
}

export async function unwrapDeviceVaultKey(
  envelope: { nonce: string; wrapped: string },
  deviceKey: CryptoKey,
): Promise<Uint8Array> {
  try {
    const plaintext = await globalThis.crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: base64ToBytes(envelope.nonce),
        additionalData: encoder.encode('paperlog:v1:device'),
        tagLength: 128,
      },
      deviceKey,
      base64ToBytes(envelope.wrapped),
    );
    return new Uint8Array(plaintext);
  } catch (error) {
    throw new CryptoError('设备 Vault key 解锁失败', { cause: error });
  }
}