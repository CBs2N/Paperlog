use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use hmac::Hmac;
use pbkdf2::pbkdf2;
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use thiserror::Error;

pub const ENTRY_AAD: &[u8] = b"paperlog:v1:entry";
pub const ATTACHMENT_AAD: &[u8] = b"paperlog:v1:attachment";
pub const DEFAULT_KDF_ITERATIONS: u32 = 310_000;

const KEY_LENGTH: usize = 32;
const NONCE_LENGTH: usize = 12;
const TAG_LENGTH: usize = 16;
const CROCKFORD_ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";

#[derive(Debug, Error)]
pub enum CryptoError {
    #[error("AES-256-GCM requires a 32-byte key")]
    InvalidKeyLength,
    #[error("AES-GCM requires a 12-byte nonce")]
    InvalidNonceLength,
    #[error("ciphertext is shorter than the authentication tag")]
    InvalidCiphertext,
    #[error("PBKDF2 iterations must be greater than zero")]
    InvalidIterations,
    #[error("encryption failed")]
    EncryptionFailed,
    #[error("authentication failed or ciphertext is invalid")]
    DecryptionFailed,
    #[error("document serialization failed: {0}")]
    Serialization(#[from] serde_json::Error),
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VaultEnrollment {
    pub kdf_salt: String,
    pub kdf_iterations: u32,
    pub password_wrapped_key: String,
    pub recovery_salt: String,
    pub recovery_wrapped_key: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EncryptedPayload {
    pub ciphertext: String,
    pub nonce: String,
}

pub fn pbkdf2_sha256(
    password: &[u8],
    salt: &[u8],
    iterations: u32,
) -> Result<[u8; KEY_LENGTH], CryptoError> {
    if iterations == 0 {
        return Err(CryptoError::InvalidIterations);
    }

    let mut output = [0_u8; KEY_LENGTH];
    pbkdf2::<Hmac<Sha256>>(password, salt, iterations, &mut output)
        .map_err(|_| CryptoError::InvalidIterations)?;
    Ok(output)
}

pub fn aes_gcm_encrypt(
    key: &[u8],
    nonce: &[u8],
    plaintext: &[u8],
    aad: &[u8],
) -> Result<Vec<u8>, CryptoError> {
    if key.len() != KEY_LENGTH {
        return Err(CryptoError::InvalidKeyLength);
    }
    if nonce.len() != NONCE_LENGTH {
        return Err(CryptoError::InvalidNonceLength);
    }

    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| CryptoError::InvalidKeyLength)?;
    cipher
        .encrypt(Nonce::from_slice(nonce), Payload { msg: plaintext, aad })
        .map_err(|_| CryptoError::EncryptionFailed)
}

pub fn aes_gcm_decrypt(
    key: &[u8],
    nonce: &[u8],
    ciphertext_and_tag: &[u8],
    aad: &[u8],
) -> Result<Vec<u8>, CryptoError> {
    if key.len() != KEY_LENGTH {
        return Err(CryptoError::InvalidKeyLength);
    }
    if nonce.len() != NONCE_LENGTH {
        return Err(CryptoError::InvalidNonceLength);
    }
    if ciphertext_and_tag.len() < TAG_LENGTH {
        return Err(CryptoError::InvalidCiphertext);
    }

    let cipher = Aes256Gcm::new_from_slice(key).map_err(|_| CryptoError::InvalidKeyLength)?;
    cipher
        .decrypt(
            Nonce::from_slice(nonce),
            Payload {
                msg: ciphertext_and_tag,
                aad,
            },
        )
        .map_err(|_| CryptoError::DecryptionFailed)
}

/// Wrapped keys are encoded as Base64(nonce || ciphertext || tag), with empty AAD.
pub fn create_enrollment(
    password: &[u8],
    recovery_code: &[u8],
) -> Result<VaultEnrollment, CryptoError> {
    let mut vault_key = [0_u8; KEY_LENGTH];
    let mut kdf_salt = [0_u8; 16];
    let mut recovery_salt = [0_u8; 16];
    OsRng.fill_bytes(&mut vault_key);
    OsRng.fill_bytes(&mut kdf_salt);
    OsRng.fill_bytes(&mut recovery_salt);

    let password_key = pbkdf2_sha256(password, &kdf_salt, DEFAULT_KDF_ITERATIONS)?;
    let recovery_key = pbkdf2_sha256(recovery_code, &recovery_salt, DEFAULT_KDF_ITERATIONS)?;
    let password_wrapped_key = wrap_vault_key(&vault_key, &password_key)?;
    let recovery_wrapped_key = wrap_vault_key(&vault_key, &recovery_key)?;

    Ok(VaultEnrollment {
        kdf_salt: BASE64_STANDARD.encode(kdf_salt),
        kdf_iterations: DEFAULT_KDF_ITERATIONS,
        password_wrapped_key,
        recovery_salt: BASE64_STANDARD.encode(recovery_salt),
        recovery_wrapped_key,
    })
}

pub fn encrypt_entry<T: Serialize>(
    entry: &T,
    key: &[u8],
) -> Result<EncryptedPayload, CryptoError> {
    let plaintext = serde_json::to_vec(entry)?;
    let mut nonce = [0_u8; NONCE_LENGTH];
    OsRng.fill_bytes(&mut nonce);
    let ciphertext = aes_gcm_encrypt(key, &nonce, &plaintext, ENTRY_AAD)?;

    Ok(EncryptedPayload {
        ciphertext: BASE64_STANDARD.encode(ciphertext),
        nonce: BASE64_STANDARD.encode(nonce),
    })
}

pub fn generate_recovery_code() -> String {
    let mut random = [0_u8; 20];
    OsRng.fill_bytes(&mut random);
    let encoded = crockford_base32(&random);
    (0..8)
        .map(|group| &encoded[group * 4..group * 4 + 4])
        .collect::<Vec<_>>()
        .join("-")
}

fn wrap_vault_key(vault_key: &[u8; KEY_LENGTH], wrapping_key: &[u8; KEY_LENGTH]) -> Result<String, CryptoError> {
    let mut nonce = [0_u8; NONCE_LENGTH];
    OsRng.fill_bytes(&mut nonce);
    let ciphertext = aes_gcm_encrypt(wrapping_key, &nonce, vault_key, &[])?;
    let mut wrapped = Vec::with_capacity(NONCE_LENGTH + ciphertext.len());
    wrapped.extend_from_slice(&nonce);
    wrapped.extend_from_slice(&ciphertext);
    Ok(BASE64_STANDARD.encode(wrapped))
}

fn crockford_base32(input: &[u8]) -> String {
    let mut output = String::with_capacity((input.len() * 8 + 4) / 5);
    let mut accumulator = 0_u32;
    let mut pending_bits = 0_u8;

    for &byte in input {
        accumulator = (accumulator << 8) | u32::from(byte);
        pending_bits += 8;
        while pending_bits >= 5 {
            pending_bits -= 5;
            let index = ((accumulator >> pending_bits) & 31) as usize;
            output.push(CROCKFORD_ALPHABET[index] as char);
        }
        if pending_bits == 0 {
            accumulator = 0;
        } else {
            accumulator &= (1_u32 << pending_bits) - 1;
        }
    }

    if pending_bits > 0 {
        let index = ((accumulator << (5 - pending_bits)) & 31) as usize;
        output.push(CROCKFORD_ALPHABET[index] as char);
    }
    output
}
#[cfg(test)]
mod tests {
    //! 与 Web 端共享同一份固定向量文件，验证 Rust 与 WebCrypto 输出逐字节一致。

    use super::{aes_gcm_encrypt, pbkdf2_sha256};
    use base64::engine::general_purpose::STANDARD;
    use base64::Engine;
    use serde::Deserialize;

    #[derive(Deserialize)]
    struct VectorFile {
        pbkdf2: Pbkdf2Vector,
        aes_gcm: AesGcmVector,
    }

    #[derive(Deserialize)]
    struct Pbkdf2Vector {
        password_utf8: String,
        salt_hex: String,
        iterations: u32,
        derived_key_hex: String,
    }

    #[derive(Deserialize)]
    struct AesGcmVector {
        key_hex: String,
        nonce_hex: String,
        plaintext_utf8: String,
        aad_ascii: String,
        ciphertext_and_tag_base64: String,
        ciphertext_and_tag_hex: String,
    }

    fn decode_hex(text: &str) -> Vec<u8> {
        assert!(text.len() % 2 == 0, "hex 长度必须为偶数");
        (0..text.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&text[i..i + 2], 16).expect("合法 hex"))
            .collect()
    }

    fn to_hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    fn load_vector() -> VectorFile {
        let path = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../tests/fixtures/crypto-vector.json"
        );
        let raw = std::fs::read_to_string(path).expect("可读取固定向量文件");
        serde_json::from_str(&raw).expect("固定向量文件为合法 JSON")
    }

    #[test]
    fn pbkdf2_matches_fixed_vector() {
        let vector = load_vector().pbkdf2;
        let derived = pbkdf2_sha256(
            vector.password_utf8.as_bytes(),
            &decode_hex(&vector.salt_hex),
            vector.iterations,
        )
        .expect("PBKDF2 成功");
        assert_eq!(
            to_hex(&derived),
            vector.derived_key_hex,
            "PBKDF2 派生密钥与固定向量不一致"
        );
    }

    #[test]
    fn aes_gcm_matches_fixed_vector() {
        let vector = load_vector().aes_gcm;
        let ciphertext = aes_gcm_encrypt(
            &decode_hex(&vector.key_hex),
            &decode_hex(&vector.nonce_hex),
            vector.plaintext_utf8.as_bytes(),
            vector.aad_ascii.as_bytes(),
        )
        .expect("AES-GCM 加密成功");
        assert_eq!(
            to_hex(&ciphertext),
            vector.ciphertext_and_tag_hex,
            "密文与固定向量不一致"
        );
        assert_eq!(
            STANDARD.encode(&ciphertext),
            vector.ciphertext_and_tag_base64,
            "密文 Base64 与固定向量不一致"
        );
    }
}
