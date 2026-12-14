//! Auto-updater (tauri-plugin-updater). Off unless the build carries an updater config
//! (packaging/build-windows.ps1 adds one only when the signing key, public key and update URL
//! are all set), so developer and Steam builds never check.
//!
//! At start (after 20 s) and every 6 hours: ask the NAMI website for a newer version, sending
//! the player's licence key (updates are for buyers, like the installer download) and a random
//! install id (for staged rollouts). A newer version is downloaded and its signature verified
//! by the plugin, then reported to the backend, which shows "Update ready: restart now or
//! later" in the app. The app page has no Tauri access, so the shell polls the backend for the
//! player's "Restart now", which the backend refuses during a call, game or Minecraft run.
//! Before the installer runs, the bundled backend is stopped (Windows can't replace files a
//! running program holds), then the installer closes NAMI, updates it and starts it again.
//! Player files live in app-data, outside the install folder, so updates never touch them.

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::time::{Duration, Instant};

use tauri::{AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

const FIRST_CHECK: Duration = Duration::from_secs(20);
const EVERY: Duration = Duration::from_secs(6 * 60 * 60);
const POLL: Duration = Duration::from_secs(4);

/// True when this build has an updater config with a public key and an endpoint.
pub fn configured(app: &AppHandle) -> bool {
    let Some(cfg) = app.config().plugins.0.get("updater") else { return false };
    let key = cfg.get("pubkey").and_then(|v| v.as_str()).unwrap_or("");
    let has_endpoint = cfg.get("endpoints").and_then(|v| v.as_array()).is_some_and(|a| !a.is_empty());
    !key.trim().is_empty() && has_endpoint
}

/// Register the plugin and start checking in the background (no-op when not configured).
pub fn start(app: &AppHandle) {
    if !configured(app) {
        return;
    }
    if let Err(e) = app.plugin(tauri_plugin_updater::Builder::new().build()) {
        eprintln!("NAMI: updater plugin failed to start: {e}");
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FIRST_CHECK);
        let mut pending: Option<(tauri_plugin_updater::Update, Vec<u8>)> = None;
        loop {
            match check(&app, pending.as_ref().map(|(u, _)| u.version.clone())) {
                Ok(Some(found)) => pending = Some(found),
                Ok(None) => {}
                Err(e) => eprintln!("NAMI: update check failed: {e}"),
            }
            if let Some((update, bytes)) = &pending {
                let _ = report(&update.version, update.body.as_deref());
                // wait for "Restart now" until the next check is due
                let t0 = Instant::now();
                while t0.elapsed() < EVERY {
                    std::thread::sleep(POLL);
                    match backend_get("/api/app-update") {
                        Some(v) if v.get("install").and_then(|x| x.as_bool()) == Some(true) => {
                            crate::stop_backend(&app);
                            if let Err(e) = update.install(bytes) {
                                // on Windows install() normally doesn't return: the installer closes NAMI.
                                // If it failed, hide the banner instead of trying again in a loop.
                                eprintln!("NAMI: update install failed: {e}");
                                crate::restart_backend(&app);
                                let _ = backend_request("POST", "/api/app-update/later", Some("{}"));
                            }
                        }
                        // the backend restarted and forgot: tell it again
                        Some(v) if v.get("available").is_some_and(|a| a.is_null()) => {
                            let _ = report(&update.version, update.body.as_deref());
                        }
                        _ => {}
                    }
                }
            } else {
                std::thread::sleep(EVERY);
            }
        }
    });
}

/// Check once; download a newer version unless it's the one already downloaded.
fn check(
    app: &AppHandle,
    have: Option<String>,
) -> Result<Option<(tauri_plugin_updater::Update, Vec<u8>)>, String> {
    let home = app.path().app_data_dir().map_err(|e| e.to_string())?;
    let Some(key) = licence_key(&home.join("data").join("license.json")) else {
        return Ok(None); // updates are for buyers: no key entered yet, nothing to ask
    };
    let app2 = app.clone();
    let updater = app
        .updater_builder()
        .header("X-NAMI-Key", key)
        .map_err(|e| e.to_string())?
        .header("X-NAMI-Install", install_id(&home))
        .map_err(|e| e.to_string())?
        .timeout(Duration::from_secs(60))
        .on_before_exit(move || crate::stop_backend(&app2))
        .build()
        .map_err(|e| e.to_string())?;
    tauri::async_runtime::block_on(async move {
        let Some(update) = updater.check().await.map_err(|e| e.to_string())? else { return Ok(None) };
        if have.as_deref() == Some(update.version.as_str()) {
            return Ok(None);
        }
        let bytes = update.download(|_, _| {}, || {}).await.map_err(|e| e.to_string())?;
        Ok(Some((update, bytes)))
    })
}

/// The licence key the player entered (Settings → NAMI plan), as the backend saved it.
fn licence_key(path: &Path) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    let v: serde_json::Value = serde_json::from_str(&text).ok()?;
    let key = v.get("key")?.as_str()?.trim().to_uppercase();
    (key.starts_with("NAMI-") && key.len() == 24).then_some(key)
}

/// A random id for this install (staged rollouts only; it says nothing about the player).
fn install_id(home: &Path) -> String {
    let path = home.join("install-id");
    if let Ok(id) = std::fs::read_to_string(&path) {
        let id = id.trim();
        if id.len() == 32 && id.chars().all(|c| c.is_ascii_hexdigit()) {
            return id.to_string();
        }
    }
    let mut id = String::new();
    for _ in 0..2 {
        let mut h = RandomState::new().build_hasher();
        h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
        id.push_str(&format!("{:016x}", h.finish()));
    }
    let _ = std::fs::write(&path, &id);
    id
}

fn report(version: &str, notes: Option<&str>) -> Option<serde_json::Value> {
    let body = serde_json::json!({ "version": version, "notes": notes.unwrap_or("") }).to_string();
    backend_request("POST", "/api/app-update/available", Some(&body))
}

fn backend_get(path: &str) -> Option<serde_json::Value> {
    backend_request("GET", path, None)
}

/// A tiny HTTP/1.0 client for the local backend (no extra dependencies).
fn backend_request(method: &str, path: &str, body: Option<&str>) -> Option<serde_json::Value> {
    let addr: SocketAddr = crate::BACKEND.parse().ok()?;
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(500)).ok()?;
    let _ = s.set_read_timeout(Some(Duration::from_secs(5)));
    let body = body.unwrap_or("");
    let req = format!(
        "{method} {path} HTTP/1.0\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
        body.len()
    );
    s.write_all(req.as_bytes()).ok()?;
    let mut out = Vec::new();
    s.read_to_end(&mut out).ok()?;
    let text = String::from_utf8_lossy(&out);
    if !text.starts_with("HTTP/1.") || !text.split(' ').nth(1).is_some_and(|c| c.starts_with('2')) {
        return None;
    }
    let (_, json) = text.split_once("\r\n\r\n")?;
    serde_json::from_str(json).ok()
}
