use serde::Serialize;
use std::path::PathBuf;

pub fn root() -> Result<PathBuf, String> {
    let base = std::env::var_os("LOCALAPPDATA").ok_or("LOCALAPPDATA is not set")?;
    Ok(PathBuf::from(base).join("dlp-studio"))
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AppPaths {
    pub root: String,
    pub bin: String,
    pub cache: String,
    pub archives: String,
    pub db: String,
    pub db_url: String,
}

pub fn app_paths_inner() -> Result<AppPaths, String> {
    let root = root()?;
    let db = root.join("data.db");
    let s = |p: PathBuf| p.to_string_lossy().into_owned();
    Ok(AppPaths {
        bin: s(root.join("bin")),
        cache: s(root.join("cache")),
        archives: s(root.join("archives")),
        db_url: format!("sqlite:{}", db.to_string_lossy()),
        db: s(db),
        root: s(root),
    })
}

#[tauri::command]
pub fn app_paths() -> Result<AppPaths, String> {
    app_paths_inner()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn db_url_is_absolute_sqlite_url_under_root() {
        let p = app_paths_inner().unwrap();
        assert!(p.db_url.starts_with("sqlite:"));
        let path = PathBuf::from(p.db_url.trim_start_matches("sqlite:"));
        assert!(path.is_absolute());
        assert!(path.starts_with(&p.root));
        assert_eq!(path.to_string_lossy(), p.db);
    }
}
