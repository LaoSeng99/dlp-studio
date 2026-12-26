use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::ipc::Channel;
use tauri::State;
use tokio::io::AsyncWriteExt;

use crate::runner::Runner;

static VERSIONS_LOCK: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Dep {
    YtDlp,
    Ffmpeg,
    Deno,
}

impl Dep {
    pub const ALL: [Dep; 3] = [Dep::YtDlp, Dep::Ffmpeg, Dep::Deno];

    fn repo(self) -> &'static str {
        match self {
            Dep::YtDlp => "yt-dlp/yt-dlp",
            Dep::Ffmpeg => "yt-dlp/FFmpeg-Builds",
            Dep::Deno => "denoland/deno",
        }
    }

    fn asset(self) -> &'static str {
        match self {
            Dep::YtDlp => "yt-dlp_win.zip",
            Dep::Ffmpeg => "ffmpeg-master-latest-win64-gpl-shared.zip",
            Dep::Deno => "deno-x86_64-pc-windows-msvc.zip",
        }
    }

    pub fn dir(self) -> &'static str {
        match self {
            Dep::YtDlp => "yt-dlp",
            Dep::Ffmpeg => "ffmpeg",
            Dep::Deno => "deno",
        }
    }

    fn exe(self) -> &'static str {
        match self {
            Dep::YtDlp => "yt-dlp.exe",
            Dep::Ffmpeg => "ffmpeg.exe",
            Dep::Deno => "deno.exe",
        }
    }

    pub fn exe_path(self, root: &Path) -> PathBuf {
        root.join(self.dir()).join(self.exe())
    }

    /// Maps a zip entry to its path under the dep's dir, or None to skip it.
    fn keep(self, entry: &Path) -> Option<PathBuf> {
        let parts: Vec<&str> = entry.iter().filter_map(|c| c.to_str()).collect();
        match self {
            Dep::YtDlp => Some(entry.to_path_buf()),
            Dep::Deno => (parts == ["deno.exe"]).then(|| entry.to_path_buf()),
            Dep::Ffmpeg => match parts.as_slice() {
                [_, "bin", file] => {
                    let lower = file.to_ascii_lowercase();
                    let wanted = lower == "ffmpeg.exe" || lower == "ffprobe.exe" || lower.ends_with(".dll");
                    wanted.then(|| PathBuf::from(file))
                }
                _ => None,
            },
        }
    }
}

pub fn bin_dir() -> Result<PathBuf, String> {
    Ok(crate::paths::root()?.join("bin"))
}

#[derive(Deserialize)]
struct Release {
    tag_name: String,
    published_at: Option<String>,
    assets: Vec<Asset>,
}

#[derive(Deserialize)]
struct Asset {
    name: String,
    size: u64,
    digest: Option<String>,
    browser_download_url: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Resolved {
    pub tag: String,
    pub published_at: Option<String>,
    pub asset: String,
    pub digest: String,
    pub size: u64,
    #[serde(skip)]
    url: String,
}

fn pick(dep: Dep, release: Release) -> Result<Resolved, String> {
    let name = dep.asset();
    let asset = release
        .assets
        .into_iter()
        .find(|a| a.name == name)
        .ok_or_else(|| format!("{} release {} has no asset {name}", dep.repo(), release.tag_name))?;
    let digest = asset
        .digest
        .filter(|d| d.starts_with("sha256:"))
        .ok_or_else(|| format!("asset {name} has no sha256 digest"))?;
    Ok(Resolved {
        tag: release.tag_name,
        published_at: release.published_at,
        asset: asset.name,
        digest: digest.to_ascii_lowercase(),
        size: asset.size,
        url: asset.browser_download_url,
    })
}

fn client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder().user_agent("dlp-studio").build().map_err(|e| e.to_string())
}

/// None when the repo has no release.
async fn latest_release(client: &reqwest::Client, repo: &str) -> Result<Option<Release>, String> {
    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let resp = client
        .get(&url)
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|e| format!("cannot reach GitHub: {e}"))?;
    let status = resp.status();
    if status == 403 || status == 429 {
        return Err(format!("GitHub API rate limit hit ({status}), try again later"));
    }
    if status == 404 {
        return Ok(None);
    }
    if !status.is_success() {
        return Err(format!("GitHub API {url} returned {status}"));
    }
    resp.json().await.map(Some).map_err(|e| format!("bad release JSON: {e}"))
}

async fn resolve(client: &reqwest::Client, dep: Dep) -> Result<Resolved, String> {
    let release = latest_release(client, dep.repo()).await?;
    pick(dep, release.ok_or_else(|| format!("GitHub API returned no release for {}", dep.repo()))?)
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum DepEvent {
    Resolved { tag: String, size: u64 },
    Progress { downloaded: u64, total: u64 },
    Verifying,
    Extracting,
}

async fn download(
    client: &reqwest::Client,
    r: &Resolved,
    part: &Path,
    emit: &(dyn Fn(DepEvent) + Send + Sync),
) -> Result<String, String> {
    let mut resp = client
        .get(&r.url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("download {}: {e}", r.asset))?;
    let total = resp.content_length().unwrap_or(r.size);
    let mut file = tokio::fs::File::create(part).await.map_err(|e| format!("create {}: {e}", part.display()))?;
    let mut hasher = Sha256::new();
    let mut downloaded = 0u64;
    let mut last = Instant::now();
    while let Some(chunk) = resp.chunk().await.map_err(|e| format!("download {}: {e}", r.asset))? {
        hasher.update(&chunk);
        file.write_all(&chunk).await.map_err(|e| format!("write {}: {e}", part.display()))?;
        downloaded += chunk.len() as u64;
        if last.elapsed() >= Duration::from_millis(100) {
            emit(DepEvent::Progress { downloaded, total });
            last = Instant::now();
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    emit(DepEvent::Progress { downloaded, total });
    Ok(hex::encode(hasher.finalize()))
}

fn verify(actual_hex: &str, expected: &str) -> Result<(), String> {
    let actual = format!("sha256:{actual_hex}");
    if actual.eq_ignore_ascii_case(expected) {
        Ok(())
    } else {
        Err(format!("checksum mismatch: expected {expected}, got {actual}"))
    }
}

fn extract(zip_path: &Path, dest: &Path, dep: Dep) -> Result<(), String> {
    let _ = fs::remove_dir_all(dest);
    fs::create_dir_all(dest).map_err(|e| e.to_string())?;
    let file = fs::File::open(zip_path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("open zip: {e}"))?;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| format!("read zip: {e}"))?;
        if entry.is_dir() {
            continue;
        }
        let name = entry.name().map(|n| n.into_owned()).unwrap_or_default();
        let rel = entry.enclosed_name().ok_or_else(|| format!("unsafe path in zip: {name}"))?;
        let Some(out_rel) = dep.keep(&rel) else { continue };
        let out = dest.join(out_rel);
        if let Some(parent) = out.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let mut f = fs::File::create(&out).map_err(|e| format!("create {}: {e}", out.display()))?;
        io::copy(&mut entry, &mut f).map_err(|e| format!("extract {name}: {e}"))?;
    }
    if !dest.join(dep.exe()).is_file() {
        return Err(format!("{} not found in {}", dep.exe(), zip_path.display()));
    }
    Ok(())
}

fn swap(staging: &Path, target: &Path, old: &Path) -> Result<(), String> {
    if old.exists() {
        fs::remove_dir_all(old).map_err(|e| format!("remove {}: {e}", old.display()))?;
    }
    if target.exists() {
        if let Some(parent) = old.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::rename(target, old).map_err(|e| format!("move {} aside: {e}", target.display()))?;
    }
    if let Err(e) = fs::rename(staging, target) {
        if old.exists() {
            let _ = fs::rename(old, target);
        }
        return Err(format!("install {}: {e}", target.display()));
    }
    let _ = fs::remove_dir_all(old);
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    pub tag: String,
    pub published_at: Option<String>,
    pub asset: String,
    pub digest: String,
}

fn read_versions(root: &Path) -> BTreeMap<Dep, Installed> {
    fs::read(root.join("versions.json"))
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn record_version(root: &Path, dep: Dep, r: &Resolved) -> Result<(), String> {
    let _guard = VERSIONS_LOCK.lock().unwrap();
    let mut all = read_versions(root);
    all.insert(dep, Installed {
        tag: r.tag.clone(),
        published_at: r.published_at.clone(),
        asset: r.asset.clone(),
        digest: r.digest.clone(),
    });
    let tmp = root.join("versions.json.tmp");
    let json = serde_json::to_vec_pretty(&all).map_err(|e| e.to_string())?;
    fs::write(&tmp, json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, root.join("versions.json")).map_err(|e| e.to_string())
}

pub async fn install(root: &Path, dep: Dep, emit: &(dyn Fn(DepEvent) + Send + Sync)) -> Result<Resolved, String> {
    let part = root.join("tmp").join(format!("{}.part", dep.asset()));
    let staging = root.join(".staging").join(dep.dir());
    let old = root.join(".old").join(dep.dir());
    let _ = fs::remove_file(&part);
    let _ = fs::remove_dir_all(&staging);
    let _ = fs::remove_dir_all(&old);
    fs::create_dir_all(part.parent().unwrap()).map_err(|e| e.to_string())?;

    let client = client()?;
    let r = resolve(&client, dep).await?;
    emit(DepEvent::Resolved { tag: r.tag.clone(), size: r.size });

    let result = async {
        let hex = download(&client, &r, &part, emit).await?;
        emit(DepEvent::Verifying);
        verify(&hex, &r.digest)?;
        emit(DepEvent::Extracting);
        let (zip, dest) = (part.clone(), staging.clone());
        tauri::async_runtime::spawn_blocking(move || extract(&zip, &dest, dep))
            .await
            .map_err(|e| e.to_string())??;
        swap(&staging, &root.join(dep.dir()), &old)
    }
    .await;

    let _ = fs::remove_file(&part);
    if result.is_err() {
        let _ = fs::remove_dir_all(&staging);
    }
    result?;
    record_version(root, dep, &r)?;
    Ok(r)
}

#[derive(Default)]
pub struct DepsState {
    installing: Mutex<HashSet<Dep>>,
}

impl DepsState {
    pub fn is_busy(&self) -> bool {
        !self.installing.lock().unwrap().is_empty()
    }
}

struct InstallingGuard<'a>(&'a DepsState, Dep);

impl Drop for InstallingGuard<'_> {
    fn drop(&mut self) {
        self.0.installing.lock().unwrap().remove(&self.1);
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DepStatus {
    dep: Dep,
    installed: bool,
    version: Option<Installed>,
}

#[tauri::command]
pub fn deps_status() -> Result<Vec<DepStatus>, String> {
    let root = bin_dir()?;
    let mut versions = read_versions(&root);
    Ok(Dep::ALL
        .iter()
        .map(|&dep| DepStatus { dep, installed: dep.exe_path(&root).is_file(), version: versions.remove(&dep) })
        .collect())
}

#[tauri::command]
pub async fn deps_install(
    state: State<'_, DepsState>,
    runner: State<'_, Runner>,
    dep: Dep,
    on_event: Channel<DepEvent>,
) -> Result<Resolved, String> {
    if !state.installing.lock().unwrap().insert(dep) {
        return Err(format!("{} is already being installed", dep.dir()));
    }
    let _guard = InstallingGuard(&state, dep);
    // Mark busy before checking idle; run_job checks busy under the jobs lock (see runner::run_job).
    if !runner.is_idle() {
        return Err("downloads are running, install after the queue is idle".into());
    }
    let root = bin_dir()?;
    install(&root, dep, &move |ev| {
        let _ = on_event.send(ev);
    })
    .await
}

#[tauri::command]
pub async fn deps_latest(dep: Dep) -> Result<Resolved, String> {
    resolve(&client()?, dep).await
}

/// The tag of this app's own latest release.
#[tauri::command]
pub async fn app_latest() -> Result<Option<String>, String> {
    Ok(latest_release(&client()?, "LaoSeng99/dlp-studio").await?.map(|r| r.tag_name))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::write::SimpleFileOptions;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("dlp-studio-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn make_zip(path: &Path, entries: &[&str]) {
        let mut w = zip::ZipWriter::new(fs::File::create(path).unwrap());
        for name in entries {
            w.start_file(*name, SimpleFileOptions::default()).unwrap();
            w.write_all(name.as_bytes()).unwrap();
        }
        w.finish().unwrap();
    }

    fn files(dir: &Path) -> Vec<String> {
        let mut out: Vec<String> = fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().into_string().unwrap()).collect();
        out.sort();
        out
    }

    fn release(assets: serde_json::Value) -> Release {
        serde_json::from_value(serde_json::json!({
            "tag_name": "2026.12.06", "published_at": "2026-12-06T00:00:00Z", "assets": assets
        }))
        .unwrap()
    }

    #[test]
    fn pick_matches_exact_asset_name() {
        let r = release(serde_json::json!([
            { "name": "yt-dlp_win_x86.zip", "size": 1, "digest": "sha256:aa", "browser_download_url": "u1" },
            { "name": "yt-dlp_win.zip", "size": 2, "digest": "sha256:BB", "browser_download_url": "u2" }
        ]));
        let p = pick(Dep::YtDlp, r).unwrap();
        assert_eq!((p.asset.as_str(), p.size, p.digest.as_str(), p.url.as_str()), ("yt-dlp_win.zip", 2, "sha256:bb", "u2"));
    }

    #[test]
    fn pick_rejects_missing_asset_or_digest() {
        let none = release(serde_json::json!([]));
        assert!(pick(Dep::Deno, none).unwrap_err().contains("deno-x86_64-pc-windows-msvc.zip"));
        let null = release(serde_json::json!([
            { "name": "yt-dlp_win.zip", "size": 2, "digest": null, "browser_download_url": "u" }
        ]));
        assert!(pick(Dep::YtDlp, null).unwrap_err().contains("digest"));
    }

    #[test]
    fn verify_compares_sha256_case_insensitively() {
        assert!(verify("abcd", "sha256:ABCD").is_ok());
        assert!(verify("abcd", "sha256:abce").unwrap_err().contains("mismatch"));
    }

    #[test]
    fn ffmpeg_extract_keeps_only_binaries() {
        let dir = scratch("ffmpeg");
        let zip = dir.join("f.zip");
        make_zip(&zip, &[
            "ffmpeg-x/bin/ffmpeg.exe",
            "ffmpeg-x/bin/ffprobe.exe",
            "ffmpeg-x/bin/avcodec-63.dll",
            "ffmpeg-x/bin/ffplay.exe",
            "ffmpeg-x/doc/ffmpeg.html",
            "ffmpeg-x/lib/avcodec.lib",
            "ffmpeg-x/LICENSE.txt",
        ]);
        extract(&zip, &dir.join("out"), Dep::Ffmpeg).unwrap();
        assert_eq!(files(&dir.join("out")), ["avcodec-63.dll", "ffmpeg.exe", "ffprobe.exe"]);
    }

    #[test]
    fn ytdlp_extract_keeps_tree() {
        let dir = scratch("ytdlp");
        let zip = dir.join("y.zip");
        make_zip(&zip, &["yt-dlp.exe", "_internal/python314.dll"]);
        extract(&zip, &dir.join("out"), Dep::YtDlp).unwrap();
        assert!(dir.join("out").join("_internal").join("python314.dll").is_file());
    }

    #[test]
    fn extract_rejects_zip_slip_and_missing_exe() {
        let dir = scratch("slip");
        let zip = dir.join("evil.zip");
        make_zip(&zip, &["deno.exe", "../evil.exe"]);
        assert!(extract(&zip, &dir.join("out"), Dep::Deno).unwrap_err().contains("unsafe path"));
        assert!(!dir.join("evil.exe").exists());

        let empty = dir.join("empty.zip");
        make_zip(&empty, &["readme.txt"]);
        assert!(extract(&empty, &dir.join("out2"), Dep::Deno).unwrap_err().contains("deno.exe not found"));
    }

    #[test]
    fn swap_replaces_existing_dir_and_cleans_old() {
        let dir = scratch("swap");
        let (staging, target, old) = (dir.join("staging"), dir.join("target"), dir.join(".old").join("target"));
        fs::create_dir_all(&staging).unwrap();
        fs::write(staging.join("new.txt"), "n").unwrap();
        swap(&staging, &target, &old).unwrap();
        assert_eq!(files(&target), ["new.txt"]);

        fs::create_dir_all(&staging).unwrap();
        fs::write(staging.join("newer.txt"), "n").unwrap();
        swap(&staging, &target, &old).unwrap();
        assert_eq!(files(&target), ["newer.txt"]);
        assert!(!old.exists() && !staging.exists());
    }

    /// Windows lets a dir be renamed while an exe inside runs, so swap cannot be the guard.
    #[test]
    fn swap_succeeds_even_while_exe_is_running() {
        let dir = scratch("inuse");
        let (staging, target, old) = (dir.join("staging"), dir.join("target"), dir.join(".old").join("target"));
        fs::create_dir_all(&staging).unwrap();
        fs::create_dir_all(&target).unwrap();
        let sys = PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32");
        fs::copy(sys.join("ping.exe"), target.join("ping.exe")).unwrap();
        let mut child = std::process::Command::new(target.join("ping.exe"))
            .args(["-n", "10", "127.0.0.1"])
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        fs::write(staging.join("new.txt"), "n").unwrap();
        let result = swap(&staging, &target, &old);
        let _ = child.kill();
        let _ = child.wait();
        result.unwrap();
        assert_eq!(files(&target), ["new.txt"]);
        assert!(old.join("ping.exe").is_file());
    }

    #[test]
    fn versions_roundtrip_and_tolerate_corruption() {
        let dir = scratch("versions");
        fs::write(dir.join("versions.json"), "{not json").unwrap();
        assert!(read_versions(&dir).is_empty());
        let r = Resolved {
            tag: "v1".into(),
            published_at: None,
            asset: "a.zip".into(),
            digest: "sha256:aa".into(),
            size: 1,
            url: String::new(),
        };
        record_version(&dir, Dep::Ffmpeg, &r).unwrap();
        assert_eq!(read_versions(&dir)[&Dep::Ffmpeg].tag, "v1");
    }

    /// Real network install. Run with: cargo test -- --ignored
    /// Root defaults to a temp dir; set DLP_TEST_ROOT to keep the files.
    #[test]
    #[ignore]
    fn real_install_all_and_run_ytdlp() {
        use crate::runner::{spawn_process, RunEvent};
        let root = std::env::var_os("DLP_TEST_ROOT").map(PathBuf::from).unwrap_or_else(|| scratch("real"));

        tauri::async_runtime::block_on(async {
            let tasks: Vec<_> = Dep::ALL
                .iter()
                .map(|&dep| {
                    let root = root.clone();
                    tauri::async_runtime::spawn(async move { install(&root, dep, &|_| {}).await })
                })
                .collect();
            for t in tasks {
                t.await.unwrap().unwrap();
            }
        });
        assert_eq!(read_versions(&root).len(), 3);

        let bin = root.to_string_lossy().to_string();
        let args: Vec<String> = [
            "--ignore-config", "--no-plugin-dirs",
            "--ffmpeg-location", &format!("{bin}\\ffmpeg"),
            "--no-js-runtimes", "--js-runtimes", &format!("deno:{bin}\\deno\\deno.exe"),
            "--cache-dir", &format!("{bin}\\..\\cache"),
            "--encoding", "utf-8", "-v", "--simulate", "--no-playlist",
            "https://www.youtube.com/watch?v=aqz-KE-bpKQ",
        ]
        .map(String::from)
        .into();
        let (tx, rx) = std::sync::mpsc::channel();
        let tx = Mutex::new(tx);
        spawn_process(&Dep::YtDlp.exe_path(&root), &args, std::sync::Arc::new(move |ev| {
            let _ = tx.lock().unwrap().send(ev);
        }))
        .unwrap();
        let mut text = String::new();
        let mut code = None;
        while let Ok(ev) = rx.recv_timeout(Duration::from_secs(120)) {
            match ev {
                RunEvent::Line { text: t, .. } => text.push_str(&format!("{t}\n")),
                RunEvent::Exit { code: c, .. } => {
                    code = c;
                    break;
                }
            }
        }
        assert_eq!(code, Some(0), "{text}");
        assert!(text.contains("exe versions: ffmpeg"), "{text}");
        assert!(text.contains("JS runtimes: deno-"), "{text}");
    }
}
