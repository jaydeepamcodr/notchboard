use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};

const SERVICE: &str = if crate::state::DEMO { "com.notchboard.demo" } else { "com.notchboard.app" };

const NOT_FOUND: i32 = -25300;

/// `None` only when there is no such secret; an error when macOS or the user refused.
pub fn secret_get(account: &str) -> Result<Option<Vec<u8>>, String> {
    match get_generic_password(SERVICE, account) {
        Ok(v) => Ok(Some(v)),
        Err(e) if e.code() == NOT_FOUND => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

pub fn secret_set(account: &str, value: &[u8]) -> Result<(), String> {
    set_generic_password(SERVICE, account, value).map_err(|e| e.to_string())
}

pub fn secret_delete(account: &str) {
    let _ = delete_generic_password(SERVICE, account);
}
