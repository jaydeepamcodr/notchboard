use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};

use base64::Engine;
use rusqlite::{params, types::Value, Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::crypto::{subkey, Cipher};
use crate::text;
use crate::images::is_image_name;
use crate::smart;
use crate::types::Kind;

pub const LARGE_TEXT: usize = 1024 * 1024;
const COLUMN_TEXT_MAX: usize = 2048;
const SNIPPET_LEN: usize = 300;
const PREVIEW_LEN: usize = 60;
const SEARCH_SCAN_MAX: usize = 5000;
const DB: &str = "notchboard.db";
const DIRS: [&str; 4] = ["images", "thumbs", "rich", "text"];

#[derive(Debug)]
pub enum StoreError {
    Sql(rusqlite::Error),
    Io(std::io::Error),
    /// The database cannot be opened with this key.
    WrongKey,
    Other(String),
}

impl std::fmt::Display for StoreError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            StoreError::Sql(e) => write!(f, "database error: {e}"),
            StoreError::Io(e) => write!(f, "file error: {e}"),
            StoreError::WrongKey => write!(f, "the history cannot be opened with this key"),
            StoreError::Other(e) => write!(f, "{e}"),
        }
    }
}

impl std::error::Error for StoreError {}
impl From<rusqlite::Error> for StoreError {
    fn from(e: rusqlite::Error) -> Self {
        if e.sqlite_error_code() == Some(rusqlite::ErrorCode::NotADatabase) {
            return StoreError::WrongKey;
        }
        StoreError::Sql(e)
    }
}
impl From<std::io::Error> for StoreError {
    fn from(e: std::io::Error) -> Self {
        StoreError::Io(e)
    }
}
impl From<serde_json::Error> for StoreError {
    fn from(e: serde_json::Error) -> Self {
        StoreError::Other(e.to_string())
    }
}

pub type Result<T> = std::result::Result<T, StoreError>;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Meta {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub chars: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lines: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub domain: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hex: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub large: Option<bool>,
}

#[derive(Debug, Clone, Default)]
pub struct NewItem {
    pub kind: Option<Kind>,
    pub text: Option<String>,
    pub rtf: Option<Vec<u8>>,
    pub html: Option<String>,
    pub image_png: Option<Vec<u8>>,
    pub thumb_png: Option<Vec<u8>>,
    pub files: Vec<String>,
    pub meta: Meta,
    pub source_bundle: Option<String>,
    pub source_name: Option<String>,
    pub sensitive: bool,
    pub expires_at: Option<i64>,
    pub tags: Vec<String>,
    pub pinned: bool,
    pub collection_id: Option<String>,
    pub remind_at: Option<i64>,
    /// Content hash used for duplicate detection; see [`hash_content`].
    pub hash: String,
}

pub fn hash_content(kind: Kind, text: Option<&str>, files: &[String], image: Option<&[u8]>) -> String {
    let mut h = Sha256::new();
    h.update(format!("{kind:?}").as_bytes());
    if let Some(t) = text {
        h.update(t.as_bytes());
    }
    for f in files {
        h.update(f.as_bytes());
        h.update([0]);
    }
    if let Some(i) = image {
        h.update(i);
    }
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileInfo {
    pub path: String,
    pub name: String,
    pub exists: bool,
}

impl Item {
    pub fn is_image_file(&self) -> bool {
        self.kind == Kind::File && matches!(self.files.as_slice(), [f] if is_image_name(&f.name))
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item {
    pub id: String,
    pub kind: Kind,
    pub preview: String,
    pub snippet: String,
    pub meta: Meta,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub thumb: Option<String>,
    pub files: Vec<FileInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_bundle: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_icon: Option<String>,
    pub created_at: i64,
    pub last_used_at: i64,
    pub use_count: i64,
    pub pinned: bool,
    pub sensitive: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<i64>,
    pub done: bool,
    pub tags: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub collection_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub remind_at: Option<i64>,
}

impl Item {
    /// Made private by the user: needs unlocking whatever the lock setting is.
    pub fn is_kept_private(&self) -> bool {
        self.sensitive && self.expires_at.is_none()
    }

    /// Leave only what may be seen of a locked card.
    pub fn redact(&mut self) {
        self.preview.clear();
        self.snippet.clear();
        self.meta = Meta::default();
        self.thumb = None;
        self.tags.clear();
        for f in &mut self.files {
            f.path.clear();
            f.name.clear();
        }
    }
}

/// Everything needed to put an item back on the clipboard or drag it.
#[derive(Debug, Clone)]
pub struct Full {
    pub item: Item,
    pub text: Option<String>,
    pub rtf: Option<Vec<u8>>,
    pub html: Option<String>,
    pub image_png: Option<Vec<u8>>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ListQuery {
    pub filter: String,
    pub query: Option<String>,
    pub collection_id: Option<String>,
    /// Only items copied from the app with this name.
    pub source: Option<String>,
    pub limit: usize,
    pub offset: usize,
}

/// What the shelf has, to show only the filters that lead somewhere.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Counts {
    pub link: usize,
    pub image: usize,
    pub file: usize,
    pub code: usize,
    pub color: usize,
    pub pinned: usize,
    /// Tasks that are not done yet.
    pub todo: usize,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub emoji: Option<String>,
    pub sort: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Inserted {
    pub id: String,
    pub duplicate: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PinResult {
    Ok,
    LimitReached,
    NotFound,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct BackupItem {
    kind: Kind,
    text: Option<String>,
    meta: Meta,
    source_bundle: Option<String>,
    source_name: Option<String>,
    created_at: i64,
    pinned: bool,
    done: bool,
    tags: Vec<String>,
    collection: Option<String>,
    #[serde(default)]
    remind_at: Option<i64>,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Backup {
    version: u32,
    collections: Vec<Collection>,
    items: Vec<BackupItem>,
}

pub struct Store {
    conn: Connection,
    dir: PathBuf,
    cipher: Cipher,
}

/// How often something happened, for the privacy page.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tally {
    pub what: String,
    pub n: i64,
    pub last_at: i64,
}

/// A deleted item with everything needed to restore it.
pub struct Deleted {
    names: Vec<String>,
    values: Vec<Value>,
    files: Vec<(PathBuf, Vec<u8>)>,
}

struct RawRow {
    id: String,
    kind: String,
    text: Option<String>,
    text_path: Option<String>,
    rtf_path: Option<String>,
    html_path: Option<String>,
    image_path: Option<String>,
    thumb_path: Option<String>,
    files_json: Option<String>,
    meta_json: Option<String>,
    source_bundle: Option<String>,
    source_name: Option<String>,
    created_at: i64,
    last_used_at: i64,
    use_count: i64,
    pinned: bool,
    sensitive: bool,
    expires_at: Option<i64>,
    done: bool,
    tags_json: Option<String>,
    collection_id: Option<String>,
    remind_at: Option<i64>,
}

const COLUMNS: &str = "id, kind, text, text_path, rtf_path, html_path, image_path, thumb_path, files_json, meta_json, \
    source_bundle, source_name, created_at, last_used_at, use_count, pinned, sensitive, expires_at, done, tags_json, \
    collection_id, remind_at";

fn raw_row(r: &Row) -> rusqlite::Result<RawRow> {
    Ok(RawRow {
        id: r.get(0)?,
        kind: r.get(1)?,
        text: r.get(2)?,
        text_path: r.get(3)?,
        rtf_path: r.get(4)?,
        html_path: r.get(5)?,
        image_path: r.get(6)?,
        thumb_path: r.get(7)?,
        files_json: r.get(8)?,
        meta_json: r.get(9)?,
        source_bundle: r.get(10)?,
        source_name: r.get(11)?,
        created_at: r.get(12)?,
        last_used_at: r.get(13)?,
        use_count: r.get(14)?,
        pinned: r.get(15)?,
        sensitive: r.get(16)?,
        expires_at: r.get(17)?,
        done: r.get(18)?,
        tags_json: r.get(19)?,
        collection_id: r.get(20)?,
        remind_at: r.get(21)?,
    })
}

fn kind_str(k: Kind) -> &'static str {
    match k {
        Kind::Text => "text",
        Kind::Link => "link",
        Kind::Image => "image",
        Kind::File => "file",
        Kind::Color => "color",
        Kind::Code => "code",
        Kind::Note => "note",
        Kind::Task => "task",
        Kind::Reply => "reply",
    }
}

fn parse_kind(s: &str) -> Kind {
    serde_json::from_value(serde_json::Value::String(s.to_string())).unwrap_or(Kind::Text)
}

fn b64() -> base64::engine::GeneralPurpose {
    base64::engine::general_purpose::STANDARD
}

fn data_url(png: &[u8]) -> String {
    format!("data:image/png;base64,{}", b64().encode(png))
}

fn file_name(p: &str) -> String {
    Path::new(p).file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| p.to_string())
}

fn truncate_chars(s: &str, max: usize) -> String {
    match s.char_indices().nth(max) {
        Some((i, _)) => s[..i].to_string(),
        None => s.to_string(),
    }
}

/// The item a file belongs to: it is named after it, with one or two extensions.
fn item_of(path: &Path) -> String {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    name.split('.').next().unwrap_or_default().to_string()
}

fn is_plain(db: &Path) -> bool {
    let mut head = [0u8; 16];
    fs::File::open(db).and_then(|mut f| f.read_exact(&mut head)).is_ok() && &head == b"SQLite format 3\0"
}

fn db_key(key: &[u8]) -> String {
    let hex: String = subkey(key, "notchboard database").iter().map(|b| format!("{b:02x}")).collect();
    format!("\"x'{hex}'\"")
}

/// Turn a plain database into an encrypted one. The old file is only replaced by a checked copy.
fn encrypt_database(path: &Path, key: &[u8]) -> Result<()> {
    let next = path.with_extension("db.new");
    let _ = fs::remove_file(&next);
    let count = |c: &Connection| c.query_row("SELECT COUNT(*) FROM items", [], |r| r.get::<_, i64>(0));
    let old = Connection::open(path)?;
    // Everything has to be in the one file that is replaced, not in the log beside it.
    let mode: String = old.query_row("PRAGMA journal_mode = DELETE", [], |r| r.get(0))?;
    if mode != "delete" {
        return Err(StoreError::Other("the history is in use".into()));
    }
    let before = count(&old)?;
    let version: i64 = old.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    old.execute(&format!("ATTACH ?1 AS next KEY {}", db_key(key)), params![next.to_string_lossy()])?;
    old.query_row("SELECT sqlcipher_export('next')", [], |_| Ok(()))?;
    old.execute_batch(&format!("PRAGMA next.user_version = {version}; DETACH next;"))?;
    old.close().map_err(|(_, e)| e)?;

    let new = Connection::open(&next)?;
    new.execute_batch(&format!("PRAGMA key = {};", db_key(key)))?;
    let check: String = new.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    if check != "ok" || count(&new)? != before {
        return Err(StoreError::Other("the encrypted copy of the history is not complete".into()));
    }
    new.close().map_err(|(_, e)| e)?;
    fs::File::open(&next)?.sync_all()?;
    fs::rename(&next, path)?;
    Ok(())
}

impl Store {
    /// Open the history in `dir`. Everything in it is encrypted with `key`; one from an older version is converted first.
    pub fn open(dir: &Path, key: &[u8]) -> Result<Self> {
        let cipher = Cipher::from_key(key).ok_or_else(|| StoreError::Other("bad key".into()))?;
        fs::create_dir_all(dir)?;
        for d in DIRS {
            fs::create_dir_all(dir.join(d))?;
        }
        let path = dir.join(DB);
        if is_plain(&path) {
            encrypt_database(&path, key)?;
        }
        let conn = Connection::open(&path)?;
        conn.execute_batch(&format!("PRAGMA key = {};", db_key(key)))?;
        let store = Store { conn, dir: dir.to_path_buf(), cipher };
        store.migrate()?;
        store.encrypt_files()?;
        Ok(store)
    }

    /// There is a history here that needs its key.
    pub fn is_encrypted(dir: &Path) -> bool {
        let path = dir.join(DB);
        fs::metadata(&path).is_ok_and(|m| m.len() > 0) && !is_plain(&path)
    }

    /// Move a history that cannot be opened out of the way. Nothing is deleted.
    pub fn set_aside(dir: &Path, now: i64) -> Result<()> {
        let to = dir.join(format!("unreadable-{now}"));
        fs::create_dir_all(&to)?;
        for name in DIRS.into_iter().chain([DB, "notchboard.db-wal", "notchboard.db-shm"]) {
            if dir.join(name).exists() {
                fs::rename(dir.join(name), to.join(name))?;
            }
        }
        Ok(())
    }

    /// Encrypt what an older version saved in plain text. The old files go once the new ones are in use.
    fn encrypt_files(&self) -> Result<()> {
        let rows: Vec<RawRow> = self
            .conn
            .prepare(&format!("SELECT {COLUMNS} FROM items WHERE enc = 0"))?
            .query_map([], raw_row)?
            .collect::<rusqlite::Result<_>>()?;
        let mut old = Vec::new();
        let tx = self.conn.unchecked_transaction()?;
        for r in &rows {
            let mut moved = |path: &Option<String>| -> Result<Option<String>> {
                let Some(p) = path else { return Ok(None) };
                let Ok(plain) = fs::read(self.dir.join(p)) else { return Ok(Some(p.clone())) };
                let next = format!("{p}.enc");
                self.write_blob(&next, &plain)?;
                fs::File::open(self.dir.join(&next))?.sync_all()?;
                old.push(self.dir.join(p));
                Ok(Some(next))
            };
            let paths = [moved(&r.text_path)?, moved(&r.rtf_path)?, moved(&r.html_path)?, moved(&r.image_path)?, moved(&r.thumb_path)?];
            let [text, rtf, html, image, thumb] = paths;
            tx.execute(
                "UPDATE items SET text = ?2, text_path = ?3, rtf_path = ?4, html_path = ?5, image_path = ?6, thumb_path = ?7, enc = 1 WHERE id = ?1",
                params![r.id, r.text.as_deref().map(|t| self.seal_text(t)), text, rtf, html, image, thumb],
            )?;
        }
        tx.commit()?;
        for p in old {
            let _ = fs::remove_file(p);
        }
        Ok(())
    }

    pub fn dir(&self) -> &Path {
        &self.dir
    }

    fn migrate(&self) -> Result<()> {
        self.conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA temp_store = MEMORY; PRAGMA secure_delete = ON;")?;
        let version: i64 = self.conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if version < 1 {
            self.conn.execute_batch(
                "BEGIN;
                CREATE TABLE IF NOT EXISTS collections (
                    id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT, sort INTEGER NOT NULL DEFAULT 0
                );
                CREATE TABLE IF NOT EXISTS items (
                    id TEXT PRIMARY KEY,
                    kind TEXT NOT NULL,
                    text TEXT, text_path TEXT, rtf_path TEXT, html_path TEXT,
                    image_path TEXT, thumb_path TEXT,
                    files_json TEXT, meta_json TEXT,
                    source_bundle TEXT, source_name TEXT,
                    created_at INTEGER NOT NULL, last_used_at INTEGER NOT NULL,
                    use_count INTEGER NOT NULL DEFAULT 0,
                    pinned INTEGER NOT NULL DEFAULT 0, pin_order INTEGER,
                    sensitive INTEGER NOT NULL DEFAULT 0, expires_at INTEGER,
                    done INTEGER NOT NULL DEFAULT 0,
                    tags_json TEXT,
                    collection_id TEXT REFERENCES collections(id) ON DELETE SET NULL,
                    enc INTEGER NOT NULL DEFAULT 0,
                    hash TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_items_hash ON items(hash);
                CREATE INDEX IF NOT EXISTS idx_items_recent ON items(pinned DESC, last_used_at DESC);
                CREATE INDEX IF NOT EXISTS idx_items_kind ON items(kind);
                CREATE INDEX IF NOT EXISTS idx_items_exp ON items(expires_at);
                CREATE TABLE IF NOT EXISTS app_icons (
                    bundle TEXT PRIMARY KEY, png BLOB NOT NULL, updated_at INTEGER NOT NULL
                );
                PRAGMA user_version = 1;
                COMMIT;",
            )?;
        }
        if version < 2 {
            self.conn.execute_batch("BEGIN; ALTER TABLE items ADD COLUMN remind_at INTEGER; PRAGMA user_version = 2; COMMIT;")?;
        }
        if version < 3 {
            self.conn.execute_batch(
                "BEGIN;
                CREATE TABLE IF NOT EXISTS habits (bundle TEXT NOT NULL, place TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (bundle, place));
                PRAGMA user_version = 3;
                COMMIT;",
            )?;
        }
        if version < 4 {
            self.conn.execute_batch(&format!(
                "BEGIN;
                CREATE TABLE IF NOT EXISTS tallies (what TEXT PRIMARY KEY, n INTEGER NOT NULL, last_at INTEGER NOT NULL);
                INSERT OR IGNORE INTO tallies VALUES ('since', 0, {});
                PRAGMA user_version = 4;
                COMMIT;",
                crate::now_ms()
            ))?;
        }
        if version < 5 {
            self.conn.execute_batch(
                "BEGIN;
                CREATE TABLE IF NOT EXISTS prefs (name TEXT PRIMARY KEY, value TEXT NOT NULL);
                PRAGMA user_version = 5;
                COMMIT;",
            )?;
        }
        // A cleared history waits here for Undo, in memory only.
        self.conn.execute_batch("CREATE TEMP TABLE cleared AS SELECT * FROM items WHERE 0")?;
        Ok(())
    }

    // ---------- blobs ----------

    fn rel(&self, sub: &str, id: &str, ext: &str) -> String {
        format!("{sub}/{id}.{ext}")
    }

    fn write_blob(&self, rel: &str, data: &[u8]) -> Result<()> {
        fs::write(self.dir.join(rel), self.cipher.encrypt(data))?;
        Ok(())
    }

    fn read_blob(&self, rel: &str) -> Option<Vec<u8>> {
        self.cipher.decrypt(&fs::read(self.dir.join(rel)).ok()?)
    }

    fn seal_text(&self, t: &str) -> String {
        b64().encode(self.cipher.encrypt(t.as_bytes()))
    }

    fn open_text(&self, stored: &str) -> Option<String> {
        String::from_utf8(self.cipher.decrypt(&b64().decode(stored).ok()?)?).ok()
    }

    // ---------- items ----------

    pub fn insert(&self, n: NewItem, dedupe: bool, now: i64) -> Result<Inserted> {
        let kind = n.kind.ok_or_else(|| StoreError::Other("item kind missing".into()))?;
        let is_capture = matches!(kind, Kind::Note | Kind::Task | Kind::Reply);
        if dedupe && !is_capture {
            let existing: Option<String> = self
                .conn
                .query_row(
                    "SELECT id FROM items WHERE hash = ?1 AND kind NOT IN ('note','task','reply') LIMIT 1",
                    params![n.hash],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(id) = existing {
                self.conn.execute(
                    "UPDATE items SET last_used_at = ?2, source_bundle = COALESCE(?3, source_bundle),
                     source_name = COALESCE(?4, source_name) WHERE id = ?1",
                    params![id, now, n.source_bundle, n.source_name],
                )?;
                return Ok(Inserted { id, duplicate: true });
            }
        }

        let id = uuid::Uuid::new_v4().to_string();
        let mut meta = n.meta.clone();

        let (text_col, text_path) = match n.text.as_deref() {
            Some(t) if t.len() > LARGE_TEXT => {
                let rel = self.rel("text", &id, "txt");
                self.write_blob(&rel, t.as_bytes())?;
                meta.large = Some(true);
                (Some(self.seal_text(&truncate_chars(t, COLUMN_TEXT_MAX))), Some(rel))
            }
            Some(t) => (Some(self.seal_text(t)), None),
            None => (None, None),
        };
        let blob = |sub: &str, ext: &str, data: Option<&[u8]>| -> Result<Option<String>> {
            match data {
                Some(d) => {
                    let rel = self.rel(sub, &id, ext);
                    self.write_blob(&rel, d)?;
                    Ok(Some(rel))
                }
                None => Ok(None),
            }
        };
        let rtf_path = blob("rich", "rtf", n.rtf.as_deref())?;
        let html_path = blob("rich", "html", n.html.as_deref().map(str::as_bytes))?;
        let image_path = blob("images", "png", n.image_png.as_deref())?;
        let thumb_path = blob("thumbs", "png", n.thumb_png.as_deref())?;

        let pin_order: Option<i64> = if n.pinned { Some(self.next_pin_order()?) } else { None };
        self.conn.execute(
            "INSERT INTO items (id, kind, text, text_path, rtf_path, html_path, image_path, thumb_path, files_json,
             meta_json, source_bundle, source_name, created_at, last_used_at, use_count, pinned, pin_order, sensitive,
             expires_at, done, tags_json, collection_id, enc, hash, remind_at)
             VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?13,0,?14,?15,?16,?17,0,?18,?19,1,?20,?21)",
            params![
                id,
                kind_str(kind),
                text_col,
                text_path,
                rtf_path,
                html_path,
                image_path,
                thumb_path,
                serde_json::to_string(&n.files)?,
                serde_json::to_string(&meta)?,
                n.source_bundle,
                n.source_name,
                now,
                n.pinned,
                pin_order,
                n.sensitive,
                n.expires_at,
                serde_json::to_string(&n.tags)?,
                n.collection_id,
                n.hash,
                n.remind_at
            ],
        )?;
        Ok(Inserted { id, duplicate: false })
    }

    fn next_pin_order(&self) -> Result<i64> {
        Ok(self.conn.query_row("SELECT COALESCE(MAX(pin_order), 0) + 1 FROM items", [], |r| r.get(0))?)
    }

    fn to_item(&self, r: &RawRow, icons: &mut HashMap<String, Option<String>>) -> Item {
        let kind = parse_kind(&r.kind);
        let text = r.text.as_deref().and_then(|t| self.open_text(t)).unwrap_or_default();
        let files: Vec<String> = r.files_json.as_deref().and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        let meta: Meta = r.meta_json.as_deref().and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        let files: Vec<FileInfo> = files
            .iter()
            .map(|p| FileInfo { path: p.clone(), name: file_name(p), exists: Path::new(p).exists() })
            .collect();
        let preview = match kind {
            Kind::Image => match (meta.width, meta.height) {
                (Some(w), Some(h)) => format!("{w}×{h}"),
                _ => "Image".into(),
            },
            Kind::File => match files.len() {
                1 => files[0].name.clone(),
                n => format!("{n} files"),
            },
            Kind::Link => meta.title.clone().unwrap_or_else(|| text::truncate_middle(&text, PREVIEW_LEN)),
            _ => text::preview(&text, PREVIEW_LEN),
        };
        let thumb = r
            .thumb_path
            .as_deref()
            .and_then(|p| self.read_blob(p))
            .map(|png| data_url(&png));
        let source_icon = r.source_bundle.as_ref().and_then(|b| {
            icons
                .entry(b.clone())
                .or_insert_with(|| self.icon_get(b).ok().flatten().map(|png| data_url(&png)))
                .clone()
        });
        Item {
            id: r.id.clone(),
            kind,
            preview,
            snippet: truncate_chars(&text, SNIPPET_LEN),
            meta,
            thumb,
            files,
            source_name: r.source_name.clone(),
            source_bundle: r.source_bundle.clone(),
            source_icon,
            created_at: r.created_at,
            last_used_at: r.last_used_at,
            use_count: r.use_count,
            pinned: r.pinned,
            sensitive: r.sensitive,
            expires_at: r.expires_at,
            done: r.done,
            tags: r.tags_json.as_deref().and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default(),
            collection_id: r.collection_id.clone(),
            remind_at: r.remind_at,
        }
    }

    fn filter_sql(filter: &str) -> &'static str {
        match filter {
            "text" => " AND kind = 'text'",
            "link" | "links" => " AND kind = 'link'",
            "image" | "images" => " AND kind IN ('image','file')",
            "file" | "files" => " AND kind = 'file'",
            "code" => " AND kind = 'code'",
            "color" | "colors" => " AND kind = 'color'",
            "notes" | "note" => " AND kind IN ('note','task')",
            "pinned" => " AND pinned = 1",
            "replies" => " AND kind = 'reply'",
            "any" => "",
            _ => " AND kind != 'reply'",
        }
    }

    pub fn counts(&self, now: i64) -> Result<Counts> {
        let mut c = Counts::default();
        let mut stmt = self.conn.prepare(
            "SELECT kind, files_json, pinned, done FROM items WHERE (expires_at IS NULL OR expires_at > ?1) AND kind != 'reply'",
        )?;
        let mut rows = stmt.query(params![now])?;
        while let Some(r) = rows.next()? {
            let kind: String = r.get(0)?;
            match kind.as_str() {
                "link" => c.link += 1,
                "image" => c.image += 1,
                "code" => c.code += 1,
                "color" => c.color += 1,
                "task" if !r.get::<_, bool>(3)? => c.todo += 1,
                "file" => {
                    c.file += 1;
                    let files: Vec<String> = r.get::<_, Option<String>>(1)?.and_then(|j| serde_json::from_str(&j).ok()).unwrap_or_default();
                    if matches!(files.as_slice(), [f] if is_image_name(f)) {
                        c.image += 1;
                    }
                }
                _ => {}
            }
            if r.get::<_, bool>(2)? {
                c.pinned += 1;
            }
        }
        Ok(c)
    }

    pub fn list(&self, q: &ListQuery, now: i64) -> Result<Vec<Item>> {
        let mut sql = format!(
            "SELECT {COLUMNS} FROM items WHERE (expires_at IS NULL OR expires_at > ?1){}",
            Self::filter_sql(&q.filter)
        );
        if q.collection_id.is_some() {
            sql.push_str(" AND collection_id = ?2");
        } else {
            sql.push_str(" AND ?2 IS NULL");
        }
        sql.push_str(" AND (?3 IS NULL OR source_name = ?3)");
        sql.push_str(" ORDER BY pinned DESC, CASE WHEN pinned = 1 THEN pin_order END ASC, last_used_at DESC");
        let search = q.query.as_deref().map(str::trim).filter(|s| !s.is_empty()).map(str::to_lowercase);
        let limit = if q.limit == 0 { 200 } else { q.limit };
        // Image files belong here too; they are picked out by name below.
        let images = matches!(q.filter.as_str(), "image" | "images");
        let search = search.or(images.then(String::new));
        if search.is_none() {
            sql.push_str(&format!(" LIMIT {limit} OFFSET {}", q.offset));
        } else {
            sql.push_str(&format!(" LIMIT {SEARCH_SCAN_MAX}"));
        }
        let mut stmt = self.conn.prepare(&sql)?;
        let rows: Vec<RawRow> = stmt
            .query_map(params![now, q.collection_id, q.source], raw_row)?
            .collect::<rusqlite::Result<_>>()?;
        let mut icons = HashMap::new();
        let mut items: Vec<Item> = Vec::new();
        match search {
            None => {
                for r in &rows {
                    items.push(self.to_item(r, &mut icons));
                }
            }
            Some(needle) => {
                let smart = smart::parse(&needle, now);
                let mut skipped = 0;
                for r in &rows {
                    let it = self.to_item(r, &mut icons);
                    if images && it.kind == Kind::File && !it.is_image_file() {
                        continue;
                    }
                    // Finding a private card by its words would tell what is in it.
                    let hay = if it.sensitive {
                        vec![it.source_name.clone().unwrap_or_default().to_lowercase()]
                    } else {
                        vec![
                            it.snippet.to_lowercase(),
                            r.text.as_deref().and_then(|t| self.open_text(t)).unwrap_or_default().to_lowercase(),
                            it.meta.domain.clone().unwrap_or_default().to_lowercase(),
                            it.meta.title.clone().unwrap_or_default().to_lowercase(),
                            it.source_name.clone().unwrap_or_default().to_lowercase(),
                            it.files.iter().map(|f| f.name.to_lowercase()).collect::<Vec<_>>().join(" "),
                            it.tags.join(" "),
                        ]
                    };
                    let has = |word: &str| hay.iter().any(|h| h.contains(word));
                    let kind_fits = smart.kinds.is_empty()
                        || smart.kinds.contains(&it.kind)
                        || (smart.kinds.contains(&Kind::Image) && it.is_image_file());
                    let fits = kind_fits
                        && (!smart.pinned || it.pinned)
                        && smart.from.is_none_or(|t| it.last_used_at >= t)
                        && smart.until.is_none_or(|t| it.last_used_at < t)
                        && smart.words.iter().all(|w| has(w));
                    if fits || has(&needle) {
                        if skipped < q.offset {
                            skipped += 1;
                            continue;
                        }
                        items.push(it);
                        if items.len() >= limit {
                            break;
                        }
                    }
                }
            }
        }
        Ok(items)
    }

    fn raw(&self, id: &str) -> Result<Option<RawRow>> {
        Ok(self
            .conn
            .query_row(&format!("SELECT {COLUMNS} FROM items WHERE id = ?1"), params![id], raw_row)
            .optional()?)
    }

    pub fn get(&self, id: &str) -> Result<Option<Item>> {
        Ok(self.raw(id)?.map(|r| self.to_item(&r, &mut HashMap::new())))
    }

    pub fn get_full(&self, id: &str) -> Result<Option<Full>> {
        let Some(r) = self.raw(id)? else { return Ok(None) };
        let item = self.to_item(&r, &mut HashMap::new());
        let text = match r.text_path.as_deref() {
            Some(p) => self.read_blob(p).and_then(|b| String::from_utf8(b).ok()),
            None => r.text.as_deref().and_then(|t| self.open_text(t)),
        };
        let rtf = r.rtf_path.as_deref().and_then(|p| self.read_blob(p));
        let html = r.html_path.as_deref().and_then(|p| self.read_blob(p)).and_then(|b| String::from_utf8(b).ok());
        let image_png = r.image_path.as_deref().and_then(|p| self.read_blob(p));
        Ok(Some(Full { item, text, rtf, html, image_png }))
    }

    pub fn latest_id(&self, now: i64) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row(
                "SELECT id FROM items WHERE kind NOT IN ('note','task','reply') AND (expires_at IS NULL OR expires_at > ?1)
                 ORDER BY last_used_at DESC LIMIT 1",
                params![now],
                |r| r.get(0),
            )
            .optional()?)
    }

    pub fn nth_id(&self, index: usize, now: i64) -> Result<Option<String>> {
        let q = ListQuery { filter: "all".into(), limit: 1, offset: index, ..Default::default() };
        Ok(self.list(&q, now)?.into_iter().next().map(|i| i.id))
    }

    pub fn touch(&self, id: &str, now: i64) -> Result<()> {
        self.conn
            .execute("UPDATE items SET last_used_at = ?2, use_count = use_count + 1 WHERE id = ?1", params![id, now])?;
        Ok(())
    }

    pub fn delete(&self, id: &str) -> Result<bool> {
        let n = self.conn.execute("DELETE FROM items WHERE id = ?1", params![id])?;
        self.remove_files_of(id);
        Ok(n > 0)
    }

    /// Delete an item, but keep it in memory so it can be put back.
    pub fn take(&self, id: &str) -> Result<Option<Deleted>> {
        let mut stmt = self.conn.prepare("SELECT * FROM items WHERE id = ?1")?;
        let names: Vec<String> = stmt.column_names().into_iter().map(|c| c.to_string()).collect();
        let row = stmt
            .query_row(params![id], |r| (0..names.len()).map(|i| r.get::<_, Value>(i)).collect::<rusqlite::Result<Vec<_>>>())
            .optional()?;
        let Some(values) = row else { return Ok(None) };
        let files = self.files_of(id).into_iter().filter_map(|p| fs::read(&p).ok().map(|b| (p, b))).collect();
        self.delete(id)?;
        Ok(Some(Deleted { names, values, files }))
    }

    pub fn put_back(&self, d: &Deleted) -> Result<()> {
        for (path, bytes) in &d.files {
            fs::write(path, bytes)?;
        }
        let marks = vec!["?"; d.names.len()].join(",");
        let sql = format!("INSERT OR IGNORE INTO items ({}) VALUES ({marks})", d.names.join(","));
        self.conn.execute(&sql, rusqlite::params_from_iter(&d.values))?;
        Ok(())
    }

    fn files_of(&self, id: &str) -> Vec<PathBuf> {
        DIRS.iter()
            .filter_map(|d| fs::read_dir(self.dir.join(d)).ok())
            .flat_map(|entries| entries.flatten().map(|e| e.path()))
            .filter(|p| item_of(p) == id)
            .collect()
    }

    fn remove_files_of(&self, id: &str) {
        for p in self.files_of(id) {
            let _ = fs::remove_file(p);
        }
    }

    pub fn set_pinned(&self, id: &str, pinned: bool, max_pins: Option<u32>) -> Result<PinResult> {
        let Some(r) = self.raw(id)? else { return Ok(PinResult::NotFound) };
        if pinned && !r.pinned {
            if let Some(max) = max_pins {
                let count: i64 = self.conn.query_row("SELECT COUNT(*) FROM items WHERE pinned = 1", [], |r| r.get(0))?;
                if count >= max as i64 {
                    return Ok(PinResult::LimitReached);
                }
            }
            let order = self.next_pin_order()?;
            self.conn.execute("UPDATE items SET pinned = 1, pin_order = ?2 WHERE id = ?1", params![id, order])?;
        } else if !pinned {
            self.conn.execute("UPDATE items SET pinned = 0, pin_order = NULL WHERE id = ?1", params![id])?;
        }
        Ok(PinResult::Ok)
    }

    pub fn reorder_pins(&self, ids: &[String]) -> Result<()> {
        for (i, id) in ids.iter().enumerate() {
            self.conn
                .execute("UPDATE items SET pin_order = ?2 WHERE id = ?1 AND pinned = 1", params![id, i as i64 + 1])?;
        }
        Ok(())
    }

    pub fn set_collection(&self, id: &str, collection_id: Option<&str>) -> Result<()> {
        self.conn.execute("UPDATE items SET collection_id = ?2 WHERE id = ?1", params![id, collection_id])?;
        Ok(())
    }

    /// Private until the user says otherwise. Copies that were found to be sensitive expire, and stay as they are.
    pub fn set_private(&self, id: &str, private: bool) -> Result<bool> {
        let n = self.conn.execute(
            "UPDATE items SET sensitive = ?2 WHERE id = ?1 AND expires_at IS NULL AND kind != 'reply'",
            params![id, private],
        )?;
        Ok(n > 0)
    }

    pub fn toggle_done(&self, id: &str) -> Result<()> {
        self.conn.execute(
                "UPDATE items SET remind_at = CASE WHEN done = 0 THEN NULL ELSE remind_at END, done = 1 - done
                 WHERE id = ?1 AND kind = 'task'",
                params![id],
            )?;
        Ok(())
    }

    // ---------- reminders ----------

    pub fn set_reminder(&self, id: &str, at: Option<i64>) -> Result<()> {
        self.conn.execute("UPDATE items SET remind_at = ?2 WHERE id = ?1 AND (?2 IS NULL OR kind = 'task')", params![id, at])?;
        Ok(())
    }

    /// The open task whose reminder has been waiting longest, if any is due.
    pub fn due_reminder(&self, now: i64) -> Result<Option<Item>> {
        let id: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM items WHERE kind = 'task' AND done = 0 AND remind_at <= ?1 ORDER BY remind_at LIMIT 1",
                params![now],
                |r| r.get(0),
            )
            .optional()?;
        id.map_or(Ok(None), |id| self.get(&id))
    }

    /// Open tasks with a reminder, not counting `except`.
    pub fn count_reminders(&self, except: Option<&str>) -> Result<u32> {
        Ok(self.conn.query_row(
            "SELECT COUNT(*) FROM items WHERE kind = 'task' AND done = 0 AND remind_at IS NOT NULL AND id IS NOT ?1",
            params![except],
            |r| r.get(0),
        )?)
    }

    // ---------- saved replies ----------

    pub fn count_replies(&self) -> Result<u32> {
        Ok(self.conn.query_row("SELECT COUNT(*) FROM items WHERE kind = 'reply'", [], |r| r.get(0))?)
    }

    /// Change a saved reply. Returns false when it no longer exists.
    pub fn update_reply(&self, id: &str, name: Option<&str>, text: &str) -> Result<bool> {
        let meta = Meta { title: name.map(str::to_string), ..Default::default() };
        let n = self.conn.execute(
            "UPDATE items SET text = ?2, text_path = NULL, meta_json = ?3, hash = ?4 WHERE id = ?1 AND kind = 'reply'",
            params![id, self.seal_text(text), serde_json::to_string(&meta)?, hash_content(Kind::Reply, Some(text), &[], None)],
        )?;
        Ok(n > 0)
    }

    /// Rewrite a saved note or task. Returns false when it no longer exists.
    pub fn update_note(&self, id: &str, kind: Kind, text: &str, tags: &[String], now: i64) -> Result<bool> {
        if !matches!(kind, Kind::Note | Kind::Task) {
            return Err(StoreError::Other("not a note".into()));
        }
        let mut meta = Meta::default();
        let (text_col, text_path) = if text.len() > LARGE_TEXT {
            let rel = self.rel("text", id, "txt");
            self.write_blob(&rel, text.as_bytes())?;
            meta.large = Some(true);
            (self.seal_text(&truncate_chars(text, COLUMN_TEXT_MAX)), Some(rel))
        } else {
            (self.seal_text(text), None)
        };
        let n = self.conn.execute(
            "UPDATE items SET kind = ?2, text = ?3, text_path = ?4, meta_json = ?5, tags_json = ?6, hash = ?7,
             last_used_at = ?8, done = CASE WHEN ?2 = 'task' THEN done ELSE 0 END,
             remind_at = CASE WHEN ?2 = 'task' THEN remind_at END
             WHERE id = ?1 AND kind IN ('note','task')",
            params![
                id,
                kind_str(kind),
                text_col,
                text_path,
                serde_json::to_string(&meta)?,
                serde_json::to_string(tags)?,
                hash_content(kind, Some(text), &[], None),
                now,
            ],
        )?;
        Ok(n > 0)
    }

    pub fn set_title(&self, id: &str, title: &str) -> Result<()> {
        let Some(r) = self.raw(id)? else { return Ok(()) };
        let mut meta: Meta = r.meta_json.as_deref().and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default();
        meta.title = Some(title.to_string());
        self.conn
            .execute("UPDATE items SET meta_json = ?2 WHERE id = ?1", params![id, serde_json::to_string(&meta)?])?;
        Ok(())
    }

    pub fn count(&self) -> Result<i64> {
        Ok(self.conn.query_row("SELECT COUNT(*) FROM items", [], |r| r.get(0))?)
    }

    pub fn count_since(&self, since: i64) -> Result<i64> {
        Ok(self.conn.query_row("SELECT COUNT(*) FROM items WHERE created_at > ?1", params![since], |r| r.get(0))?)
    }

    // ---------- maintenance ----------

    /// Remove expired items, items past retention, items over the limit, then unreferenced files.
    /// Pinned items, private cards, notes and tasks are never removed automatically.
    pub fn cleanup(&self, now: i64, retention_days: u32, max_items: u32) -> Result<usize> {
        let mut removed = self
            .conn
            .execute("DELETE FROM items WHERE expires_at IS NOT NULL AND expires_at <= ?1", params![now])?;
        if retention_days > 0 {
            let cutoff = now - retention_days as i64 * 24 * 60 * 60 * 1000;
            removed += self.conn.execute(
                "DELETE FROM items WHERE pinned = 0 AND sensitive = 0 AND kind NOT IN ('note','task','reply') AND last_used_at < ?1",
                params![cutoff],
            )?;
        }
        if max_items > 0 {
            removed += self.conn.execute(
                "DELETE FROM items WHERE id IN (
                    SELECT id FROM items WHERE pinned = 0 AND sensitive = 0 AND kind NOT IN ('note','task','reply')
                    ORDER BY last_used_at DESC LIMIT -1 OFFSET ?1)",
                params![max_items],
            )?;
        }
        self.sweep_orphans()?;
        if removed > 0 {
            self.wipe_log()?;
        }
        Ok(removed)
    }

    fn sweep_orphans(&self) -> Result<()> {
        let ids: HashSet<String> = self
            .conn
            .prepare("SELECT id FROM items UNION SELECT id FROM cleared")?
            .query_map([], |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<_>>()?;
        for d in DIRS {
            if let Ok(entries) = fs::read_dir(self.dir.join(d)) {
                for e in entries.flatten() {
                    if !ids.contains(&item_of(&e.path())) {
                        let _ = fs::remove_file(e.path());
                    }
                }
            }
        }
        Ok(())
    }

    /// Saved replies are not history, so they always stay. `undo_clear` works until `forget_cleared`.
    pub fn clear(&self, keep_pinned: bool) -> Result<usize> {
        let which = if keep_pinned { "pinned = 0 AND kind != 'reply'" } else { "kind != 'reply'" };
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(&format!("INSERT INTO cleared SELECT * FROM items WHERE {which}"), [])?;
        let n = tx.execute(&format!("DELETE FROM items WHERE {which}"), [])?;
        tx.execute("DELETE FROM habits", [])?;
        tx.commit()?;
        Ok(n)
    }

    /// Remember that something from `place` was used in an app. Old habits fade, so a new one can take over.
    pub fn add_habit(&self, bundle: &str, place: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO habits (bundle, place, n) VALUES (?1, ?2, 1) ON CONFLICT (bundle, place) DO UPDATE SET n = n + 1",
            params![bundle, place],
        )?;
        let total: u32 = self.conn.query_row("SELECT SUM(n) FROM habits WHERE bundle = ?1", params![bundle], |r| r.get(0))?;
        if total > 20 {
            self.conn.execute("UPDATE habits SET n = n / 2 WHERE bundle = ?1", params![bundle])?;
            self.conn.execute("DELETE FROM habits WHERE n = 0", [])?;
        }
        Ok(())
    }

    pub fn habits(&self, bundle: &str) -> Result<Vec<(String, u32)>> {
        let mut stmt = self.conn.prepare("SELECT place, n FROM habits WHERE bundle = ?1")?;
        let rows = stmt.query_map(params![bundle], |r| Ok((r.get(0)?, r.get(1)?)))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    pub fn forget_habits(&self) -> Result<()> {
        self.conn.execute("DELETE FROM habits", [])?;
        Ok(())
    }

    pub fn undo_clear(&self, now: i64) -> Result<usize> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("UPDATE cleared SET collection_id = NULL WHERE collection_id NOT IN (SELECT id FROM collections)", [])?;
        let n = tx.execute("INSERT OR IGNORE INTO items SELECT * FROM cleared WHERE expires_at IS NULL OR expires_at > ?1", params![now])?;
        tx.execute("DELETE FROM cleared", [])?;
        tx.commit()?;
        self.sweep_orphans()?;
        Ok(n)
    }

    pub fn can_undo_clear(&self) -> bool {
        self.conn.query_row("SELECT EXISTS (SELECT 1 FROM cleared)", [], |r| r.get(0)).unwrap_or(false)
    }

    pub fn forget_cleared(&self) -> Result<()> {
        self.conn.execute("DELETE FROM cleared", [])?;
        self.sweep_orphans()?;
        self.wipe_log()
    }

    /// Deleted items also have to leave the log beside the database.
    fn wipe_log(&self) -> Result<()> {
        Ok(self.conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()))?)
    }

    // ---------- settings kept with the history ----------

    pub fn pref(&self, name: &str) -> Result<Option<String>> {
        Ok(self.conn.query_row("SELECT value FROM prefs WHERE name = ?1", params![name], |r| r.get(0)).optional()?)
    }

    pub fn set_pref(&self, name: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO prefs VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET value = excluded.value",
            params![name, value],
        )?;
        Ok(())
    }

    // ---------- privacy page ----------

    pub fn tally(&self, what: &str, now: i64) -> Result<()> {
        self.conn.execute(
            "INSERT INTO tallies VALUES (?1, 1, ?2) ON CONFLICT (what) DO UPDATE SET n = n + 1, last_at = excluded.last_at",
            params![what, now],
        )?;
        Ok(())
    }

    pub fn tallies(&self) -> Result<Vec<Tally>> {
        let mut stmt = self.conn.prepare("SELECT what, n, last_at FROM tallies")?;
        let rows = stmt.query_map([], |r| Ok(Tally { what: r.get(0)?, n: r.get(1)?, last_at: r.get(2)? }))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The user made at least one card private.
    pub fn keeps_private(&self) -> Result<bool> {
        Ok(self.conn.query_row("SELECT EXISTS (SELECT 1 FROM items WHERE sensitive = 1 AND expires_at IS NULL)", [], |r| r.get(0))?)
    }

    /// Items marked private that are stored now.
    pub fn count_private(&self, now: i64) -> Result<i64> {
        Ok(self.conn.query_row(
            "SELECT COUNT(*) FROM items WHERE sensitive = 1 AND (expires_at IS NULL OR expires_at > ?1)",
            params![now],
            |r| r.get(0),
        )?)
    }

    /// Size of the history on disk.
    pub fn bytes(&self) -> u64 {
        let size = |p: PathBuf| fs::metadata(p).map(|m| m.len()).unwrap_or(0);
        let files = DIRS.iter().filter_map(|d| fs::read_dir(self.dir.join(d)).ok()).flat_map(|e| e.flatten());
        files.map(|e| size(e.path())).sum::<u64>() + size(self.dir.join(DB))
    }

    // ---------- collections ----------

    pub fn collections(&self) -> Result<Vec<Collection>> {
        Ok(self
            .conn
            .prepare("SELECT id, name, emoji, sort FROM collections ORDER BY sort, name")?
            .query_map([], |r| Ok(Collection { id: r.get(0)?, name: r.get(1)?, emoji: r.get(2)?, sort: r.get(3)? }))?
            .collect::<rusqlite::Result<_>>()?)
    }

    pub fn save_collection(&self, c: &Collection) -> Result<Collection> {
        let id = if c.id.is_empty() { uuid::Uuid::new_v4().to_string() } else { c.id.clone() };
        self.conn.execute(
            "INSERT INTO collections (id, name, emoji, sort) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, emoji = excluded.emoji, sort = excluded.sort",
            params![id, c.name.trim(), c.emoji, c.sort],
        )?;
        Ok(Collection { id, ..c.clone() })
    }

    pub fn delete_collection(&self, id: &str) -> Result<()> {
        self.conn.execute("UPDATE items SET collection_id = NULL WHERE collection_id = ?1", params![id])?;
        self.conn.execute("DELETE FROM collections WHERE id = ?1", params![id])?;
        Ok(())
    }

    pub fn collection_by_name(&self, name: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT id FROM collections WHERE lower(name) = lower(?1)", params![name], |r| r.get(0))
            .optional()?)
    }

    // ---------- icons ----------

    pub fn icon_get(&self, bundle: &str) -> Result<Option<Vec<u8>>> {
        Ok(self
            .conn
            .query_row("SELECT png FROM app_icons WHERE bundle = ?1", params![bundle], |r| r.get(0))
            .optional()?)
    }

    pub fn icon_put(&self, bundle: &str, png: &[u8], now: i64) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO app_icons (bundle, png, updated_at) VALUES (?1, ?2, ?3)",
            params![bundle, png, now],
        )?;
        Ok(())
    }

    pub fn has_icon(&self, bundle: &str) -> bool {
        self.conn
            .query_row("SELECT 1 FROM app_icons WHERE bundle = ?1", params![bundle], |_| Ok(()))
            .optional()
            .ok()
            .flatten()
            .is_some()
    }

    // ---------- backup ----------

    /// Text-based items (no images/files) and collections as JSON.
    pub fn export_json(&self) -> Result<String> {
        let collections = self.collections()?;
        let names: HashMap<String, String> = collections.iter().map(|c| (c.id.clone(), c.name.clone())).collect();
        let rows: Vec<RawRow> = self
            .conn
            .prepare(&format!(
                "SELECT {COLUMNS} FROM items WHERE kind NOT IN ('image','file') AND sensitive = 0 ORDER BY created_at"
            ))?
            .query_map([], raw_row)?
            .collect::<rusqlite::Result<_>>()?;
        let items = rows
            .iter()
            .map(|r| {
                let full = match r.text_path.as_deref() {
                    Some(p) => self.read_blob(p).and_then(|b| String::from_utf8(b).ok()),
                    None => r.text.as_deref().and_then(|t| self.open_text(t)),
                };
                BackupItem {
                    kind: parse_kind(&r.kind),
                    text: full,
                    meta: r.meta_json.as_deref().and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default(),
                    source_bundle: r.source_bundle.clone(),
                    source_name: r.source_name.clone(),
                    created_at: r.created_at,
                    pinned: r.pinned,
                    done: r.done,
                    tags: r.tags_json.as_deref().and_then(|j| serde_json::from_str(j).ok()).unwrap_or_default(),
                    collection: r.collection_id.as_ref().and_then(|c| names.get(c).cloned()),
                    remind_at: r.remind_at,
                }
            })
            .collect();
        Ok(serde_json::to_string_pretty(&Backup { version: 1, collections, items })?)
    }

    pub fn import_json(&self, json: &str, now: i64) -> Result<usize> {
        let b: Backup = serde_json::from_str(json)?;
        for c in &b.collections {
            if self.collection_by_name(&c.name)?.is_none() {
                self.save_collection(&Collection { id: String::new(), ..c.clone() })?;
            }
        }
        let mut added = 0;
        for it in b.items.into_iter().filter(|i| !matches!(i.kind, Kind::Image | Kind::File)) {
            let collection_id = match &it.collection {
                Some(name) => self.collection_by_name(name)?,
                None => None,
            };
            let hash = hash_content(it.kind, it.text.as_deref(), &[], None);
            let res = self.insert(
                NewItem {
                    kind: Some(it.kind),
                    text: it.text,
                    meta: it.meta,
                    source_bundle: it.source_bundle,
                    source_name: it.source_name,
                    tags: it.tags,
                    pinned: it.pinned,
                    collection_id,
                    remind_at: it.remind_at.filter(|t| *t > now && !it.done),
                    hash,
                    ..Default::default()
                },
                true,
                now,
            )?;
            if !res.duplicate {
                self.conn.execute(
                    "UPDATE items SET created_at = ?2, done = ?3 WHERE id = ?1",
                    params![res.id, it.created_at, it.done],
                )?;
                added += 1;
            }
        }
        Ok(added)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: [u8; 32] = [7; 32];

    struct Tmp(PathBuf);
    impl Drop for Tmp {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn store() -> (Store, Tmp) {
        let dir = std::env::temp_dir().join(format!("nb-store-{}", uuid::Uuid::new_v4()));
        (Store::open(&dir, &KEY).unwrap(), Tmp(dir))
    }

    fn text_item(t: &str) -> NewItem {
        NewItem {
            kind: Some(Kind::Text),
            text: Some(t.into()),
            hash: hash_content(Kind::Text, Some(t), &[], None),
            source_bundle: Some("com.apple.Safari".into()),
            source_name: Some("Safari".into()),
            ..Default::default()
        }
    }

    fn all() -> ListQuery {
        ListQuery { filter: "all".into(), limit: 50, ..Default::default() }
    }

    #[test]
    fn insert_and_list_newest_first() {
        let (s, _t) = store();
        s.insert(text_item("one"), true, 1).unwrap();
        s.insert(text_item("two"), true, 2).unwrap();
        let items = s.list(&all(), 10).unwrap();
        assert_eq!(items.iter().map(|i| i.preview.as_str()).collect::<Vec<_>>(), ["two", "one"]);
        assert_eq!(items[0].source_name.as_deref(), Some("Safari"));
    }

    fn task(t: &str, at: Option<i64>) -> NewItem {
        NewItem { kind: Some(Kind::Task), text: Some(t.into()), remind_at: at, hash: "x".into(), ..Default::default() }
    }

    #[test]
    fn reminders_come_due_in_order() {
        let (s, _t) = store();
        let a = s.insert(task("a", Some(200)), true, 1).unwrap().id;
        let b = s.insert(task("b", Some(100)), true, 2).unwrap().id;
        s.insert(task("c", None), true, 3).unwrap();
        assert_eq!(s.count_reminders(None).unwrap(), 2);
        assert_eq!(s.count_reminders(Some(&a)).unwrap(), 1);
        assert!(s.due_reminder(99).unwrap().is_none());
        assert_eq!(s.due_reminder(500).unwrap().unwrap().id, b);
        s.toggle_done(&b).unwrap();
        assert_eq!(s.get(&b).unwrap().unwrap().remind_at, None);
        assert_eq!(s.due_reminder(500).unwrap().unwrap().id, a);
        s.set_reminder(&a, Some(900)).unwrap();
        assert!(s.due_reminder(500).unwrap().is_none());
        s.update_note(&a, Kind::Note, "a", &[], 5).unwrap();
        assert_eq!(s.count_reminders(None).unwrap(), 0);
    }

    #[test]
    fn replies_stay_out_of_history() {
        let (s, _t) = store();
        let reply = NewItem {
            kind: Some(Kind::Reply),
            text: Some("42 Hill Road".into()),
            meta: Meta { title: Some("Address".into()), ..Default::default() },
            hash: "r".into(),
            ..Default::default()
        };
        let id = s.insert(reply, true, 1).unwrap().id;
        s.insert(text_item("one"), true, 2).unwrap();
        assert_eq!(s.list(&all(), 10).unwrap().len(), 1);
        s.cleanup(1_000_000_000_000, 1, 1).unwrap();
        s.clear(false).unwrap();
        let q = ListQuery { filter: "replies".into(), ..Default::default() };
        let list = s.list(&q, 10).unwrap();
        assert_eq!((list.len(), list[0].meta.title.as_deref()), (1, Some("Address")));
        let find = |filter: &str, q: &str| s.list(&ListQuery { filter: filter.into(), query: Some(q.into()), ..Default::default() }, 10).unwrap().len();
        assert_eq!((find("any", "address"), find("any", "hill replies"), find("all", "address")), (1, 1, 0));
        assert!(s.update_reply(&id, Some("Home"), "43 Hill Road").unwrap());
        assert_eq!(s.get(&id).unwrap().unwrap().snippet, "43 Hill Road");
        assert_eq!(s.count_replies().unwrap(), 1);
        assert!(s.latest_id(10).unwrap().is_none());
    }

    #[test]
    fn habits_are_counted_faded_and_cleared() {
        let (s, _t) = store();
        for _ in 0..20 {
            s.add_habit("app", "link").unwrap();
        }
        assert_eq!(s.habits("app").unwrap(), [("link".to_string(), 20)]);
        s.add_habit("app", "image").unwrap();
        assert_eq!(s.habits("app").unwrap(), [("link".to_string(), 10)]);
        assert!(s.habits("other").unwrap().is_empty());
        s.clear(true).unwrap();
        assert!(s.habits("app").unwrap().is_empty());
    }

    #[test]
    fn old_database_is_upgraded() {
        let (s, t) = store();
        let id = s.insert(text_item("kept"), true, 1).unwrap().id;
        s.conn.execute_batch("ALTER TABLE items DROP COLUMN remind_at; PRAGMA user_version = 1;").unwrap();
        drop(s);
        let s = Store::open(&t.0, &KEY).unwrap();
        assert_eq!(s.get(&id).unwrap().unwrap().snippet, "kept");
        s.insert(task("new", Some(5)), true, 2).unwrap();
        assert_eq!(s.count_reminders(None).unwrap(), 1);
    }

    #[test]
    fn dedupe_moves_to_front() {
        let (s, _t) = store();
        let a = s.insert(text_item("same"), true, 1).unwrap();
        s.insert(text_item("other"), true, 2).unwrap();
        let b = s.insert(text_item("same"), true, 3).unwrap();
        assert!(b.duplicate);
        assert_eq!(a.id, b.id);
        assert_eq!(s.count().unwrap(), 2);
        assert_eq!(s.list(&all(), 10).unwrap()[0].id, a.id);
        let c = s.insert(text_item("same"), false, 4).unwrap();
        assert!(!c.duplicate);
        assert_eq!(s.count().unwrap(), 3);
    }

    #[test]
    fn pins_first_and_limit() {
        let (s, _t) = store();
        let ids: Vec<String> = (0..5).map(|i| s.insert(text_item(&format!("t{i}")), true, i).unwrap().id).collect();
        assert_eq!(s.set_pinned(&ids[0], true, Some(3)).unwrap(), PinResult::Ok);
        assert_eq!(s.set_pinned(&ids[1], true, Some(3)).unwrap(), PinResult::Ok);
        assert_eq!(s.set_pinned(&ids[2], true, Some(3)).unwrap(), PinResult::Ok);
        assert_eq!(s.set_pinned(&ids[3], true, Some(3)).unwrap(), PinResult::LimitReached);
        assert_eq!(s.set_pinned(&ids[3], true, None).unwrap(), PinResult::Ok);
        let list = s.list(&all(), 100).unwrap();
        assert_eq!(list[0].id, ids[0]);
        assert_eq!(list[3].id, ids[3]);
        assert_eq!(list[4].id, ids[4]);
        s.reorder_pins(&[ids[3].clone(), ids[0].clone()]).unwrap();
        assert_eq!(s.list(&all(), 100).unwrap()[0].id, ids[3]);
        let pinned = ListQuery { filter: "pinned".into(), limit: 50, ..Default::default() };
        assert_eq!(s.list(&pinned, 100).unwrap().len(), 4);
    }

    #[test]
    fn cleanup_rules() {
        let (s, _t) = store();
        let day = 24 * 60 * 60 * 1000;
        let now = 100 * day;
        let old = s.insert(text_item("old"), true, now - 10 * day).unwrap().id;
        let pinned_old = s.insert(text_item("pinned old"), true, now - 10 * day).unwrap().id;
        s.set_pinned(&pinned_old, true, None).unwrap();
        let mut note = text_item("note");
        note.kind = Some(Kind::Note);
        let note_id = s.insert(note, true, now - 50 * day).unwrap().id;
        let mut exp = text_item("expiring");
        exp.expires_at = Some(now - 1);
        let exp_id = s.insert(exp, true, now).unwrap().id;
        for i in 0..5 {
            s.insert(text_item(&format!("recent{i}")), true, now - i).unwrap();
        }
        let removed = s.cleanup(now, 7, 3).unwrap();
        assert_eq!(removed, 4);
        assert!(s.get(&old).unwrap().is_none());
        assert!(s.get(&exp_id).unwrap().is_none());
        assert!(s.get(&pinned_old).unwrap().is_some());
        assert!(s.get(&note_id).unwrap().is_some());
        assert_eq!(s.count().unwrap(), 5);
    }

    #[test]
    fn expired_items_hidden_from_list() {
        let (s, _t) = store();
        let mut e = text_item("secret");
        e.expires_at = Some(50);
        e.sensitive = true;
        s.insert(e, true, 1).unwrap();
        assert_eq!(s.list(&all(), 10).unwrap().len(), 1);
        assert_eq!(s.list(&all(), 60).unwrap().len(), 0);
    }

    #[test]
    fn images_and_files() {
        let (s, _t) = store();
        let png = vec![1u8, 2, 3];
        let item = NewItem {
            kind: Some(Kind::Image),
            image_png: Some(png.clone()),
            thumb_png: Some(vec![9]),
            meta: Meta { width: Some(10), height: Some(20), ..Default::default() },
            hash: hash_content(Kind::Image, None, &[], Some(&png)),
            ..Default::default()
        };
        let id = s.insert(item, true, 1).unwrap().id;
        let full = s.get_full(&id).unwrap().unwrap();
        assert_eq!(full.image_png.as_deref(), Some(&png[..]));
        assert!(full.image_png.is_some());
        assert_eq!(full.item.preview, "10×20");
        assert!(full.item.thumb.unwrap().starts_with("data:image/png;base64,"));

        let files = vec!["/definitely/missing.pdf".to_string()];
        let fid = s
            .insert(
                NewItem { kind: Some(Kind::File), files: files.clone(), hash: hash_content(Kind::File, None, &files, None), ..Default::default() },
                true,
                2,
            )
            .unwrap()
            .id;
        let f = s.get(&fid).unwrap().unwrap();
        assert_eq!(f.files[0].name, "missing.pdf");
        assert!(!f.files[0].exists);

        assert!(s.delete(&id).unwrap());
        assert_eq!(fs::read_dir(s.dir().join("images")).unwrap().count(), 0);
    }

    #[test]
    fn large_text_goes_to_file() {
        let (s, _t) = store();
        let big = "x".repeat(LARGE_TEXT + 10);
        let id = s.insert(text_item(&big), true, 1).unwrap().id;
        let full = s.get_full(&id).unwrap().unwrap();
        assert_eq!(full.text.unwrap().len(), big.len());
        assert_eq!(full.item.meta.large, Some(true));
        assert!(full.item.snippet.len() <= SNIPPET_LEN);
    }

    #[test]
    fn search_and_filters() {
        let (s, _t) = store();
        s.insert(text_item("Invoice for Bill"), true, 1).unwrap();
        s.insert(text_item("lunch"), true, 2).unwrap();
        let mut link = text_item("https://github.com/x");
        link.kind = Some(Kind::Link);
        link.meta.domain = Some("github.com".into());
        s.insert(link, true, 3).unwrap();
        let q = |query: &str, filter: &str| {
            s.list(&ListQuery { filter: filter.into(), query: Some(query.into()), limit: 50, ..Default::default() }, 10)
                .unwrap()
                .len()
        };
        assert_eq!(q("invoice", "all"), 1);
        assert_eq!(q("GITHUB", "all"), 1);
        assert_eq!(q("safari", "all"), 3);
        assert_eq!(q("safari", "link"), 1);
        assert_eq!(q("nothing", "all"), 0);
        assert_eq!(q("safari links", "all"), 1);
        assert_eq!(q("bill invoice", "all"), 1);
        assert_eq!(q("images", "all"), 0);
        let from = |app: &str| s.list(&ListQuery { filter: "all".into(), source: Some(app.into()), limit: 50, ..Default::default() }, 10).unwrap().len();
        assert_eq!((from("Safari"), from("Mail")), (3, 0));
        assert_eq!(s.counts(10).unwrap(), Counts { link: 1, ..Default::default() });
    }

    #[test]
    fn deleted_items_can_be_put_back() {
        let (s, _t) = store();
        let id = s
            .insert(
                NewItem {
                    kind: Some(Kind::Image),
                    image_png: Some(vec![1, 2, 3]),
                    thumb_png: Some(vec![4]),
                    pinned: true,
                    tags: vec!["home".into()],
                    hash: "h".into(),
                    ..Default::default()
                },
                true,
                5,
            )
            .unwrap()
            .id;
        let before = s.get_full(&id).unwrap().unwrap();
        let taken = s.take(&id).unwrap().unwrap();
        assert!(s.get(&id).unwrap().is_none());
        assert_eq!(fs::read_dir(s.dir().join("images")).unwrap().count(), 0);
        s.put_back(&taken).unwrap();
        let after = s.get_full(&id).unwrap().unwrap();
        assert_eq!(after.item, before.item);
        assert_eq!(after.image_png, before.image_png);
        assert!(s.take("nope").unwrap().is_none());
    }

    #[test]
    fn image_files_are_listed_with_images() {
        let (s, _t) = store();
        for (i, name) in ["/a/photo.JPG", "/a/report.pdf"].iter().enumerate() {
            let files = vec![name.to_string()];
            s.insert(
                NewItem { kind: Some(Kind::File), files: files.clone(), hash: hash_content(Kind::File, None, &files, None), ..Default::default() },
                true,
                i as i64,
            )
            .unwrap();
        }
        let names = |filter: &str| {
            let q = ListQuery { filter: filter.into(), limit: 10, ..Default::default() };
            s.list(&q, 10).unwrap().iter().map(|i| i.files[0].name.clone()).collect::<Vec<_>>()
        };
        assert_eq!(names("images"), ["photo.JPG"]);
        assert_eq!(names("files").len(), 2);
        assert_eq!(s.counts(10).unwrap(), Counts { file: 2, image: 1, ..Default::default() });
    }

    #[test]
    fn collections_and_tasks() {
        let (s, _t) = store();
        let c = s.save_collection(&Collection { id: String::new(), name: "Client".into(), emoji: None, sort: 0 }).unwrap();
        assert_eq!(s.collection_by_name("client").unwrap().as_deref(), Some(c.id.as_str()));
        let mut task = text_item("call bank");
        task.kind = Some(Kind::Task);
        let id = s.insert(task, true, 1).unwrap().id;
        s.set_collection(&id, Some(&c.id)).unwrap();
        s.toggle_done(&id).unwrap();
        let q = ListQuery { filter: "notes".into(), collection_id: Some(c.id.clone()), limit: 10, ..Default::default() };
        let list = s.list(&q, 10).unwrap();
        assert_eq!(list.len(), 1);
        assert!(list[0].done);
        s.delete_collection(&c.id).unwrap();
        assert!(s.get(&id).unwrap().unwrap().collection_id.is_none());
    }

    #[test]
    fn notes_can_be_edited() {
        let (s, _d) = store();
        let note = NewItem { kind: Some(Kind::Task), text: Some("call bank".into()), ..Default::default() };
        let id = s.insert(note, false, 1).unwrap().id;
        s.toggle_done(&id).unwrap();
        assert!(s.update_note(&id, Kind::Task, "call the bank", &["home".into()], 5).unwrap());
        let full = s.get_full(&id).unwrap().unwrap();
        assert_eq!(full.text.as_deref(), Some("call the bank"));
        assert_eq!(full.item.tags, vec!["home".to_string()]);
        assert!(full.item.done);
        let long = "x".repeat(LARGE_TEXT + 1);
        assert!(s.update_note(&id, Kind::Note, &long, &[], 6).unwrap());
        let full = s.get_full(&id).unwrap().unwrap();
        assert_eq!(full.text.as_deref(), Some(long.as_str()));
        assert_eq!(full.item.kind, Kind::Note);
        assert!(!full.item.done);
        let clip = s.insert(text_item("a copy"), true, 1).unwrap().id;
        assert!(!s.update_note(&clip, Kind::Note, "changed", &[], 2).unwrap());
        assert!(!s.update_note("missing", Kind::Note, "x", &[], 2).unwrap());
    }

    /// Every byte of the history on disk, except what was set aside.
    fn on_disk(dir: &Path) -> Vec<u8> {
        let mut all = Vec::new();
        for e in fs::read_dir(dir).unwrap().flatten() {
            if e.path().is_dir() {
                all.extend(on_disk(&e.path()));
            } else {
                all.extend(fs::read(e.path()).unwrap());
            }
        }
        all
    }

    fn contains(all: &[u8], word: &str) -> bool {
        all.windows(word.len()).any(|w| w == word.as_bytes())
    }

    fn secret_link() -> NewItem {
        NewItem {
            kind: Some(Kind::Link),
            text: Some("https://bank.example/FINDME".into()),
            meta: Meta { title: Some("FINDME title".into()), ..Default::default() },
            tags: vec!["FINDME".into()],
            source_name: Some("FINDME app".into()),
            html: Some("<b>FINDME</b>".into()),
            image_png: Some(b"FINDME png".to_vec()),
            hash: "h".into(),
            ..Default::default()
        }
    }

    #[test]
    fn nothing_readable_is_on_disk() {
        let (s, t) = store();
        let id = s.insert(secret_link(), true, 1).unwrap().id;
        assert!(!contains(&on_disk(&t.0), "FINDME"));
        drop(s);
        assert!(matches!(Store::open(&t.0, &[8; 32]), Err(StoreError::WrongKey)));
        let s = Store::open(&t.0, &KEY).unwrap();
        let full = s.get_full(&id).unwrap().unwrap();
        assert_eq!((full.item.preview.as_str(), full.image_png.as_deref()), ("FINDME title", Some(&b"FINDME png"[..])));
    }

    /// A history as versions before 4 saved it: a plain database and plain files.
    fn old_history(dir: &Path) -> Vec<String> {
        let ids: Vec<String> = {
            let s = Store::open(dir, &KEY).unwrap();
            let c = s.save_collection(&Collection { id: "".into(), name: "Client".into(), emoji: None, sort: 0 }).unwrap();
            let ids = vec![
                s.insert(NewItem { collection_id: Some(c.id), ..secret_link() }, true, 1).unwrap().id,
                s.insert(text_item(&format!("FINDME{}", "x".repeat(LARGE_TEXT))), true, 2).unwrap().id,
                s.insert(text_item("FINDME small"), true, 3).unwrap().id,
            ];
            for id in &ids {
                let full = s.get_full(id).unwrap().unwrap();
                let large = full.text.as_deref().unwrap().len() > LARGE_TEXT;
                for p in s.files_of(id) {
                    let plain = s.cipher.decrypt(&fs::read(&p).unwrap()).unwrap();
                    fs::write(p, plain).unwrap();
                }
                let text = full.text.unwrap();
                let text = if large { truncate_chars(&text, COLUMN_TEXT_MAX) } else { text };
                s.conn.execute("UPDATE items SET text = ?2, enc = 0 WHERE id = ?1", params![id, text]).unwrap();
            }
            let plain = dir.join("plain.db");
            s.conn.execute("ATTACH ?1 AS p KEY ''", params![plain.to_string_lossy()]).unwrap();
            s.conn.query_row("SELECT sqlcipher_export('p')", [], |_| Ok(())).unwrap();
            s.conn.execute_batch("DROP TABLE p.tallies; PRAGMA p.user_version = 3; DETACH p;").unwrap();
            ids
        };
        for f in ["notchboard.db", "notchboard.db-wal", "notchboard.db-shm"] {
            let _ = fs::remove_file(dir.join(f));
        }
        fs::rename(dir.join("plain.db"), dir.join(DB)).unwrap();
        ids
    }

    #[test]
    fn an_old_plain_history_is_encrypted_without_losing_anything() {
        let (s, t) = store();
        drop(s);
        let ids = old_history(&t.0);
        assert!(is_plain(&t.0.join(DB)) && !Store::is_encrypted(&t.0));
        assert!(contains(&on_disk(&t.0), "FINDME"));
        // Still in the log when the app was stopped.
        let c = Connection::open(t.0.join(DB)).unwrap();
        c.execute_batch("PRAGMA journal_mode = WAL; UPDATE items SET pinned = 1, pin_order = 1 WHERE last_used_at = 1;").unwrap();
        let files = [DB, "notchboard.db-wal"].map(|f| (f, fs::read(t.0.join(f)).unwrap()));
        drop(c);
        for (f, bytes) in files {
            fs::write(t.0.join(f), bytes).unwrap();
        }
        fs::write(t.0.join("notchboard.db.new"), b"left over from a crash").unwrap();

        for _ in 0..2 {
            let s = Store::open(&t.0, &KEY).unwrap();
            assert_eq!(s.count().unwrap(), 3);
            let link = s.get_full(&ids[0]).unwrap().unwrap();
            assert_eq!(link.text.as_deref(), Some("https://bank.example/FINDME"));
            assert_eq!((link.html.as_deref(), link.image_png.as_deref()), (Some("<b>FINDME</b>"), Some(&b"FINDME png"[..])));
            assert!(link.item.pinned && link.item.collection_id.is_some());
            assert_eq!(s.get_full(&ids[1]).unwrap().unwrap().text.unwrap().len(), LARGE_TEXT + 6);
            assert_eq!(s.get(&ids[2]).unwrap().unwrap().preview, "FINDME small");
            s.cleanup(10, 0, 0).unwrap();
            drop(s);
            assert!(!contains(&on_disk(&t.0), "FINDME"));
        }
        let s = Store::open(&t.0, &KEY).unwrap();
        s.delete(&ids[1]).unwrap();
        assert_eq!(fs::read_dir(t.0.join("text")).unwrap().count(), 0);
    }

    #[test]
    fn a_history_without_its_key_is_kept_aside() {
        let (s, t) = store();
        let id = s.insert(secret_link(), true, 1).unwrap().id;
        drop(s);
        assert!(Store::is_encrypted(&t.0));
        Store::set_aside(&t.0, 5).unwrap();
        let s = Store::open(&t.0, &[8; 32]).unwrap();
        assert_eq!(s.count().unwrap(), 0);
        let old = Store::open(&t.0.join("unreadable-5"), &KEY).unwrap();
        assert_eq!(old.get_full(&id).unwrap().unwrap().image_png.as_deref(), Some(&b"FINDME png"[..]));
    }

    #[test]
    fn private_items_cannot_be_searched() {
        let (s, _t) = store();
        s.insert(NewItem { sensitive: true, ..text_item("482913 is your code") }, true, 1).unwrap();
        let find = |q: &str| s.list(&ListQuery { filter: "all".into(), query: Some(q.into()), ..Default::default() }, 10).unwrap().len();
        assert_eq!((find("482913"), find("safari")), (0, 1));
        assert_eq!(s.count_private(10).unwrap(), 1);
    }

    #[test]
    fn cards_can_be_made_private() {
        let (s, _t) = store();
        let id = s.insert(text_item("salary is 4200"), true, 1).unwrap().id;
        s.insert(text_item("bread"), true, 2).unwrap();
        assert!(s.set_private(&id, true).unwrap());
        assert!(s.get(&id).unwrap().unwrap().is_kept_private());
        assert!(s.list(&ListQuery { query: Some("salary".into()), ..all() }, 5).unwrap().is_empty());

        // Copied again it is still the same private card.
        assert_eq!(s.insert(text_item("salary is 4200"), true, 3).unwrap().id, id);
        assert!(s.get(&id).unwrap().unwrap().sensitive);
        s.cleanup(400 * 86_400_000, 1, 1).unwrap();
        assert_eq!(s.list(&all(), 5).unwrap().iter().map(|i| i.id.clone()).collect::<Vec<_>>(), [id.clone()]);

        assert!(s.set_private(&id, false).unwrap());
        assert_eq!(s.list(&ListQuery { query: Some("salary".into()), ..all() }, 5).unwrap().len(), 1);
    }

    #[test]
    fn a_locked_card_shows_nothing() {
        let (s, _t) = store();
        let mut link = secret_link();
        link.files = vec!["/tmp/secret-plan.pdf".into()];
        let id = s.insert(link, true, 1).unwrap().id;
        let mut item = s.get(&id).unwrap().unwrap();
        item.redact();
        let json = serde_json::to_string(&item).unwrap().to_lowercase();
        assert!(!json.contains("secret") && !json.contains("http"), "{json}");
    }

    #[test]
    fn expiring_copies_cannot_be_kept() {
        let (s, _t) = store();
        let id = s.insert(NewItem { sensitive: true, expires_at: Some(50), ..text_item("482913") }, true, 1).unwrap().id;
        assert!(!s.set_private(&id, false).unwrap());
        s.cleanup(60, 0, 0).unwrap();
        assert!(s.get(&id).unwrap().is_none());
    }

    #[test]
    fn prefs_are_kept_in_the_history() {
        let (s, _t) = store();
        assert_eq!(s.pref("guarded").unwrap(), None);
        let mut now = crate::settings::Settings::default();
        now.privacy.lock = "all".into();
        now.state.hidden = true;
        s.set_pref("guarded", "old").unwrap();
        s.set_pref("guarded", &now.guarded()).unwrap();
        let mut edited = crate::settings::Settings::default();
        edited.apply_guarded(&s.pref("guarded").unwrap().unwrap());
        assert_eq!((edited.privacy.lock.as_str(), edited.state.hidden), ("all", true));
    }

    #[test]
    fn tallies_add_up() {
        let (s, _t) = store();
        s.tally("private", 5).unwrap();
        s.tally("private", 9).unwrap();
        let all = s.tallies().unwrap();
        assert!(all.contains(&Tally { what: "private".into(), n: 2, last_at: 9 }));
        assert!(all.iter().any(|t| t.what == "since" && t.last_at > 0));
    }

    #[test]
    fn icons_cache() {
        let (s, _t) = store();
        s.icon_put("com.apple.Safari", &[1, 2, 3], 1).unwrap();
        assert!(s.has_icon("com.apple.Safari"));
        s.insert(text_item("x"), true, 1).unwrap();
        let it = &s.list(&all(), 10).unwrap()[0];
        assert!(it.source_icon.as_deref().unwrap().starts_with("data:image/png"));
    }

    #[test]
    fn backup_round_trip() {
        let (a, _ta) = store();
        let c = a.save_collection(&Collection { id: String::new(), name: "Work".into(), emoji: Some("💼".into()), sort: 0 }).unwrap();
        let id = a.insert(text_item("keep me"), true, 5).unwrap().id;
        a.set_collection(&id, Some(&c.id)).unwrap();
        let mut sens = text_item("482913");
        sens.sensitive = true;
        a.insert(sens, true, 6).unwrap();
        let json = a.export_json().unwrap();
        assert!(!json.contains("482913"));

        let (b, _tb) = store();
        assert_eq!(b.import_json(&json, 10).unwrap(), 1);
        assert_eq!(b.import_json(&json, 11).unwrap(), 0);
        let items = b.list(&all(), 100).unwrap();
        assert_eq!(items[0].preview, "keep me");
        assert_eq!(items[0].created_at, 5);
        assert!(items[0].collection_id.is_some());
    }

    #[test]
    fn clear_keeps_pins_when_asked() {
        let (s, _t) = store();
        let a = s.insert(text_item("a"), true, 1).unwrap().id;
        s.insert(text_item("b"), true, 2).unwrap();
        s.set_pinned(&a, true, None).unwrap();
        assert_eq!(s.clear(true).unwrap(), 1);
        assert_eq!(s.count().unwrap(), 1);
        assert_eq!(s.clear(false).unwrap(), 1);
    }

    #[test]
    fn a_cleared_history_can_be_put_back() {
        let (s, t) = store();
        let big = "x".repeat(LARGE_TEXT + 1);
        let c = s.save_collection(&Collection { id: "".into(), name: "Client".into(), emoji: None, sort: 0 }).unwrap();
        let a = s.insert(text_item(&big), true, 1).unwrap().id;
        let b = s.insert(NewItem { collection_id: Some(c.id.clone()), ..text_item("b") }, true, 2).unwrap().id;
        s.insert(NewItem { expires_at: Some(50), ..text_item("gone") }, true, 3).unwrap();
        s.set_pinned(&b, true, None).unwrap();
        let files = || fs::read_dir(t.0.join("text")).unwrap().count();
        assert!(!s.can_undo_clear());
        s.clear(true).unwrap();
        s.clear(false).unwrap();
        assert_eq!((s.count().unwrap(), s.can_undo_clear()), (0, true));
        s.cleanup(10, 0, 0).unwrap();
        s.delete_collection(&c.id).unwrap();
        assert_eq!(s.undo_clear(100).unwrap(), 2);
        assert_eq!(s.get_full(&a).unwrap().unwrap().text.as_deref(), Some(big.as_str()));
        let b = s.get(&b).unwrap().unwrap();
        assert_eq!((b.pinned, b.collection_id), (true, None));
        assert_eq!((s.can_undo_clear(), s.undo_clear(100).unwrap()), (false, 0));
        s.clear(false).unwrap();
        assert_eq!(files(), 1);
        s.forget_cleared().unwrap();
        assert_eq!((files(), s.undo_clear(100).unwrap()), (0, 0));
    }

    #[test]
    fn nth_and_latest() {
        let (s, _t) = store();
        let a = s.insert(text_item("a"), true, 1).unwrap().id;
        let b = s.insert(text_item("b"), true, 2).unwrap().id;
        assert_eq!(s.latest_id(10).unwrap().as_deref(), Some(b.as_str()));
        assert_eq!(s.nth_id(1, 10).unwrap().as_deref(), Some(a.as_str()));
        assert!(s.nth_id(5, 10).unwrap().is_none());
    }
}
