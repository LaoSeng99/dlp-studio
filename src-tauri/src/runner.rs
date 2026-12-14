use std::collections::HashMap;
use std::io::{BufRead, BufReader, ErrorKind, Read};
use std::os::windows::io::AsRawHandle;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;

use serde::{Deserialize, Serialize};
use tauri::ipc::Channel;
use tauri::State;
use win32job::{ExtendedLimitInfo, Job};

use crate::deps::{bin_dir, Dep, DepsState};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Stream {
    Stdout,
    Stderr,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum RunEvent {
    Line { stream: Stream, text: String },
    Exit { code: Option<i32>, cancelled: bool },
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Tool {
    YtDlp,
    Ffprobe,
    Ffmpeg,
}

/// Every tool comes from the bin dir by absolute path, never from PATH (ADR-0003).
fn tool_path(tool: Tool) -> Result<PathBuf, String> {
    let bin = bin_dir()?;
    Ok(match tool {
        Tool::YtDlp => Dep::YtDlp.exe_path(&bin),
        Tool::Ffmpeg => Dep::Ffmpeg.exe_path(&bin),
        Tool::Ffprobe => bin.join(Dep::Ffmpeg.dir()).join("ffprobe.exe"),
    })
}

fn minimal_path() -> PathBuf {
    let root = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
    PathBuf::from(root).join("System32")
}

/// A bare CR also ends a line, because ffmpeg separates its live stats that way. CRLF counts once.
pub(crate) fn read_lines(mut reader: impl BufRead, mut on_line: impl FnMut(String)) {
    let mut line = Vec::new();
    let mut after_cr = false;
    loop {
        let chunk = match reader.fill_buf() {
            Ok([]) => break,
            Ok(c) => c,
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(_) => break,
        };
        for &b in chunk {
            match b {
                b'\n' if after_cr => {}
                b'\r' | b'\n' => {
                    on_line(String::from_utf8_lossy(&line).into_owned());
                    line.clear();
                }
                _ => line.push(b),
            }
            after_cr = b == b'\r';
        }
        let n = chunk.len();
        reader.consume(n);
    }
    if !line.is_empty() {
        on_line(String::from_utf8_lossy(&line).into_owned());
    }
}

fn pump<R: Read>(src: R, stream: Stream, emit: Arc<dyn Fn(RunEvent) + Send + Sync>) {
    read_lines(BufReader::new(src), |text| emit(RunEvent::Line { stream, text }));
}

pub struct JobHandle {
    job: Mutex<Option<Job>>,
    cancelled: AtomicBool,
    pid: u32,
}

impl JobHandle {
    /// Closing the job handle kills the whole process tree (kill-on-close).
    pub fn cancel(&self) -> bool {
        self.cancelled.store(true, Ordering::SeqCst);
        self.job.lock().unwrap().take().is_some()
    }
}

pub fn spawn_process(
    exe: &Path,
    args: &[String],
    emit: Arc<dyn Fn(RunEvent) + Send + Sync>,
) -> Result<Arc<JobHandle>, String> {
    let mut info = ExtendedLimitInfo::new();
    info.limit_kill_on_job_close();
    let job = Job::create_with_limit_info(&info).map_err(|e| format!("create job: {e}"))?;

    let mut child = Command::new(exe)
        .args(args)
        .env("PATH", minimal_path())
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("spawn {}: {e}", exe.display()))?;

    // Gap between spawn and assign is an accepted race, see ADR-0003.
    if let Err(e) = job.assign_process(child.as_raw_handle() as isize) {
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("assign job: {e}"));
    }

    let handle = Arc::new(JobHandle { job: Mutex::new(Some(job)), cancelled: AtomicBool::new(false), pid: child.id() });

    let stdout = child.stdout.take().unwrap();
    let stderr = child.stderr.take().unwrap();
    let out = {
        let emit = emit.clone();
        thread::spawn(move || pump(stdout, Stream::Stdout, emit))
    };
    let err = {
        let emit = emit.clone();
        thread::spawn(move || pump(stderr, Stream::Stderr, emit))
    };

    let waiter = handle.clone();
    thread::spawn(move || {
        let _ = out.join();
        let _ = err.join();
        let code = child.wait().ok().and_then(|s| s.code());
        waiter.job.lock().unwrap().take();
        let cancelled = waiter.cancelled.load(Ordering::SeqCst);
        emit(RunEvent::Exit { code, cancelled });
    });

    Ok(handle)
}

#[derive(Default)]
pub struct Runner {
    jobs: Arc<Mutex<HashMap<String, Arc<JobHandle>>>>,
}

impl Runner {
    pub fn is_idle(&self) -> bool {
        self.jobs.lock().unwrap().is_empty()
    }

    /// Jobs leave the map on their Exit event, not here.
    pub fn cancel_all(&self) -> usize {
        let handles: Vec<_> = self.jobs.lock().unwrap().values().cloned().collect();
        handles.iter().filter(|h| h.cancel()).count()
    }
}

#[tauri::command]
pub async fn run_job(
    runner: State<'_, Runner>,
    deps: State<'_, DepsState>,
    id: String,
    tool: Tool,
    args: Vec<String>,
    on_event: Channel<RunEvent>,
) -> Result<(), String> {
    let exe = tool_path(tool)?;
    if !exe.is_file() {
        return Err(format!("not found: {}", exe.display()));
    }

    // Hold the lock across spawn+insert so a fast Exit cannot remove before insert.
    let mut jobs = runner.jobs.lock().unwrap();
    if deps.is_busy() {
        return Err("dependencies are being updated, try again after they finish".into());
    }
    if jobs.contains_key(&id) {
        return Err(format!("duplicate job id: {id}"));
    }
    let map = runner.jobs.clone();
    let key = id.clone();
    let emit: Arc<dyn Fn(RunEvent) + Send + Sync> = Arc::new(move |ev| {
        if matches!(ev, RunEvent::Exit { .. }) {
            map.lock().unwrap().remove(&key);
        }
        let _ = on_event.send(ev);
    });
    let handle = spawn_process(&exe, &args, emit)?;
    jobs.insert(id, handle);
    Ok(())
}

#[tauri::command]
pub fn cancel_job(runner: State<'_, Runner>, id: String) -> bool {
    let handle = runner.jobs.lock().unwrap().get(&id).cloned();
    handle.is_some_and(|h| h.cancel())
}

/// Resolves once the killed jobs have exited (at most 5 s): after a webview reload the restored queue reuses their ids.
#[tauri::command]
pub async fn cancel_all(runner: State<'_, Runner>) -> Result<usize, String> {
    let n = runner.cancel_all();
    for _ in 0..100 {
        if runner.jobs.lock().unwrap().is_empty() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    Ok(n)
}

/// Live "stop and save": Ctrl+C from a short-lived copy of this exe, so yt-dlp finishes normally (see ctrlc.rs).
/// Resolves once the signal is sent; the job's Exit event arrives as usual.
#[tauri::command]
pub async fn stop_job(runner: State<'_, Runner>, id: String) -> Result<bool, String> {
    let Some(pid) = runner.jobs.lock().unwrap().get(&id).map(|h| h.pid) else {
        return Ok(false);
    };
    let exe = std::env::current_exe().map_err(|e| format!("current exe: {e}"))?;
    let status = Command::new(exe)
        .args([crate::ctrlc::FLAG, &pid.to_string()])
        .creation_flags(CREATE_NO_WINDOW)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|e| format!("spawn sender: {e}"))?;
    if !status.success() {
        return Err(format!("Ctrl+C was not delivered ({status})"));
    }
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::mpsc;
    use std::time::{Duration, Instant};

    fn collector() -> (Arc<dyn Fn(RunEvent) + Send + Sync>, mpsc::Receiver<RunEvent>) {
        let (tx, rx) = mpsc::channel();
        let tx = Mutex::new(tx);
        (Arc::new(move |ev| { let _ = tx.lock().unwrap().send(ev); }), rx)
    }

    fn sys(exe: &str) -> PathBuf {
        minimal_path().join(exe)
    }

    fn powershell() -> PathBuf {
        minimal_path().join("WindowsPowerShell\\v1.0\\powershell.exe")
    }

    fn drain(rx: &mpsc::Receiver<RunEvent>) -> Vec<RunEvent> {
        let mut out = Vec::new();
        while let Ok(ev) = rx.recv_timeout(Duration::from_secs(20)) {
            let done = matches!(ev, RunEvent::Exit { .. });
            out.push(ev);
            if done {
                break;
            }
        }
        out
    }

    fn alive(pid: u32) -> bool {
        let script = format!("if (Get-Process -Id {pid} -ErrorAction SilentlyContinue) {{ exit 1 }} else {{ exit 0 }}");
        let status = Command::new(powershell()).args(["-NoProfile", "-Command", &script]).status().unwrap();
        status.code() == Some(1)
    }

    fn lines(bytes: &[u8], capacity: usize) -> Vec<String> {
        let mut out = Vec::new();
        read_lines(BufReader::with_capacity(capacity, bytes), |l| out.push(l));
        out
    }

    #[test]
    fn read_lines_splits_on_lf_cr_and_crlf() {
        for cap in [1, 2, 3, 8192] {
            assert_eq!(lines("下载完成\r\n".as_bytes(), cap), ["下载完成"], "cap {cap}");
            assert_eq!(lines(b"a\nb\n", cap), ["a", "b"]);
            assert_eq!(lines(b"no-newline", cap), ["no-newline"]);
            assert_eq!(lines(b"x\xffy\n", cap), ["x\u{fffd}y"]);
            assert_eq!(lines(b"\r\n\n", cap), ["", ""]);
            assert_eq!(
                lines(b"frame= 1 time=00:00:01\rframe= 2 time=00:00:02\r[http] Opening\n", cap),
                ["frame= 1 time=00:00:01", "frame= 2 time=00:00:02", "[http] Opening"]
            );
        }
    }

    #[test]
    fn read_lines_keeps_utf8_split_across_chunks() {
        assert_eq!(lines("片段\r\n".as_bytes(), 1), ["片段"]);
    }

    #[test]
    fn forwards_lines_then_exit_code() {
        let (emit, rx) = collector();
        let args: Vec<String> = ["/c", "echo a& echo b 1>&2& exit 3"].map(String::from).into();
        spawn_process(&sys("cmd.exe"), &args, emit).unwrap();
        let evs = drain(&rx);
        assert_eq!(evs.last(), Some(&RunEvent::Exit { code: Some(3), cancelled: false }));
        assert!(evs.contains(&RunEvent::Line { stream: Stream::Stdout, text: "a".into() }));
        assert!(evs.contains(&RunEvent::Line { stream: Stream::Stderr, text: "b ".into() }));
    }

    #[test]
    fn spawn_error_is_reported() {
        let (emit, _rx) = collector();
        assert!(spawn_process(Path::new("C:\\nope\\missing.exe"), &[], emit).is_err());
    }

    #[test]
    fn cancel_kills_grandchild() {
        let (emit, rx) = collector();
        let script = "$p = Start-Process ping.exe -ArgumentList '-n','60','127.0.0.1' -PassThru -NoNewWindow; Write-Output ('PID=' + $p.Id); Start-Sleep 60";
        let args: Vec<String> = ["-NoProfile", "-Command", script].map(String::from).into();
        let handle = spawn_process(&powershell(), &args, emit).unwrap();

        let pid: u32 = loop {
            match rx.recv_timeout(Duration::from_secs(20)).expect("no pid line") {
                RunEvent::Line { text, .. } if text.starts_with("PID=") => break text[4..].trim().parse().unwrap(),
                RunEvent::Exit { .. } => panic!("exited before printing pid"),
                _ => {}
            }
        };
        assert!(alive(pid), "grandchild should be running");

        assert!(handle.cancel());
        let evs = drain(&rx);
        assert!(matches!(evs.last(), Some(RunEvent::Exit { cancelled: true, .. })));

        let deadline = Instant::now() + Duration::from_secs(5);
        while alive(pid) {
            assert!(Instant::now() < deadline, "grandchild {pid} survived cancel");
            thread::sleep(Duration::from_millis(200));
        }
        assert!(!handle.cancel());
    }

    #[test]
    fn cancel_all_counts_only_live_jobs() {
        let runner = Runner::default();
        let args: Vec<String> = ["/c", "ping -n 30 127.0.0.1 >nul"].map(String::from).into();
        let mut receivers = Vec::new();
        for id in ["a", "b"] {
            let (emit, rx) = collector();
            let handle = spawn_process(&sys("cmd.exe"), &args, emit).unwrap();
            runner.jobs.lock().unwrap().insert(id.into(), handle);
            receivers.push(rx);
        }

        assert_eq!(runner.cancel_all(), 2);
        for rx in &receivers {
            assert!(matches!(drain(rx).last(), Some(RunEvent::Exit { cancelled: true, .. })));
        }
        assert_eq!(runner.cancel_all(), 0);
    }
}
