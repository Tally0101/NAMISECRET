//! NAMI desktop shell (Tauri 2).
//!
//! The installed app bundles the Python backend (frozen with PyInstaller, see
//! packaging/) as a resource folder. On start the shell:
//!   1. shows a small "Starting NAMI…" splash,
//!   2. starts `backend/nami-backend(.exe)` with NAMI_HOME = the app-data folder, so the
//!      player's settings, memories and licence survive updates and never sit next to the exe,
//!   3. opens the main window on http://127.0.0.1:8765 once the backend answers (the
//!      backend serves the same UI as the browser version, so behaviour is identical),
//!   4. stops the backend when NAMI closes.
//! When a backend is already running (developer mode: `uv run python -m nami`), it is reused.
//! Release builds with an updater config also check for updates (updater.rs).

mod updater;

use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::process::{Child, Command};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use tauri::path::BaseDirectory;
use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

pub(crate) const BACKEND: &str = "127.0.0.1:8765";
const START_TIMEOUT: Duration = Duration::from_secs(120);

struct Backend(Mutex<Option<Child>>);

/// True when the NAMI backend answers GET /api/health with 200.
fn backend_healthy() -> bool {
    let addr: SocketAddr = BACKEND.parse().expect("valid address");
    let Ok(mut s) = TcpStream::connect_timeout(&addr, Duration::from_millis(400)) else { return false };
    let _ = s.set_read_timeout(Some(Duration::from_secs(2)));
    if s.write_all(b"GET /api/health HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n").is_err() {
        return false;
    }
    let mut buf = [0u8; 64];
    match s.read(&mut buf) {
        Ok(n) => String::from_utf8_lossy(&buf[..n]).contains(" 200 "),
        Err(_) => false,
    }
}

fn spawn_backend(app: &tauri::AppHandle) -> Option<Child> {
    let exe = if cfg!(windows) { "backend/nami-backend.exe" } else { "backend/nami-backend" };
    let path = app.path().resolve(exe, BaseDirectory::Resource).ok()?;
    if !path.is_file() {
        eprintln!("NAMI: no bundled backend at {} (developer build?)", path.display());
        return None;
    }
    let home = app.path().app_data_dir().ok()?;
    let _ = std::fs::create_dir_all(&home);
    let mut cmd = Command::new(&path);
    cmd.env("NAMI_HOME", &home).current_dir(&home);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    match cmd.spawn() {
        Ok(child) => Some(child),
        Err(e) => {
            eprintln!("NAMI: couldn't start the backend: {e}");
            None
        }
    }
}

/// Stop the bundled backend (before quitting or installing an update: Windows can't replace
/// files a running program holds). A developer's own backend is left alone.
pub(crate) fn stop_backend(app: &tauri::AppHandle) {
    if let Some(mut child) = app.state::<Backend>().0.lock().unwrap().take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Start the bundled backend again (an update that failed to install stopped it) and wait
/// until it answers. Returns whether it's up.
pub(crate) fn restart_backend(app: &tauri::AppHandle) -> bool {
    if !backend_healthy() {
        let child = spawn_backend(app);
        *app.state::<Backend>().0.lock().unwrap() = child;
    }
    let t0 = Instant::now();
    while !backend_healthy() && t0.elapsed() < START_TIMEOUT {
        std::thread::sleep(Duration::from_millis(300));
    }
    backend_healthy()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(Backend(Mutex::new(None)))
        .setup(|app| {
            WebviewWindowBuilder::new(app, "splash", WebviewUrl::App("splash.html".into()))
                .title("NAMI")
                .inner_size(380.0, 240.0)
                .resizable(false)
                .decorations(false)
                .center()
                .build()?;

            let handle = app.handle().clone();
            if !backend_healthy() {
                let child = spawn_backend(&handle);
                *app.state::<Backend>().0.lock().unwrap() = child;
            }
            std::thread::spawn(move || {
                let t0 = Instant::now();
                while !backend_healthy() && t0.elapsed() < START_TIMEOUT {
                    std::thread::sleep(Duration::from_millis(300));
                }
                let url = format!("http://{BACKEND}/").parse().expect("valid url");
                let main = WebviewWindowBuilder::new(&handle, "main", WebviewUrl::External(url))
                    .title("NAMI")
                    .inner_size(1280.0, 760.0)
                    .min_inner_size(480.0, 480.0)
                    .center()
                    .build();
                if let Err(e) = main {
                    eprintln!("NAMI: couldn't open the main window: {e}");
                }
                if let Some(splash) = handle.get_webview_window("splash") {
                    let _ = splash.close();
                }
                updater::start(&handle);
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building NAMI");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            stop_backend(handle);
        }
    });
}
