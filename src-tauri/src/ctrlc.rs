use windows_sys::Win32::System::Console::{AttachConsole, CTRL_C_EVENT, FreeConsole, GenerateConsoleCtrlEvent, SetConsoleCtrlHandler};

pub const FLAG: &str = "--send-ctrl-c";

/// Sends Ctrl+C to every process on `pid`'s console so yt-dlp lets ffmpeg finish the recording (stage3-io.md live D).
/// Ignoring Ctrl+C first keeps the sender alive; it is inherited by children (live G), so only a short-lived
/// process may call this, never the app itself.
pub fn send_ctrl_c(pid: u32) -> Result<(), String> {
    unsafe {
        FreeConsole();
        if AttachConsole(pid) == 0 {
            return Err(format!("AttachConsole({pid}): {}", std::io::Error::last_os_error()));
        }
        SetConsoleCtrlHandler(None, 1);
        let sent = GenerateConsoleCtrlEvent(CTRL_C_EVENT, 0);
        let err = std::io::Error::last_os_error();
        FreeConsole();
        if sent == 0 {
            return Err(format!("GenerateConsoleCtrlEvent: {err}"));
        }
    }
    Ok(())
}

/// Children inherit "ignore Ctrl+C" (stage3-io.md live G). A launcher that set it on us, e.g. via CREATE_NEW_PROCESS_GROUP,
/// would make every yt-dlp we spawn deaf to stop-and-save, so the app clears it at startup.
pub fn allow_ctrl_c_in_children() {
    unsafe {
        SetConsoleCtrlHandler(None, 0);
    }
}

/// `dlp-studio.exe --send-ctrl-c <pid>` runs only this and exits; main() checks it before starting the app.
pub fn entry(args: &[String]) -> Option<i32> {
    if args.get(1).map(String::as_str) != Some(FLAG) {
        return None;
    }
    let Some(pid) = args.get(2).and_then(|p| p.parse::<u32>().ok()) else {
        return Some(2);
    };
    Some(if send_ctrl_c(pid).is_ok() { 0 } else { 1 })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const ENV: &str = "DLP_SEND_CTRL_C_PID";

    #[test]
    fn entry_ignores_other_args_and_rejects_a_bad_pid() {
        assert_eq!(entry(&["x".into()]), None);
        assert_eq!(entry(&["x".into(), "--other".into()]), None);
        assert_eq!(entry(&["x".into(), FLAG.into(), "abc".into()]), Some(2));
    }

    /// The re-exec half of the next test: runs only when the parent sets the env var.
    #[test]
    fn sender_child() {
        if let Ok(pid) = std::env::var(ENV) {
            std::process::exit(if send_ctrl_c(pid.parse().unwrap()).is_ok() { 0 } else { 1 });
        }
    }

    /// A console-less sender (CREATE_NO_WINDOW, then FreeConsole) stops a child running on its own hidden console,
    /// the way the app's runner spawns yt-dlp.
    #[test]
    fn ctrl_c_from_a_short_lived_process_stops_the_child() {
        allow_ctrl_c_in_children();
        let mut child = Command::new(std::env::var_os("SystemRoot").map(std::path::PathBuf::from).unwrap().join("System32\\ping.exe"))
            .args(["-n", "30", "127.0.0.1"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        std::thread::sleep(Duration::from_millis(500));

        let sender = Command::new(std::env::current_exe().unwrap())
            .args(["ctrlc::tests::sender_child", "--exact", "--nocapture"])
            .env(ENV, child.id().to_string())
            .creation_flags(CREATE_NO_WINDOW)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .unwrap();
        assert!(sender.success(), "sender failed: {sender:?}");

        let deadline = Instant::now() + Duration::from_secs(10);
        loop {
            if child.try_wait().unwrap().is_some() {
                break;
            }
            if Instant::now() > deadline {
                let _ = child.kill();
                panic!("ping kept running after Ctrl+C");
            }
            std::thread::sleep(Duration::from_millis(100));
        }
    }
}
