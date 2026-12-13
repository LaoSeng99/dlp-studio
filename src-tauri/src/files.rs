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

fn fragments_of(file: &Path) -> Result<Vec<PathBuf>, String> {
    if !file.is_absolute() {
        return Err("path must be absolute".into());
    }
    let stem = file.file_stem().and_then(|s| s.to_str()).ok_or("file has no name")?;
    let dir = file.parent().ok_or("file has no folder")?;
    let entries = std::fs::read_dir(dir).map_err(|e| format!("read {}: {e}", dir.display()))?;
    Ok(entries
        .filter_map(|e| e.ok())
        .filter(|e| e.file_type().map(|t| t.is_file()).unwrap_or(false))
        .filter(|e| e.file_name().to_str().is_some_and(|n| is_fragment_of(n, stem)))
        .map(|e| e.path())
        .collect())
}

/// Deletes a finished file with gaps so a rerun rebuilds it from the kept fragments. Refused when none are left,
/// because then the rerun would download everything and the user asked only for the missing pieces.
pub fn discard_gap_output_inner(file: &Path) -> Result<(), String> {
    if fragments_of(file)?.is_empty() {
        return Err(format!("no kept fragments beside {}", file.display()));
    }
    if !file.is_file() {
        return Err(format!("{} does not exist", file.display()));
    }
    std::fs::remove_file(file).map_err(|e| format!("delete {}: {e}", file.display()))
}

pub fn remove_fragments_inner(file: &Path) -> Result<u32, String> {
    let mut n = 0;
    for f in fragments_of(file)? {
        std::fs::remove_file(&f).map_err(|e| format!("delete {}: {e}", f.display()))?;
        n += 1;
    }
    Ok(n)
}

#[tauri::command]
pub fn discard_gap_output(file: String) -> Result<(), String> {
    discard_gap_output_inner(Path::new(&file))
}

#[tauri::command]
pub fn remove_fragments(file: String) -> Result<u32, String> {
    remove_fragments_inner(Path::new(&file))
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
    fn discards_a_gap_output_only_while_fragments_remain() {
        let dir = scratch("gap");
        let file = dir.join("v.mp4");
        fs::write(&file, b"gappy").unwrap();
        assert!(discard_gap_output_inner(&file).is_err());
        assert!(file.exists());
        fs::write(dir.join("v.f500.mp4.part-Frag1"), b"f").unwrap();
        discard_gap_output_inner(&file).unwrap();
        assert!(!file.exists());
        assert!(discard_gap_output_inner(&file).is_err());
        assert!(discard_gap_output_inner(Path::new("v.mp4")).is_err());
    }

    #[test]
    fn removes_only_the_files_fragments() {
        let dir = scratch("frags");
        let file = dir.join("v.mp4");
        for n in ["v.mp4", "v.mp4.part-Frag1", "v.mp4.part-Frag2", "v.f1.m4a.part-Frag1", "v2.mp4.part-Frag1", "v.mp4.part"] {
            fs::write(dir.join(n), b"x").unwrap();
        }
        assert_eq!(remove_fragments_inner(&file).unwrap(), 3);
        let mut left: Vec<_> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        left.sort();
        assert_eq!(left, ["v.mp4", "v.mp4.part", "v2.mp4.part-Frag1"]);
    }
}
