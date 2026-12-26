use std::path::Path;

use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CLSCTX_ALL, COINIT_APARTMENTTHREADED, CoCreateInstance, CoInitializeEx, CoUninitialize};
use windows::Win32::UI::Shell::{
    FOF_ALLOWUNDO, FOF_NOCONFIRMATION, FOF_NOERRORUI, FOF_WANTNUKEWARNING, FOFX_EARLYFAILURE, FileOperation, IFileOperation, IShellItem,
    SHCreateItemFromParsingName,
};
use windows::core::HSTRING;

/// Explorer's own delete. Where there is no Recycle Bin (a USB stick, a share) Windows asks before deleting for good.
fn recycle(path: &Path, owner: isize) -> windows::core::Result<()> {
    unsafe {
        let op: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)?;
        op.SetOperationFlags(FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_WANTNUKEWARNING | FOF_NOERRORUI | FOFX_EARLYFAILURE)?;
        if owner != 0 {
            op.SetOwnerWindow(HWND(owner as *mut _))?;
        }
        let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(path), None)?;
        op.DeleteItem(&item, None)?;
        op.PerformOperations()
    }
}

/// False when the file was already gone.
fn trash_file_inner(path: &Path, owner: isize) -> Result<bool, String> {
    if !path.is_absolute() {
        return Err("path must be absolute".into());
    }
    if !path.exists() {
        return Ok(false);
    }
    if !path.is_file() {
        return Err(format!("not a file: {}", path.display()));
    }
    let file = path.to_path_buf();
    // The shell needs a thread of its own whose COM apartment nothing else has set up.
    let done = std::thread::spawn(move || {
        let com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
        let r = com.ok().and_then(|()| recycle(&file, owner));
        if com.is_ok() {
            unsafe { CoUninitialize() };
        }
        r
    })
    .join()
    .map_err(|_| "the delete thread panicked".to_string())?;
    // A refused warning and a file in use can both end without an error, so the disk has the last word. core/history.ts reads this text.
    if path.exists() {
        return Err(match done {
            // For a file in use the shell's error comes without a text.
            Err(e) if !e.message().trim().is_empty() => format!("still there: {}", e.message()),
            _ => "still there".into(),
        });
    }
    Ok(true)
}

#[tauri::command]
pub async fn trash_file(window: tauri::WebviewWindow, path: String) -> Result<bool, String> {
    let owner = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    tauri::async_runtime::spawn_blocking(move || trash_file_inner(Path::new(&path), owner)).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("dlp-trash-{name}-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn only_takes_an_existing_file() {
        let dir = scratch("refuse");
        assert!(trash_file_inner(Path::new("x.mp4"), 0).is_err());
        assert!(trash_file_inner(&dir, 0).is_err());
        assert_eq!(trash_file_inner(&dir.join("gone.mp4"), 0), Ok(false));
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn keeps_a_file_another_program_holds() {
        let dir = scratch("held");
        let file = dir.join("held.mp4");
        fs::write(&file, b"x").unwrap();
        {
            use std::os::windows::fs::OpenOptionsExt;
            let _held = fs::OpenOptions::new().read(true).share_mode(0).open(&file).unwrap();
            assert!(trash_file_inner(&file, 0).unwrap_err().starts_with("still there"));
            assert!(file.exists());
        }
        fs::remove_dir_all(dir).unwrap();
    }

    /// Leaves an item in the real Recycle Bin: `cargo test --lib -- --ignored recycles`.
    #[test]
    #[ignore]
    fn recycles_a_file() {
        let file = scratch("real").join("dlp-studio 回收站测试.txt");
        fs::write(&file, b"x").unwrap();
        assert_eq!(trash_file_inner(&file, 0), Ok(true));
        assert!(!file.exists());
    }
}