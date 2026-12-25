//! Opens the encrypted history. Its key is kept in the Keychain.
use std::path::Path;

use base64::Engine;
use notchboard_core::crypto::Cipher;
use notchboard_core::now_ms;
use notchboard_core::store::{Store, StoreError};

use crate::platform;

const KEY_ACCOUNT: &str = "history-key";
/// Development builds keep the key in a file: macOS asks for the Keychain again after every rebuild.
const DEV_KEY: &str = "dev.key";

/// The history, and whether it is the saved one. When the key cannot be read, copies are only kept until the app quits.
pub fn open(data: &Path, cache: &Path) -> Result<(Store, bool), StoreError> {
    let session = cache.join("session");
    let _ = std::fs::remove_dir_all(&session);
    match open_saved(data) {
        Ok(s) => Ok((s, true)),
        Err(e) => {
            log::error!("could not open the history: {e}");
            Ok((Store::open(&session, &Cipher::generate_key())?, false))
        }
    }
}

fn open_saved(dir: &Path) -> Result<Store, String> {
    let err = |e: StoreError| e.to_string();
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let key = match read_key(dir)? {
        Some(k) => k,
        None => {
            if Store::is_encrypted(dir) {
                Store::set_aside(dir, now_ms()).map_err(err)?;
            }
            let k = Cipher::generate_key();
            write_key(dir, &k)?;
            // Never encrypt with a key that was not really saved.
            if read_key(dir)?.as_deref() != Some(&k[..]) {
                return Err("the key was not saved".into());
            }
            k
        }
    };
    match Store::open(dir, &key) {
        Err(StoreError::WrongKey) => {
            Store::set_aside(dir, now_ms()).map_err(err)?;
            Store::open(dir, &key).map_err(err)
        }
        r => r.map_err(err),
    }
}

fn decode(b: &[u8]) -> Result<Vec<u8>, String> {
    base64::engine::general_purpose::STANDARD.decode(b).ok().filter(|k| k.len() == 32).ok_or("the saved key is damaged".into())
}

fn read_key(dir: &Path) -> Result<Option<Vec<u8>>, String> {
    let file = dir.join(DEV_KEY);
    if cfg!(debug_assertions) {
        return std::fs::read(file).ok().map(|b| decode(&b)).transpose();
    }
    if let Some(b) = platform::secret_get(KEY_ACCOUNT)? {
        return decode(&b).map(Some);
    }
    // A history made by a development build moves over to the Keychain.
    match std::fs::read(&file) {
        Ok(b) if Store::is_encrypted(dir) => {
            let key = decode(&b)?;
            write_key(dir, &key)?;
            if platform::secret_get(KEY_ACCOUNT)?.as_deref() == Some(&b[..]) {
                let _ = std::fs::remove_file(file);
            }
            Ok(Some(key))
        }
        _ => Ok(None),
    }
}

fn write_key(dir: &Path, key: &[u8]) -> Result<(), String> {
    let b64 = base64::engine::general_purpose::STANDARD.encode(key);
    if cfg!(debug_assertions) {
        return crate::files::write_private(&dir.join(DEV_KEY), b64.as_bytes()).map_err(|e| e.to_string());
    }
    platform::secret_set(KEY_ACCOUNT, b64.as_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;
    use notchboard_core::store::NewItem;
    use notchboard_core::types::Kind;

    #[test]
    fn a_lost_key_never_deletes_the_old_history() {
        let dir = std::env::temp_dir().join(format!("nb-vault-{}", now_ms()));
        let (data, cache) = (dir.join("data"), dir.join("cache"));
        let (s, saved) = open(&data, &cache).unwrap();
        assert!(saved);
        s.insert(NewItem { kind: Some(Kind::Text), text: Some("kept".into()), hash: "h".into(), ..Default::default() }, true, 1).unwrap();
        drop(s);
        let key = std::fs::read(data.join(DEV_KEY)).unwrap();
        assert_eq!(open(&data, &cache).unwrap().0.count().unwrap(), 1);

        std::fs::write(data.join(DEV_KEY), b"damaged").unwrap();
        let (s, saved) = open(&data, &cache).unwrap();
        assert_eq!((s.count().unwrap(), saved), (0, false));
        drop(s);

        std::fs::remove_file(data.join(DEV_KEY)).unwrap();
        let (s, saved) = open(&data, &cache).unwrap();
        assert_eq!((s.count().unwrap(), saved), (0, true));
        let aside = std::fs::read_dir(&data).unwrap().flatten().find(|e| e.file_name().to_string_lossy().starts_with("unreadable-")).unwrap();
        assert_eq!(Store::open(&aside.path(), &decode(&key).unwrap()).unwrap().count().unwrap(), 1);
        let _ = std::fs::remove_dir_all(dir);
    }
}
