mod archive;
mod ctrlc;
mod deps;
mod files;
mod paths;
mod runner;
mod trash;

use tauri::Manager;

fn migrations() -> Vec<tauri_plugin_sql::Migration> {
    vec![
        tauri_plugin_sql::Migration {
            version: 1,
            description: "init",
            sql: include_str!("../migrations/001_init.sql"),
            kind: tauri_plugin_sql::MigrationKind::Up,
        },
        tauri_plugin_sql::Migration {
            version: 2,
            description: "history_url_key",
            sql: include_str!("../migrations/002_history_url_key.sql"),
            kind: tauri_plugin_sql::MigrationKind::Up,
        },
        tauri_plugin_sql::Migration {
            version: 3,
            description: "queue",
            sql: include_str!("../migrations/003_queue.sql"),
            kind: tauri_plugin_sql::MigrationKind::Up,
        },
        tauri_plugin_sql::Migration {
            version: 4,
            description: "list_items_banner",
            sql: include_str!("../migrations/004_list_items_banner.sql"),
            kind: tauri_plugin_sql::MigrationKind::Up,
        },
        tauri_plugin_sql::Migration {
            version: 5,
            description: "history_job",
            sql: include_str!("../migrations/005_history_job.sql"),
            kind: tauri_plugin_sql::MigrationKind::Up,
        },
        tauri_plugin_sql::Migration {
            version: 6,
            description: "history_error_msg",
            sql: include_str!("../migrations/006_history_error_msg.sql"),
            kind: tauri_plugin_sql::MigrationKind::Up,
        },
    ]
}

#[cfg(test)]
mod tests {
    #[test]
    fn every_migration_file_is_registered() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("migrations");
        let files = std::fs::read_dir(dir)
            .unwrap()
            .filter(|e| e.as_ref().unwrap().path().extension().is_some_and(|x| x == "sql"))
            .count();
        assert_eq!(files, super::migrations().len());
    }
}

/// `--send-ctrl-c <pid>`: the short-lived sender for live stop, checked by main() before the app starts.
pub fn send_ctrl_c_entry() -> Option<i32> {
    ctrlc::entry(&std::env::args().collect::<Vec<_>>())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    ctrlc::allow_ctrl_c_in_children();
    let paths = paths::app_paths_inner().expect("cannot resolve app paths");
    // sqlx creates the db file but not its parent directory.
    std::fs::create_dir_all(&paths.root).expect("cannot create app root");
    // yt-dlp creates a list's archive file but not its folder.
    std::fs::create_dir_all(&paths.archives).expect("cannot create archives folder");
    // The frontend loads with autoCreate:false so plugin-sql skips creating an empty app_config_dir;
    // a zero-byte file is a valid empty SQLite database.
    std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&paths.db)
        .expect("cannot create database file");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations(&paths.db_url, migrations())
                .build(),
        )
        .manage(runner::Runner::default())
        .manage(deps::DepsState::default())
        .setup(|app| {
            // The window starts hidden and the frontend shows it after boot; if the frontend never
            // gets there, show it anyway so the process is not left running invisibly.
            if let Some(win) = app.get_webview_window("main") {
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    if !win.is_visible().unwrap_or(true) {
                        let _ = win.show();
                    }
                });
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            paths::app_paths,
            runner::run_job,
            runner::cancel_job,
            runner::cancel_all,
            runner::stop_job,
            files::replace_file,
            files::discard_gap_output,
            files::prepare_temp,
            files::remove_temp,
            files::file_size,
            archive::archive_read,
            archive::archive_add,
            archive::archive_delete,
            archive::archive_remove,
            trash::trash_file,
            deps::deps_status,
            deps::deps_install,
            deps::deps_latest,
            deps::app_latest,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
