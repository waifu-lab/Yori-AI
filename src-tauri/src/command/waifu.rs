use tauri::{AppHandle, State};

use crate::waifu::{self, SetupOptions, WaifuServer, WaifuStatus};

#[tauri::command]
pub async fn waifu_status(app: AppHandle) -> WaifuStatus {
    waifu::status(&app).await
}

#[tauri::command]
pub fn waifu_logs(server: State<WaifuServer>) -> Vec<String> {
    server.logs()
}

#[tauri::command]
pub async fn waifu_install(app: AppHandle) -> Result<(), String> {
    waifu::install(&app).await
}

#[tauri::command]
pub async fn waifu_setup(app: AppHandle, options: SetupOptions) -> Result<(), String> {
    waifu::setup(&app, options).await
}

#[tauri::command]
pub async fn waifu_start(app: AppHandle) -> Result<(), String> {
    waifu::start(&app).await
}

#[tauri::command]
pub async fn waifu_stop(server: State<'_, WaifuServer>) -> Result<(), String> {
    server.stop().await;
    Ok(())
}

#[tauri::command]
pub async fn waifu_newer_version(app: AppHandle) -> Result<Option<String>, String> {
    waifu::newer_version(&app).await
}

#[tauri::command]
pub async fn waifu_update(app: AppHandle) -> Result<(), String> {
    waifu::update(&app).await
}

#[tauri::command]
pub async fn waifu_uninstall(app: AppHandle) -> Result<(), String> {
    waifu::uninstall(&app).await
}

#[tauri::command]
pub fn waifu_set_autostart(app: AppHandle, enabled: bool) -> Result<(), String> {
    waifu::set_autostart(&app, enabled)
}
