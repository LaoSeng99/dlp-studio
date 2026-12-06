mod deps;
mod runner;

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(runner::Runner::default())
        .manage(deps::DepsState::default())
        .invoke_handler(tauri::generate_handler![
            greet,
            runner::run_job,
            runner::cancel_job,
            deps::deps_status,
            deps::deps_install,
            deps::deps_latest,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
