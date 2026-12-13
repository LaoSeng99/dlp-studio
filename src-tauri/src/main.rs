// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(code) = dlp_studio_lib::send_ctrl_c_entry() {
        std::process::exit(code);
    }
    dlp_studio_lib::run()
}
