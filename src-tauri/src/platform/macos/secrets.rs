use security_framework::passwords::{delete_generic_password, get_generic_password, set_generic_password};

const SERVICE: &str = "com.notchboard.app";

pub fn secret_get(account: &str) -> Option<Vec<u8>> {
    get_generic_password(SERVICE, account).ok()
}

pub fn secret_set(account: &str, value: &[u8]) -> Result<(), String> {
    set_generic_password(SERVICE, account, value).map_err(|e| e.to_string())
}

pub fn secret_delete(account: &str) {
    let _ = delete_generic_password(SERVICE, account);
}
