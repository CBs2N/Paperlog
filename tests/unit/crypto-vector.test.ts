import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { aesGcmDecrypt, aesGcmEncrypt, pbkdf2Sha256 } from '@/core/crypto';

const fixture = JSON.parse(
  readFileSync(fileURLToPath(new URL('../fixtures/crypto-vector.json', import.meta.url)), 'utf8'),
);
const { pbkdf2, aes_gcm: gcm } = fixture;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(hex.match(/.{2}/g)!.map((pair) => parseInt(pair, 16)));
}

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

describe('C-CRYPTO@1 固定向量（Web 与 Rust 对拍基准）', () => {
  it('fixture 输入与契约冻结值一致', () => {
    expect(pbkdf2.password_utf8).toBe('correct horse battery staple');
    expect(pbkdf2.salt_hex).toBe('000102030405060708090a0b0c0d0e0f');
    expect(pbkdf2.iterations).toBe(1000);
    expect(gcm.key_hex).toBe('000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f');
    expect(gcm.nonce_hex).toBe('101112131415161718191a1b');
    expect(gcm.plaintext_utf8).toBe('Paperlog 跨端加密');
    expect(gcm.aad_ascii).toBe('paperlog:v1:entry');
    expect(encoder.encode(gcm.plaintext_utf8)).toEqual(fromHex(gcm.plaintext_utf8_hex));
    expect(gcm.ciphertext_and_tag_base64).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
  });

  it('pbkdf2Sha256 派生字节与向量一致', async () => {
    const derived = await pbkdf2Sha256(
      encoder.encode(pbkdf2.password_utf8),
      fromHex(pbkdf2.salt_hex),
      pbkdf2.iterations,
    );
    expect(derived).toEqual(fromHex(pbkdf2.derived_key_hex));
  });

  it('aesGcmEncrypt 输出 ciphertext+tag 与向量字节一致', async () => {
    const out = await aesGcmEncrypt(
      fromHex(gcm.key_hex),
      fromHex(gcm.nonce_hex),
      encoder.encode(gcm.plaintext_utf8),
      encoder.encode(gcm.aad_ascii),
    );
    expect(toBase64(out)).toBe(gcm.ciphertext_and_tag_base64);
    expect(out.byteLength).toBe(encoder.encode(gcm.plaintext_utf8).byteLength + 16);
  });

  it('aesGcmDecrypt 还原明文', async () => {
    const plaintext = await aesGcmDecrypt(
      fromHex(gcm.key_hex),
      fromHex(gcm.nonce_hex),
      Buffer.from(gcm.ciphertext_and_tag_base64, 'base64'),
      encoder.encode(gcm.aad_ascii),
    );
    expect(decoder.decode(plaintext)).toBe(gcm.plaintext_utf8);
  });

  it('篡改 tag 抛错且不返回部分明文', async () => {
    const tampered = Buffer.from(gcm.ciphertext_and_tag_base64, 'base64');
    tampered[tampered.length - 1] ^= 0xff;
    await expect(
      aesGcmDecrypt(fromHex(gcm.key_hex), fromHex(gcm.nonce_hex), tampered, encoder.encode(gcm.aad_ascii)),
    ).rejects.toThrow();
  });

  it('非法 nonce/key 长度抛错', async () => {
    await expect(
      aesGcmEncrypt(fromHex(gcm.key_hex), new Uint8Array(8), new Uint8Array(0), new Uint8Array(0)),
    ).rejects.toThrow();
    await expect(
      aesGcmEncrypt(new Uint8Array(16), fromHex(gcm.nonce_hex), new Uint8Array(0), new Uint8Array(0)),
    ).rejects.toThrow();
  });
});