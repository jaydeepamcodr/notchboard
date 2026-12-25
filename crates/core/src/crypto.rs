use aes_gcm::aead::{Aead, Generate, Key, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use sha2::{Digest, Sha256};

const NONCE_LEN: usize = 12;

/// AES-256-GCM. Ciphertext layout: 12-byte nonce || ciphertext+tag.
#[derive(Clone)]
pub struct Cipher {
    inner: Aes256Gcm,
}

/// A second key made from the same secret, for another use.
pub fn subkey(key: &[u8], purpose: &str) -> Vec<u8> {
    Sha256::new().chain_update(purpose).chain_update([0]).chain_update(key).finalize().to_vec()
}

impl Cipher {
    pub fn generate_key() -> Vec<u8> {
        Key::<Aes256Gcm>::generate().to_vec()
    }

    pub fn from_key(key: &[u8]) -> Option<Self> {
        let key = Key::<Aes256Gcm>::try_from(key).ok()?;
        Some(Self { inner: Aes256Gcm::new(&key) })
    }

    pub fn encrypt(&self, plain: &[u8]) -> Vec<u8> {
        let nonce = Nonce::generate();
        let mut out = nonce.to_vec();
        out.extend(self.inner.encrypt(&nonce, plain).expect("AES-GCM encryption cannot fail"));
        out
    }

    pub fn decrypt(&self, data: &[u8]) -> Option<Vec<u8>> {
        if data.len() < NONCE_LEN {
            return None;
        }
        let (n, ct) = data.split_at(NONCE_LEN);
        let nonce = Nonce::try_from(n).ok()?;
        self.inner.decrypt(&nonce, ct).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip() {
        let c = Cipher::from_key(&Cipher::generate_key()).unwrap();
        let ct = c.encrypt(b"secret note");
        assert_ne!(&ct[NONCE_LEN..], b"secret note");
        assert_eq!(c.decrypt(&ct).unwrap(), b"secret note");
    }

    #[test]
    fn nonces_differ_and_tamper_fails() {
        let c = Cipher::from_key(&Cipher::generate_key()).unwrap();
        let a = c.encrypt(b"x");
        let b = c.encrypt(b"x");
        assert_ne!(a, b);
        let mut bad = a.clone();
        *bad.last_mut().unwrap() ^= 1;
        assert!(c.decrypt(&bad).is_none());
        let other = Cipher::from_key(&Cipher::generate_key()).unwrap();
        assert!(other.decrypt(&a).is_none());
    }

    #[test]
    fn rejects_bad_key() {
        assert!(Cipher::from_key(&[1, 2, 3]).is_none());
    }
}
