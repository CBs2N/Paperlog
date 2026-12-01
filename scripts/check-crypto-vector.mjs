import { readFileSync } from 'node:fs';
import { webcrypto } from 'node:crypto';
import path from 'node:path';
import { REPO_ROOT } from './lib/servers.mjs';

const fixturePath = path.join(REPO_ROOT, 'tests', 'fixtures', 'crypto-vector.json');
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8'));
const { subtle } = webcrypto;
const encoder = new TextEncoder();

function fromHex(hex) {
  return Uint8Array.from(hex.match(/.{2}/g).map((pair) => parseInt(pair, 16)));
}

function toHex(bytes) {
  return Buffer.from(bytes).toString('hex');
}

const { pbkdf2, aes_gcm: gcm } = fixture;

const baseKey = await subtle.importKey('raw', encoder.encode(pbkdf2.password_utf8), 'PBKDF2', false, ['deriveBits']);
const derivedBits = await subtle.deriveBits(
  { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(pbkdf2.salt_hex), iterations: pbkdf2.iterations },
  baseKey,
  256,
);
const derivedHex = toHex(new Uint8Array(derivedBits));
if (derivedHex !== pbkdf2.derived_key_hex) {
  console.error(`[crypto-vector] PBKDF2 不匹配：\n  实际 ${derivedHex}\n  期望 ${pbkdf2.derived_key_hex}`);
  process.exit(1);
}

const key = await subtle.importKey('raw', fromHex(gcm.key_hex), 'AES-GCM', false, ['encrypt', 'decrypt']);
const ciphertextAndTag = new Uint8Array(
  await subtle.encrypt(
    { name: 'AES-GCM', iv: fromHex(gcm.nonce_hex), additionalData: encoder.encode(gcm.aad_ascii) },
    key,
    encoder.encode(gcm.plaintext_utf8),
  ),
);
const actualBase64 = Buffer.from(ciphertextAndTag).toString('base64');
if (actualBase64 !== gcm.ciphertext_and_tag_base64) {
  console.error(`[crypto-vector] AES-GCM 不匹配：\n  实际 ${actualBase64}\n  期望 ${gcm.ciphertext_and_tag_base64}`);
  process.exit(1);
}

const plaintext = await subtle.decrypt(
  { name: 'AES-GCM', iv: fromHex(gcm.nonce_hex), additionalData: encoder.encode(gcm.aad_ascii) },
  key,
  ciphertextAndTag,
);
if (Buffer.from(plaintext).toString('utf8') !== gcm.plaintext_utf8) {
  console.error('[crypto-vector] 解密往返失败');
  process.exit(1);
}

console.log('[crypto-vector] OK');
console.log(`  PBKDF2 derived key: ${derivedHex}`);
console.log(`  AES-GCM ciphertext+tag (Base64): ${actualBase64}`);
console.log(`  向量文件: ${fixturePath}`);