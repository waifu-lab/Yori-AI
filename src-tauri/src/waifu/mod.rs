mod uv;

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;
use tokio::io::{AsyncBufReadExt, AsyncRead, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::{oneshot, watch};
use tokio::task::JoinHandle;

use crate::backend::BackendWs;
use crate::core::state::{AppState, STORE_KEY_WAIFU_AUTOSTART};
use crate::waifu_node::WaifuNodeManager;

const PACKAGE: &str = "waifucore";
const PACKAGE_WITH_EXTRAS: &str = "waifucore[all]";
const PYPI_URL: &str = "https://pypi.org/pypi/waifucore/json";
const READY_PREFIX: &str = "WAIFU_READY ";
const MAX_LOG_LINES: usize = 500;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ServerState {
    Stopped,
    Starting,
    Running,
    Failed,
}

impl ServerState {
    fn is_alive(self) -> bool {
        matches!(self, Self::Starting | Self::Running)
    }
}

#[derive(Serialize)]
pub struct WaifuStatus {
    installed: bool,
    version: Option<String>,
    configured: bool,
    state: ServerState,
    external: bool,
    autostart: bool,
}

#[derive(Deserialize)]
pub struct SetupOptions {
    provider: String,
    api_key: String,
    base_url: Option<String>,
    model: String,
}

pub struct WaifuServer {
    operation: tokio::sync::Mutex<()>,
    state: watch::Sender<ServerState>,
    stop: Mutex<Option<oneshot::Sender<()>>>,
    logs: Mutex<VecDeque<String>>,
}

impl WaifuServer {
    pub fn new() -> Self {
        Self {
            operation: tokio::sync::Mutex::new(()),
            state: watch::Sender::new(ServerState::Stopped),
            stop: Mutex::new(None),
            logs: Mutex::new(VecDeque::new()),
        }
    }

    pub fn logs(&self) -> Vec<String> {
        self.logs.lock().iter().cloned().collect()
    }

    fn state(&self) -> ServerState {
        *self.state.borrow()
    }

    fn begin(&self) -> Result<tokio::sync::MutexGuard<'_, ()>, String> {
        self.operation
            .try_lock()
            .map_err(|_| "waifu 正在進行其他操作，請稍候".to_string())
    }

    pub async fn stop(&self) {
        let stop = self.stop.lock().take();
        if let Some(stop) = stop {
            let _ = stop.send(());
        }
        let _ = self.state.subscribe().wait_for(|s| !s.is_alive()).await;
    }
}

pub async fn status(app: &AppHandle) -> WaifuStatus {
    let server = app.state::<WaifuServer>();
    let was_alive = server.state().is_alive();
    let ((installed, version), local_running) =
        tokio::join!(installed_version(app), local_backend_is_up(app));
    let state = server.state();
    WaifuStatus {
        installed,
        version,
        configured: is_configured(app),
        state,
        external: local_running && !was_alive && !state.is_alive(),
        autostart: autostart(app),
    }
}

pub async fn install(app: &AppHandle) -> Result<(), String> {
    let server = app.state::<WaifuServer>();
    let _operation = server.begin()?;
    stop_for_change(app).await?;
    let is_repair = find_waifu(app).await.is_some();
    let uv = match uv::find(app) {
        Some(uv) => uv,
        None => {
            push_log(app, "找不到 uv，正在下載…".into());
            uv::install(app).await?
        }
    };
    let mut cmd = command(&uv);
    cmd.args([
        "tool",
        "install",
        "--upgrade",
        "--reinstall",
        PACKAGE_WITH_EXTRAS,
    ]);
    run_logged(app, cmd).await?;
    if is_repair {
        Ok(())
    } else {
        set_autostart(app, true)
    }
}

pub async fn setup(app: &AppHandle, options: SetupOptions) -> Result<(), String> {
    let server = app.state::<WaifuServer>();
    let _operation = server.begin()?;
    let mut cmd = command(&require_waifu(app).await?);
    cmd.args(["init", "--non-interactive"])
        .arg(format!("--provider={}", options.provider))
        .arg(format!("--model={}", options.model))
        .env("WAIFU_API_KEY", options.api_key);
    if let Some(base_url) = options.base_url {
        cmd.arg(format!("--base-url={base_url}"));
    }
    run_logged(app, cmd).await
}

pub async fn start(app: &AppHandle) -> Result<(), String> {
    let server = app.state::<WaifuServer>();
    let _operation = server.begin()?;
    launch(app).await
}

pub async fn newer_version(app: &AppHandle) -> Result<Option<String>, String> {
    #[derive(Deserialize)]
    struct Project {
        info: Info,
    }
    #[derive(Deserialize)]
    struct Info {
        version: String,
    }

    let current = installed_version(app)
        .await
        .1
        .ok_or("無法取得目前的 waifu 版本")?;
    let latest = async {
        reqwest::Client::builder()
            .user_agent("Yori-AI")
            .timeout(Duration::from_secs(15))
            .build()?
            .get(PYPI_URL)
            .send()
            .await?
            .error_for_status()?
            .json::<Project>()
            .await
    }
    .await
    .map_err(|e| e.to_string())?
    .info
    .version;
    Ok(is_newer(&latest, &current).then_some(latest))
}

pub async fn update(app: &AppHandle) -> Result<(), String> {
    let server = app.state::<WaifuServer>();
    let _operation = server.begin()?;
    let uv = uv::find(app).ok_or("找不到 uv")?;

    let before = installed_version(app).await.1;
    let was_alive = server.state().is_alive();
    stop_for_change(app).await?;
    let mut cmd = command(&uv);
    cmd.args(["tool", "upgrade", "--no-cache", PACKAGE]);
    let updated = run_logged(app, cmd).await;
    let after = installed_version(app).await.1;
    if was_alive {
        launch(app).await?;
    }
    updated?;
    if after == before {
        return Err("waifu 的版本沒有改變，可能是安裝時指定了固定版本".into());
    }
    Ok(())
}

pub async fn uninstall(app: &AppHandle) -> Result<(), String> {
    let server = app.state::<WaifuServer>();
    let _operation = server.begin()?;
    let uv = uv::find(app).ok_or("找不到 uv")?;
    stop_for_change(app).await?;
    let mut cmd = command(&uv);
    cmd.args(["tool", "uninstall", PACKAGE]);
    run_logged(app, cmd).await?;
    set_autostart(app, false)
}

pub fn set_autostart(app: &AppHandle, enabled: bool) -> Result<(), String> {
    let store = app.store("settings.json").map_err(|e| e.to_string())?;
    store.set(STORE_KEY_WAIFU_AUTOSTART, enabled);
    store.save().map_err(|e| e.to_string())
}

fn autostart(app: &AppHandle) -> bool {
    app.store("settings.json")
        .ok()
        .and_then(|store| store.get(STORE_KEY_WAIFU_AUTOSTART))
        .and_then(|value| value.as_bool())
        .unwrap_or(false)
}

pub async fn autostart_if_enabled(app: AppHandle) {
    if !autostart(&app) || !is_configured(&app) {
        return;
    }
    for _ in 0..4 {
        if !local_backend_is_up(&app).await {
            if let Err(e) = start(&app).await {
                push_log(&app, format!("自動啟動失敗：{e}"));
            }
            return;
        }
        tokio::time::sleep(Duration::from_secs(3)).await;
    }
}

async fn launch(app: &AppHandle) -> Result<(), String> {
    let server = app.state::<WaifuServer>();
    if server.state().is_alive() {
        return Ok(());
    }
    if local_backend_is_up(app).await {
        return Err("本機已經有 waifu 在執行".into());
    }

    let mut cmd = command(&require_waifu(app).await?);
    cmd.args(["start", "--parent-pid", &std::process::id().to_string()]);
    if let Some(uv) = uv::find(app) {
        cmd.env("WAIFU_UV", uv);
    }
    let mut child = cmd.spawn().map_err(|e| format!("無法啟動 waifu：{e}"))?;

    let (stop_tx, stop_rx) = oneshot::channel();
    *server.stop.lock() = Some(stop_tx);
    set_state(app, ServerState::Starting);

    let readers = forward_output(app, &mut child, |app, line| {
        match line.strip_prefix(READY_PREFIX) {
            Some(payload) => on_ready(app, payload),
            None => push_log_line(app, line),
        }
    });
    tauri::async_runtime::spawn(supervise(app.clone(), child, stop_rx, readers));

    let settled = server
        .state
        .subscribe()
        .wait_for(|s| *s != ServerState::Starting)
        .await
        .map(|s| *s);
    match settled {
        Ok(ServerState::Failed) => Err("waifu 啟動失敗，請查看記錄".into()),
        _ => Ok(()),
    }
}

async fn supervise(
    app: AppHandle,
    mut child: Child,
    stop: oneshot::Receiver<()>,
    readers: Vec<JoinHandle<()>>,
) {
    let next = tokio::select! {
        result = child.wait() => {
            match result {
                Ok(status) => push_log(&app, format!("waifu 已結束（{status}）")),
                Err(e) => push_log(&app, format!("無法取得 waifu 的狀態：{e}")),
            }
            ServerState::Failed
        }
        _ = stop => {
            terminate(&mut child).await;
            push_log(&app, "waifu 已停止".into());
            ServerState::Stopped
        }
    };
    finish_readers(readers).await;
    set_state(&app, next);
}

#[cfg(windows)]
async fn terminate(child: &mut Child) {
    if let Some(pid) = child.id() {
        let killed = command(Path::new("taskkill"))
            .args(["/T", "/F", "/PID", &pid.to_string()])
            .output()
            .await;
        if !killed.is_ok_and(|output| output.status.success()) {
            let _ = child.start_kill();
        }
    }
    let _ = child.wait().await;
}

#[cfg(unix)]
async fn terminate(child: &mut Child) {
    if let Some(pid) = child.id() {
        let _ = command(Path::new("kill"))
            .args(["-TERM", &pid.to_string()])
            .output()
            .await;
        if tokio::time::timeout(Duration::from_secs(10), child.wait())
            .await
            .is_ok()
        {
            return;
        }
    }
    let _ = child.kill().await;
}

fn on_ready(app: &AppHandle, payload: &str) {
    let Some(url) = ready_ws_url(payload) else {
        push_log(app, format!("無法解析 waifu 的位址：{payload}"));
        return;
    };
    let state = app.state::<AppState>();
    if state.get_backend_url() != url {
        if let Err(e) = crate::command::backend::backend_set_url(url.clone(), app.clone(), state) {
            push_log(app, format!("無法儲存 waifu 的位址：{e}"));
        }
    }
    app.state::<WaifuNodeManager>().set_backend_url(url.clone());
    app.state::<BackendWs>().connect(url, app.clone());
    set_state(app, ServerState::Running);
}

fn ready_ws_url(payload: &str) -> Option<String> {
    use std::net::IpAddr;

    #[derive(Deserialize)]
    struct Ready {
        host: String,
        port: u16,
    }

    let Ready { host, port } = serde_json::from_str(payload).ok()?;
    let host = match host.parse::<IpAddr>() {
        Ok(IpAddr::V4(ip)) if ip.is_unspecified() => "127.0.0.1".into(),
        Ok(IpAddr::V6(ip)) if ip.is_unspecified() || ip.is_loopback() => "localhost".into(),
        Ok(IpAddr::V6(ip)) => format!("[{ip}]"),
        _ => host,
    };
    Some(format!("ws://{host}:{port}"))
}

async fn local_backend_is_up(app: &AppHandle) -> bool {
    let Some(url) = local_health_url(&app.state::<AppState>().get_backend_url()) else {
        return false;
    };
    let Ok(client) = reqwest::Client::builder()
        .no_proxy()
        .timeout(Duration::from_secs(1))
        .build()
    else {
        return false;
    };
    match client.get(url).send().await {
        Ok(response) => response.status().is_success(),
        Err(_) => false,
    }
}

fn local_health_url(backend_url: &str) -> Option<String> {
    let url = tauri::Url::parse(backend_url).ok()?;
    let host = url.host_str()?;
    let is_local = host == "localhost"
        || host
            .trim_matches(['[', ']'])
            .parse::<std::net::IpAddr>()
            .is_ok_and(|ip| ip.is_loopback());
    is_local.then(|| format!("http://{host}:{}/health", url.port().unwrap_or(80)))
}

async fn stop_for_change(app: &AppHandle) -> Result<(), String> {
    app.state::<WaifuServer>().stop().await;
    if local_backend_is_up(app).await {
        return Err("waifu 正由其他程式執行，請先關閉它".into());
    }
    Ok(())
}

fn is_configured(app: &AppHandle) -> bool {
    let file = match std::env::var_os("WAIFU_CONFIG") {
        Some(file) => PathBuf::from(file),
        None => {
            let dir = match std::env::var_os("WAIFU_CONFIG_DIR") {
                Some(dir) => PathBuf::from(dir),
                None => match app.path().config_dir() {
                    Ok(dir) => dir.join("waifu"),
                    Err(_) => return false,
                },
            };
            dir.join("config.toml")
        }
    };
    file.is_file()
}

async fn find_waifu(app: &AppHandle) -> Option<PathBuf> {
    let output = command(&uv::find(app)?)
        .args(["tool", "dir", "--bin"])
        .output()
        .await
        .ok()?;
    let dir = String::from_utf8(output.stdout).ok()?;
    let bin = Path::new(dir.trim()).join(exe_name("waifu"));
    bin.is_file().then_some(bin)
}

async fn require_waifu(app: &AppHandle) -> Result<PathBuf, String> {
    find_waifu(app).await.ok_or_else(|| "尚未安裝 waifu".into())
}

async fn installed_version(app: &AppHandle) -> (bool, Option<String>) {
    #[derive(Deserialize)]
    struct Version {
        version: String,
    }

    let Some(waifu) = find_waifu(app).await else {
        return (false, None);
    };
    let version = command(&waifu)
        .args(["version", "--json"])
        .output()
        .await
        .ok()
        .and_then(|output| serde_json::from_slice::<Version>(&output.stdout).ok())
        .map(|v| v.version);
    (true, version)
}

fn is_newer(latest: &str, current: &str) -> bool {
    fn key(version: &str) -> (Vec<u64>, bool) {
        let release = version
            .split('.')
            .map_while(|part| {
                let digits = part
                    .find(|c: char| !c.is_ascii_digit())
                    .unwrap_or(part.len());
                part[..digits].parse().ok()
            })
            .collect();
        (
            release,
            !version.contains(|c: char| c.is_ascii_alphabetic()),
        )
    }
    key(latest) > key(current)
}

fn exe_name(name: &str) -> String {
    format!("{name}{}", std::env::consts::EXE_SUFFIX)
}

fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .env("PYTHONUTF8", "1")
        .env("NO_COLOR", "1")
        .env("COLUMNS", "200");
    #[cfg(windows)]
    cmd.creation_flags(0x0800_0000);
    cmd
}

async fn run_logged(app: &AppHandle, mut cmd: Command) -> Result<(), String> {
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let readers = forward_output(app, &mut child, push_log_line);
    let status = child.wait().await.map_err(|e| e.to_string())?;
    finish_readers(readers).await;
    if status.success() {
        Ok(())
    } else {
        Err(format!("執行失敗（{status}），請查看記錄"))
    }
}

fn push_log_line(app: &AppHandle, line: &str) {
    push_log(app, line.to_string());
}

fn forward_output(
    app: &AppHandle,
    child: &mut Child,
    on_line: fn(&AppHandle, &str),
) -> Vec<JoinHandle<()>> {
    let mut readers = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        readers.push(tokio::spawn(read_lines(app.clone(), stdout, on_line)));
    }
    if let Some(stderr) = child.stderr.take() {
        readers.push(tokio::spawn(read_lines(app.clone(), stderr, on_line)));
    }
    readers
}

async fn read_lines(app: AppHandle, output: impl AsyncRead + Unpin, on_line: fn(&AppHandle, &str)) {
    let mut reader = BufReader::new(output);
    let mut buf = Vec::new();
    while reader
        .read_until(b'\n', &mut buf)
        .await
        .is_ok_and(|n| n > 0)
    {
        let line = String::from_utf8_lossy(&buf);
        let line = line.trim_end();
        if !line.is_empty() {
            on_line(&app, line);
        }
        buf.clear();
    }
}

async fn finish_readers(readers: Vec<JoinHandle<()>>) {
    for mut reader in readers {
        if tokio::time::timeout(Duration::from_secs(1), &mut reader)
            .await
            .is_err()
        {
            reader.abort();
        }
    }
}

fn push_log(app: &AppHandle, line: String) {
    let server = app.state::<WaifuServer>();
    {
        let mut logs = server.logs.lock();
        if logs.len() == MAX_LOG_LINES {
            logs.pop_front();
        }
        logs.push_back(line.clone());
    }
    app.emit("waifu-log", line).ok();
}

fn set_state(app: &AppHandle, state: ServerState) {
    app.state::<WaifuServer>().state.send_replace(state);
    app.emit("waifu-state", state).ok();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_versions() {
        assert!(is_newer("0.10.0", "0.9.3"));
        assert!(is_newer("0.2.0", "0.2.0a2"));
        assert!(!is_newer("0.2.1", "0.2.1"));
        assert!(!is_newer("0.2.1", "0.3.0a1"));
    }

    #[test]
    fn ready_address_is_reachable_under_csp() {
        let url = |host: &str| ready_ws_url(&format!(r#"{{"host":"{host}","port":8765,"pid":1}}"#));
        assert_eq!(url("0.0.0.0").as_deref(), Some("ws://127.0.0.1:8765"));
        assert_eq!(url("127.0.0.1").as_deref(), Some("ws://127.0.0.1:8765"));
        assert_eq!(url("::1").as_deref(), Some("ws://localhost:8765"));
        assert_eq!(url("fe80::1").as_deref(), Some("ws://[fe80::1]:8765"));
        assert_eq!(ready_ws_url("oops"), None);
    }

    #[test]
    fn only_probes_local_backends() {
        let probe = |url| local_health_url(url);
        assert_eq!(
            probe("ws://127.0.0.1:8765/ws").as_deref(),
            Some("http://127.0.0.1:8765/health")
        );
        assert_eq!(
            probe("ws://[::1]:9000").as_deref(),
            Some("http://[::1]:9000/health")
        );
        assert_eq!(probe("ws://192.168.1.2:8765"), None);
        assert_eq!(probe("wss://example.com"), None);
    }
}
