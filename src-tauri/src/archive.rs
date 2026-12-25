use std::io::Write;
use std::path::{Path, PathBuf};

/// Only ids the app generates, so the frontend cannot name any other file.
fn archive_path(dir: &Path, list_id: &str) -> Result<PathBuf, String> {
    let ok = !list_id.is_empty() && list_id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-');
    if !ok {
        return Err(format!("invalid list id: {list_id}"));
    }
    Ok(dir.join(format!("{list_id}.txt")))
}

/// A list that has never synced has no file yet and reads as empty.
fn read(dir: &Path, list_id: &str) -> Result<Vec<String>, String> {
    let path = archive_path(dir, list_id)?;
    match std::fs::read_to_string(&path) {
        Ok(s) => Ok(s.lines().map(str::to_string).collect()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(vec![]),
        Err(e) => Err(format!("read {}: {e}", path.display())),
    }
}

/// Appends the lines that are missing, CRLF-terminated like yt-dlp's. One write, as a sync of the same list may be appending too.
fn add(dir: &Path, list_id: &str, lines: &[String]) -> Result<(), String> {
    let path = archive_path(dir, list_id)?;
    if let Some(bad) = lines.iter().find(|l| l.trim().is_empty() || l.contains(['\r', '\n'])) {
        return Err(format!("invalid archive line: {bad:?}"));
    }
    let known = read(dir, list_id)?;
    let new: String = lines.iter().filter(|l| !known.contains(l)).map(|l| format!("{l}\r\n")).collect();
    if new.is_empty() {
        return Ok(());
    }
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&path).map_err(|e| format!("open {}: {e}", path.display()))?;
    f.write_all(new.as_bytes()).map_err(|e| format!("write {}: {e}", path.display()))
}

fn delete(dir: &Path, list_id: &str) -> Result<(), String> {
    let path = archive_path(dir, list_id)?;
    match std::fs::remove_file(&path) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("delete {}: {e}", path.display())),
        _ => Ok(()),
    }
}

fn dir() -> Result<PathBuf, String> {
    Ok(PathBuf::from(crate::paths::app_paths_inner()?.archives))
}

#[tauri::command]
pub fn archive_read(list_id: String) -> Result<Vec<String>, String> {
    read(&dir()?, &list_id)
}

#[tauri::command]
pub fn archive_add(list_id: String, lines: Vec<String>) -> Result<(), String> {
    add(&dir()?, &list_id, &lines)
}

#[tauri::command]
pub fn archive_delete(list_id: String) -> Result<(), String> {
    delete(&dir()?, &list_id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dlp-archive-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn adds_only_missing_lines_and_keeps_what_yt_dlp_wrote() {
        let dir = scratch("add");
        fs::write(dir.join("l-1.txt"), "youtube a\r\nyoutube b\r\n").unwrap();
        add(&dir, "l-1", &["youtube b".into(), "youtube c".into()]).unwrap();
        assert_eq!(fs::read(dir.join("l-1.txt")).unwrap(), b"youtube a\r\nyoutube b\r\nyoutube c\r\n");
        assert_eq!(read(&dir, "l-1").unwrap(), ["youtube a", "youtube b", "youtube c"]);
        assert!(add(&dir, "l-1", &["x y\r\nz".into()]).is_err());
        assert!(add(&dir, "l-1", &[" ".into()]).is_err());
    }

    #[test]
    fn a_missing_archive_reads_empty_and_deletes_quietly() {
        let dir = scratch("missing");
        assert!(read(&dir, "l-2").unwrap().is_empty());
        delete(&dir, "l-2").unwrap();
        add(&dir, "l-2", &["youtube a".into()]).unwrap();
        delete(&dir, "l-2").unwrap();
        assert!(!dir.join("l-2.txt").exists());
    }

    #[test]
    fn refuses_ids_that_could_leave_the_folder() {
        let dir = scratch("ids");
        for id in ["", "..\\x", "a/b", "A", "a.b", "c:x"] {
            assert!(read(&dir, id).is_err(), "{id}");
            assert!(add(&dir, id, &["youtube a".into()]).is_err(), "{id}");
            assert!(delete(&dir, id).is_err(), "{id}");
        }
    }
}