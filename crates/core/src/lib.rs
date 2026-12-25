pub mod backup;
pub mod capture;
pub mod classify;
pub mod confirm;
pub mod crypto;
pub mod images;
pub mod license;
pub mod markdown;
pub mod net;
pub mod pipeline;
pub mod places;
pub mod remind;
pub mod sensitive;
pub mod settings;
pub mod smart;
pub mod store;
pub mod text;
pub mod transform;
pub mod types;
pub mod urlclean;

pub fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}
