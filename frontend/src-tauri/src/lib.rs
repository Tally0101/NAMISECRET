//! NAMI desktop shell (Tauri 2).
//!
//! Sprint 1: a thin native window around the web UI. The Python backend is
//! started separately (scripts/run.ps1). Planned: launch the backend as a
//! bundled sidecar and stop it when the window closes (see ROADMAP.md).

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running NAMI");
}
