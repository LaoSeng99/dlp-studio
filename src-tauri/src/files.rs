use std::path::{Path, PathBuf};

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

/// `v.mp4` owns `v.mp4.part-Frag3`, and `v.f500.mp4.part-Frag3` when formats were merged (docs/spikes/archive-and-gaps.md).
fn is_fragment_of(name: &str, stem: &str) -> bool {
    let Some(rest) = name.strip_prefix(stem).and_then(|r| r.strip_prefix('.')) else { return false };
    let Some((head, n)) = rest.rsplit_once(".part-Frag") else { return false };
    if n.is_empty() || !n.bytes().all(|b| b.is_ascii_digit()) {
        return false;
    }
    match head.split_once('.') {
        None => !head.is_empty(),
        Some((format, ext)) => format.len() > 1 && format.starts_with('f') && !ext.is_empty() && !ext.contains('.'),
    }
}

/// Kept fragments live in the task's `-P temp:` folder, under the same subfolder the template put the finished file in.
fn fragments_of(file: &Path, temp: &Path) -> Result<Vec<PathBuf>, String> {
    if !file.is_absolute() {
        return Err("path must be absolute".into());
    }
    let out = check_temp(temp)?.parent();
    let sub = file.parent().zip(out).and_then(|(dir, out)| dir.strip_prefix(out).ok()).unwrap_or(Path::new(""));
    let stem = file.file_stem().and_then(|s| s.to_str()).ok_or("file has no name")?;
    let Ok(entries) = std::fs::read_dir(temp.join(sub)) else { return Ok(vec![]) };
    Ok(entries
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .filter(|e| e.file_name().to_str().is_some_and(|n| is_fragment_of(n, stem)))
        .map(|e| e.path())
        .collect())
}

/// Deletes a finished file with gaps so a rerun rebuilds it from the kept fragments. Refused when none are left,
/// because then the rerun would download everything and the user asked only for the missing pieces.
pub fn discard_gap_output_inner(file: &Path, temp: &Path) -> Result<(), String> {
    if fragments_of(file, temp)?.is_empty() {
        return Err(format!("no kept fragments in {}", temp.display()));
    }
    if !file.is_file() {
        return Err(format!("{} does not exist", file.display()));
    }
    std::fs::remove_file(file).map_err(|e| format!("delete {}: {e}", file.display()))
}

#[tauri::command]
pub fn discard_gap_output(file: String, temp: String) -> Result<(), String> {
    discard_gap_output_inner(Path::new(&file), Path::new(&temp))
}

pub const TEMP_PARENT: &str = ".dlp-studio";

/// A task's temp folder is `<output dir>\.dlp-studio\<8 hex>`; anything else is refused, so these commands cannot touch other folders.
fn check_temp(dir: &Path) -> Result<&Path, String> {
    let name = dir.file_name().and_then(|n| n.to_str()).unwrap_or("");
    let parent = dir.parent().filter(|p| p.file_name().and_then(|n| n.to_str()) == Some(TEMP_PARENT));
    match parent {
        Some(p) if dir.is_absolute() && name.len() == 8 && name.bytes().all(|b| b.is_ascii_hexdigit()) => Ok(p),
        _ => Err(format!("not a task temp folder: {}", dir.display())),
    }
}

fn set_hidden(dir: &Path) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows_sys::Win32::Storage::FileSystem::{GetFileAttributesW, SetFileAttributesW, FILE_ATTRIBUTE_HIDDEN, INVALID_FILE_ATTRIBUTES};
    let wide: Vec<u16> = dir.as_os_str().encode_wide().chain(Some(0)).collect();
    // SAFETY: `wide` is a NUL-terminated UTF-16 path that outlives both calls.
    unsafe {
        let attrs = GetFileAttributesW(wide.as_ptr());
        if attrs == INVALID_FILE_ATTRIBUTES || SetFileAttributesW(wide.as_ptr(), attrs | FILE_ATTRIBUTE_HIDDEN) == 0 {
            return Err(format!("hide {}: {}", dir.display(), std::io::Error::last_os_error()));
        }
    }
    Ok(())
}

/// Creates the task's temp folder and hides `.dlp-studio`, so the output folder shows only finished files.
pub fn prepare_temp_inner(dir: &Path) -> Result<(), String> {
    let parent = check_temp(dir)?;
    std::fs::create_dir_all(dir).map_err(|e| format!("create {}: {e}", dir.display()))?;
    set_hidden(parent)
}

/// Deletes the task's temp folder with whatever yt-dlp left in it, then `.dlp-studio` once it is empty.
pub fn remove_temp_inner(dir: &Path) -> Result<(), String> {
    let parent = check_temp(dir)?;
    match std::fs::remove_dir_all(dir) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => return Err(format!("delete {}: {e}", dir.display())),
        _ => {}
    }
    // Fails while another task's folder is still in there, which is what we want.
    let _ = std::fs::remove_dir(parent);
    Ok(())
}

#[tauri::command]
pub fn prepare_temp(dir: String) -> Result<(), String> {
    prepare_temp_inner(Path::new(&dir))
}

#[tauri::command]
pub fn remove_temp(dir: String) -> Result<(), String> {
    remove_temp_inner(Path::new(&dir))
}

/// Null when there is no such file, e.g. moved away right after the download.
#[tauri::command]
pub fn file_size(path: String) -> Option<u64> {
    std::fs::metadata(path).ok().filter(|m| m.is_file()).map(|m| m.len())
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
    fn size_of_a_file_only() {
        let dir = scratch("size");
        let file = dir.join("片头.mp4");
        fs::write(&file, vec![0u8; 1234]).unwrap();
        assert_eq!(file_size(file.to_string_lossy().into()), Some(1234));
        assert_eq!(file_size(dir.to_string_lossy().into()), None);
        assert_eq!(file_size(dir.join("gone.mp4").to_string_lossy().into()), None);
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

    #[test]
    fn matches_plain_and_merged_fragments_only() {
        for n in ["v.mp4.part-Frag1", "v.f500.mp4.part-Frag12", "v.faud-en.m4a.part-Frag3"] {
            assert!(is_fragment_of(n, "v"), "{n}");
        }
        for n in ["v.mp4", "v.mp4.part", "v.mp4.part-Frag", "v.mp4.part-Fragx", "vv.mp4.part-Frag1", "v.Part2.mp4.part-Frag1", "w.mp4.part-Frag1", "v.f.mp4.part-Frag1"] {
            assert!(!is_fragment_of(n, "v"), "{n}");
        }
        assert!(is_fragment_of("片 头.mkv.part-Frag2", "片 头"));
    }

    #[test]
    fn discards_a_gap_output_only_while_fragments_remain_in_temp() {
        let dir = scratch("gap");
        let temp = dir.join(TEMP_PARENT).join("0a1b2c3d");
        let file = dir.join("v.mp4");
        fs::write(&file, b"gappy").unwrap();
        assert!(discard_gap_output_inner(&file, &temp).is_err());
        fs::create_dir_all(&temp).unwrap();
        fs::write(dir.join("v.f500.mp4.part-Frag1"), b"beside, not in temp").unwrap();
        assert!(discard_gap_output_inner(&file, &temp).is_err());
        assert!(file.exists());
        fs::write(temp.join("v.f500.mp4.part-Frag1"), b"f").unwrap();
        assert!(discard_gap_output_inner(&file, &dir.join("other").join("0a1b2c3d")).is_err());
        discard_gap_output_inner(&file, &temp).unwrap();
        assert!(!file.exists());
        assert!(discard_gap_output_inner(&file, &temp).is_err());
        assert!(discard_gap_output_inner(Path::new("v.mp4"), &temp).is_err());
    }

    #[test]
    fn finds_the_fragments_of_a_file_in_a_subfolder() {
        let dir = scratch("gap-sub");
        let temp = dir.join(TEMP_PARENT).join("0a1b2c3d");
        let file = dir.join("up").join("v.mp4");
        fs::create_dir_all(file.parent().unwrap()).unwrap();
        fs::create_dir_all(temp.join("up")).unwrap();
        fs::write(&file, b"gappy").unwrap();
        fs::write(temp.join("v.mp4.part-Frag1"), b"another file's").unwrap();
        assert!(discard_gap_output_inner(&file, &temp).is_err());
        fs::write(temp.join("up").join("v.mp4.part-Frag1"), b"f").unwrap();
        discard_gap_output_inner(&file, &temp).unwrap();
        assert!(!file.exists());
    }

    fn is_hidden(p: &Path) -> bool {
        use std::os::windows::fs::MetadataExt;
        fs::metadata(p).unwrap().file_attributes() & 0x2 != 0
    }

    #[test]
    fn prepares_a_hidden_temp_and_removes_it_with_its_parent_once_empty() {
        let dir = scratch("temp");
        let a = dir.join(TEMP_PARENT).join("aaaaaaaa");
        let b = dir.join(TEMP_PARENT).join("bbbbbbbb");
        prepare_temp_inner(&a).unwrap();
        prepare_temp_inner(&b).unwrap();
        prepare_temp_inner(&a).unwrap();
        assert!(is_hidden(&dir.join(TEMP_PARENT)));
        fs::write(a.join("v.mp4.part"), b"x").unwrap();
        fs::write(a.join("v.mp4.ytdl"), b"x").unwrap();
        remove_temp_inner(&a).unwrap();
        assert!(!a.exists());
        assert!(b.exists());
        remove_temp_inner(&b).unwrap();
        assert!(!dir.join(TEMP_PARENT).exists());
        remove_temp_inner(&b).unwrap();
    }

    #[test]
    fn refuses_folders_that_are_not_a_task_temp() {
        let dir = scratch("temp-bad");
        fs::write(dir.join("keep.mp4"), b"x").unwrap();
        for p in [dir.clone(), dir.join("aaaaaaaa"), dir.join(TEMP_PARENT), dir.join(TEMP_PARENT).join("xyz"), dir.join(TEMP_PARENT).join("aaaaaaaaa"), PathBuf::from(".dlp-studio\\aaaaaaaa")] {
            assert!(remove_temp_inner(&p).is_err(), "{}", p.display());
            assert!(prepare_temp_inner(&p).is_err(), "{}", p.display());
        }
        assert!(dir.join("keep.mp4").exists());
    }
}
