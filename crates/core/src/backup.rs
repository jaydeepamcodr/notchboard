//! Backups locked with a password: Argon2id makes the key, AES-256-GCM the lock.
use argon2::{Algorithm, Argon2, Params, Version};
use base64::Engine;
use serde::{Deserialize, Serialize};

use crate::crypto::Cipher;

pub const MIN_PASSWORD: usize = 8;
const FORMAT: &str = "notchboard-encrypted-backup";
const SALT_LEN: usize = 16;

#[derive(Serialize, Deserialize)]
struct Sealed {
    format: String,
    version: u32,
    salt: String,
    data: String,
}

fn b64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

fn cipher(password: &str, salt: &[u8]) -> Result<Cipher, String> {
    // Version 1: 64 MB, 3 rounds.
    let params = Params::new(64 * 1024, 3, 1, Some(32)).map_err(|e| e.to_string())?;
    let mut key = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| e.to_string())?;
    Cipher::from_key(&key).ok_or("bad key".into())
}

pub fn lock(json: &str, password: &str) -> Result<String, String> {
    if password.chars().count() < MIN_PASSWORD {
        return Err(format!("Use at least {MIN_PASSWORD} characters"));
    }
    let salt = &Cipher::generate_key()[..SALT_LEN];
    let data = cipher(password, salt)?.encrypt(json.as_bytes());
    let sealed = Sealed { format: FORMAT.into(), version: 1, salt: b64().encode(salt), data: b64().encode(data) };
    serde_json::to_string_pretty(&sealed).map_err(|e| e.to_string())
}

/// The backup inside a file. Errors the UI handles: `password_needed`, `wrong_password`.
pub fn open(file: &str, password: Option<&str>) -> Result<String, String> {
    let Some(s) = serde_json::from_str::<Sealed>(file).ok().filter(|s| s.format == FORMAT) else { return Ok(file.to_string()) };
    if s.version != 1 {
        return Err("This backup was made by a newer version of Notchboard".into());
    }
    let password = password.filter(|p| !p.is_empty()).ok_or("password_needed")?;
    let damaged = || "This backup file is damaged".to_string();
    let salt = b64().decode(s.salt).map_err(|_| damaged())?;
    let data = b64().decode(s.data).map_err(|_| damaged())?;
    let plain = cipher(password, &salt)?.decrypt(&data).ok_or("wrong_password")?;
    String::from_utf8(plain).map_err(|_| damaged())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_opens_with_the_password() {
        let file = lock(r#"{"items":["my secret"]}"#, "correct horse").unwrap();
        assert!(!file.contains("secret"));
        assert_eq!(open(&file, Some("correct horse")).unwrap(), r#"{"items":["my secret"]}"#);
        assert_eq!(open(&file, Some("wrong horse")).unwrap_err(), "wrong_password");
        assert_eq!(open(&file, None).unwrap_err(), "password_needed");
        assert_ne!(file, lock(r#"{"items":["my secret"]}"#, "correct horse").unwrap());
    }

    #[test]
    fn plain_backups_and_short_passwords() {
        assert_eq!(open(r#"{"version":1}"#, None).unwrap(), r#"{"version":1}"#);
        assert!(lock("{}", "short").is_err());
    }
}
