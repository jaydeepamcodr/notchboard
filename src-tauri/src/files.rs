//! Files only this Mac account can read, and temporary copies that go away again.
use std::fs;
use std::io::{self, Write};
use std::path::Path;
use std::time::Duration;

/// Write a file that only this account can read.
pub fn write_private(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut o = fs::OpenOptions::new();
    o.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    let mut f = o.open(path)?;
    // The mode above only counts for new files.
    #[cfg(unix)]
    f.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(0o600))?;
    f.write_all(data)
}

/// Close a folder, and everything in it, to other accounts.
pub fn make_private(dir: &Path) -> io::Result<()> {
    fs::create_dir_all(dir)?;
    #[cfg(unix)]
    fs::set_permissions(dir, std::os::unix::fs::PermissionsExt::from_mode(0o700))?;
    Ok(())
}

/// Remove copies made for dragging and opening once they have not changed for `age`.
pub fn remove_older(dir: &Path, age: Duration) {
    let Ok(entries) = fs::read_dir(dir) else { return };
    for e in entries.flatten() {
        let Ok(meta) = e.metadata() else { continue };
        if meta.is_dir() {
            remove_older(&e.path(), age);
            // Only works when it is empty.
            let _ = fs::remove_dir(e.path());
        } else if meta.modified().ok().and_then(|t| t.elapsed().ok()).is_some_and(|t| t >= age) {
            let _ = fs::remove_file(e.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_copies_go_and_files_are_private() {
        let dir = std::env::temp_dir().join(format!("nb-files-{}", notchboard_core::now_ms()));
        make_private(&dir.join("a")).unwrap();
        fs::write(dir.join("a/Image.png"), b"x").unwrap();
        fs::write(dir.join("open.json"), b"old").unwrap();
        write_private(&dir.join("open.json"), b"new").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(fs::metadata(dir.join("open.json")).unwrap().permissions().mode() & 0o777, 0o600);
            assert_eq!(fs::metadata(dir.join("a")).unwrap().permissions().mode() & 0o777, 0o700);
        }
        remove_older(&dir, Duration::from_secs(60));
        assert!(dir.join("a/Image.png").exists());
        remove_older(&dir, Duration::ZERO);
        assert!(!dir.join("a").exists() && !dir.join("open.json").exists());
        let _ = fs::remove_dir_all(dir);
    }
}
