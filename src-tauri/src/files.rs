use std::path::Path;

pub const REPAIR_SUFFIX: &str = ".dlp-repair.tmp";

/// Moves a remuxed file over the original. Only `<target>.dlp-repair.tmp` beside an existing target is accepted,
/// so the frontend cannot use this to move arbitrary files.
pub fn replace_file_inner(tmp: &Path, target: &Path) -> Result<(), String> {
    if !tmp.is_absolute() || !target.is_absolute() {
        return Err("paths must be absolute".into());
    }
    let expected = target
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| format!("{n}{REPAIR_SUFFIX}"))
        .ok_or("target has no file name")?;
    if tmp.parent() != target.parent() || tmp.file_name().and_then(|n| n.to_str()) != Some(expected.as_str()) {
        return Err(format!("not a repair file of {}", target.display()));
    }
    if !tmp.is_file() || !target.is_file() {
        return Err("both files must exist".into());
    }
    std::fs::rename(tmp, target).map_err(|e| format!("replace {}: {e}", target.display()))
}

#[tauri::command]
pub fn replace_file(tmp: String, target: String) -> Result<(), String> {
    replace_file_inner(Path::new(&tmp), Path::new(&target))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dlp-files-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn replaces_the_target_with_its_repair_file() {
        let dir = scratch("ok");
        let target = dir.join("片头.mp4");
        let tmp = dir.join("片头.mp4.dlp-repair.tmp");
        fs::write(&target, b"old").unwrap();
        fs::write(&tmp, b"new").unwrap();
        replace_file_inner(&tmp, &target).unwrap();
        assert_eq!(fs::read(&target).unwrap(), b"new");
        assert!(!tmp.exists());
    }

    #[test]
    fn refuses_anything_but_the_matching_repair_file() {
        let dir = scratch("bad");
        let other = scratch("bad-other");
        let target = dir.join("a.mp4");
        fs::write(&target, b"x").unwrap();
        for tmp in [dir.join("b.mp4.dlp-repair.tmp"), dir.join("a.mp4.tmp"), other.join("a.mp4.dlp-repair.tmp")] {
            fs::write(&tmp, b"y").unwrap();
            assert!(replace_file_inner(&tmp, &target).is_err(), "{}", tmp.display());
        }
        assert!(replace_file_inner(Path::new("a.mp4.dlp-repair.tmp"), Path::new("a.mp4")).is_err());
        assert!(replace_file_inner(&dir.join("gone.mp4.dlp-repair.tmp"), &dir.join("gone.mp4")).is_err());
        assert_eq!(fs::read(&target).unwrap(), b"x");
    }
}
