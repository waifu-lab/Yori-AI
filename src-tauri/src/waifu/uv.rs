use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager};

use super::{command, exe_name, run_logged};

pub fn find(app: &AppHandle) -> Option<PathBuf> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .chain(app.path().home_dir().map(|home| home.join(".local/bin")))
        .chain(private_dir(app))
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(exe_name("uv")))
        .find(|uv| uv.is_file())
}

pub async fn install(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = private_dir(app).map_err(|e| e.to_string())?;
    let (shell, args) = if cfg!(windows) {
        (
            "powershell",
            [
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                "[Console]::OutputEncoding = [Text.Encoding]::UTF8; $ErrorActionPreference = 'Stop'; irm https://astral.sh/uv/install.ps1 | iex",
            ]
            .as_slice(),
        )
    } else {
        (
            "sh",
            ["-c", "curl -LsSf https://astral.sh/uv/install.sh | sh"].as_slice(),
        )
    };
    let mut cmd = command(Path::new(shell));
    cmd.args(args).env("UV_UNMANAGED_INSTALL", &dir);
    run_logged(app, cmd)
        .await
        .map_err(|_| "無法下載 uv，請確認網路後再試一次，詳細原因請看記錄")?;

    let uv = dir.join(exe_name("uv"));
    if uv.is_file() {
        Ok(uv)
    } else {
        Err("uv 下載失敗，請查看記錄".into())
    }
}

fn private_dir(app: &AppHandle) -> tauri::Result<PathBuf> {
    Ok(app.path().app_local_data_dir()?.join("uv"))
}
