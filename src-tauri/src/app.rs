//! The Tauri side: the window and the commands the page calls.
//! The MIDI commands are not `async`, so they run one at a time in the order the page sent them.

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::ipc::Channel;
use tauri::webview::{DownloadEvent, PermissionKind, PermissionResponse};
use tauri::{Manager, State, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::clock;
use crate::close::{Answer, CloseGate, LIMIT};
use crate::midi::{Connections, Incoming, Lister, PortList};
use crate::relay::ClockState;

/// How often ports are checked for a device plugged in or pulled out.
const WATCH_EVERY: Duration = Duration::from_millis(250);

#[derive(Clone)]
struct Midi(Arc<Mutex<Connections>>);

/// What the page is told when ports change.
#[derive(Clone, Serialize)]
struct PortsChanged {
    ports: PortList,
    /// Handles closed because their port went, even if it is back in `ports` already.
    gone: Vec<u32>,
}

#[derive(Clone, Default)]
struct Watcher(Arc<Mutex<Option<Channel<PortsChanged>>>>);

/// The close gate, and the page's channel for being asked.
#[derive(Clone, Default)]
struct Closing(Arc<Mutex<(CloseGate, Option<Channel<()>>)>>);

fn locked<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// Debug builds, and builds with the `test-hooks` feature, can be limited to ports whose names
/// start with `KIWI106_PORT_PREFIX`, which keeps a test run away from real instruments.
fn port_prefix() -> Option<String> {
    if cfg!(any(debug_assertions, feature = "test-hooks")) {
        std::env::var("KIWI106_PORT_PREFIX").ok()
    } else {
        None
    }
}

/// Diagnostics listens to the synth, and the webview refuses the microphone unless told
/// otherwise. Everything else keeps the webview's own answer.
fn permission(kind: PermissionKind) -> PermissionResponse {
    match kind {
        PermissionKind::Microphone => PermissionResponse::Allow,
        _ => PermissionResponse::Default,
    }
}

#[tauri::command]
fn midi_ports(midi: State<Midi>) -> PortList {
    locked(&midi.0).list()
}

#[tauri::command]
fn midi_watch(watcher: State<Watcher>, on_change: Channel<PortsChanged>) {
    *locked(&watcher.0) = Some(on_change);
}

#[tauri::command]
fn midi_now() -> f64 {
    clock::now_ms()
}

#[tauri::command]
fn midi_open_input(
    midi: State<Midi>,
    id: String,
    sysex: bool,
    on_message: Channel<Incoming>,
) -> Result<u32, String> {
    locked(&midi.0).open_input(&id, sysex, move |message| {
        if let Err(e) = on_message.send(message) {
            eprintln!(
                "{:.3} MIDI message not delivered to the page: {e}",
                clock::now_ms()
            );
        }
    })
}

#[tauri::command]
fn midi_open_output(midi: State<Midi>, id: String) -> Result<u32, String> {
    locked(&midi.0).open_output(&id)
}

#[tauri::command]
fn midi_send(midi: State<Midi>, handle: u32, bytes: Vec<u8>) -> Result<(), String> {
    locked(&midi.0).send(handle, &bytes)
}

#[tauri::command]
fn midi_close(midi: State<Midi>, handle: u32) {
    locked(&midi.0).close(handle);
}

/// Clocks the synth, open on `input` and `output`, from the port `source`. The answer is
/// closed like any other handle.
#[tauri::command]
fn midi_clock_start(
    midi: State<Midi>,
    source: String,
    input: u32,
    output: u32,
    arp_step: u32,
    on_state: Channel<ClockState>,
) -> Result<u32, String> {
    locked(&midi.0).start_clock(&source, input, output, arp_step, move |state| {
        if let Err(e) = on_state.send(state) {
            eprintln!(
                "{:.3} MIDI clock state not delivered to the page: {e}",
                clock::now_ms()
            );
        }
    })
}

#[tauri::command]
fn midi_clock_step(midi: State<Midi>, handle: u32, arp_step: u32) {
    locked(&midi.0).set_clock_step(handle, arp_step);
}

/// Closes everything a previous load of the page left open.
#[tauri::command]
fn midi_reset(midi: State<Midi>, watcher: State<Watcher>) {
    *locked(&watcher.0) = None;
    locked(&midi.0).close_all();
}

/// A newly loaded page holds nothing yet.
#[tauri::command]
fn close_watch(closing: State<Closing>, on_close: Channel<()>) {
    *locked(&closing.0) = (CloseGate::default(), Some(on_close));
}

#[tauri::command]
fn close_hold(window: WebviewWindow, closing: State<Closing>, held: bool) {
    let close = locked(&closing.0).0.hold(held);
    if close {
        destroy(&window);
    }
}

#[tauri::command]
fn close_keep_open(closing: State<Closing>) {
    locked(&closing.0).0.keep_open(Instant::now());
}

fn destroy(window: &WebviewWindow) {
    if let Err(e) = window.destroy() {
        eprintln!("{:.3} window not closed: {e}", clock::now_ms());
    }
}

/// Holds the window open while the page puts the synth's edit buffers back.
fn guard_close(window: &WebviewWindow, closing: Closing) {
    let held = window.clone();
    window.on_window_event(move |event| {
        let WindowEvent::CloseRequested { api, .. } = event else {
            return;
        };
        let mut gate = locked(&closing.0);
        let answer = gate.0.request(Instant::now());
        if answer != Answer::Close {
            api.prevent_close();
        }
        if answer != Answer::Ask {
            return;
        }
        if let Some(Err(e)) = gate.1.as_ref().map(|page| page.send(())) {
            eprintln!("{:.3} close request not delivered: {e}", clock::now_ms());
        }
        let (window, closing) = (held.clone(), closing.clone());
        std::thread::spawn(move || {
            std::thread::sleep(LIMIT);
            let expired = locked(&closing.0).0.expired(Instant::now());
            if expired {
                destroy(&window);
            }
        });
    });
}

fn watch_ports(midi: Midi, watcher: Watcher) -> Result<(), String> {
    let lister = Lister::new(port_prefix())?;
    std::thread::spawn(move || {
        let mut last = lister.list();
        let mut gone = Vec::new();
        loop {
            std::thread::sleep(WATCH_EVERY);
            gone.append(&mut locked(&midi.0).reap());
            let ports = lister.list();
            if gone.is_empty() && ports == last {
                continue;
            }
            if let Some(channel) = locked(&watcher.0).as_ref() {
                let change = PortsChanged {
                    ports: ports.clone(),
                    gone: gone.clone(),
                };
                if channel.send(change).is_ok() {
                    last = ports;
                    gone.clear();
                }
            }
        }
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            midi_ports,
            midi_watch,
            midi_now,
            midi_open_input,
            midi_open_output,
            midi_send,
            midi_close,
            midi_clock_start,
            midi_clock_step,
            midi_reset,
            close_watch,
            close_hold,
            close_keep_open,
            save_file
        ])
        .setup(|app| {
            let midi = Midi(Arc::new(Mutex::new(Connections::new(port_prefix())?)));
            let watcher = Watcher::default();
            watch_ports(midi.clone(), watcher.clone())?;
            app.manage(midi);
            app.manage(watcher);
            let closing = Closing::default();
            app.manage(closing.clone());

            let config = app.config().app.windows[0].clone();
            let downloads = app.path().download_dir().ok();
            let window = WebviewWindowBuilder::from_config(app.handle(), &config)?
                .on_permission_request(|_, kind| permission(kind))
                // Without a handler the webview ignores the library's file exports.
                .on_download(move |_, event| {
                    if let (DownloadEvent::Requested { destination, .. }, Some(dir)) =
                        (event, downloads.as_ref())
                    {
                        if let Some(name) = destination.file_name().map(|n| n.to_owned()) {
                            *destination = unused_path(dir, std::path::Path::new(&name));
                        }
                    }
                    true
                })
                .build()?;
            guard_close(&window, closing);

            // Those same builds run the script named by KIWI106_EVAL in the page, to drive tests.
            #[cfg(any(debug_assertions, feature = "test-hooks"))]
            if let Ok(path) = std::env::var("KIWI106_EVAL") {
                let script = std::fs::read_to_string(path)?;
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(5));
                    if let Err(e) = window.eval(script) {
                        eprintln!("{:.3} KIWI106_EVAL failed: {e}", clock::now_ms());
                    }
                });
            }
            let _ = window;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the Kiwi-106 editor");
}

/// The downloads folder, or the home folder on systems that name none.
fn save_dir(downloads: Option<std::path::PathBuf>, home: Option<std::path::PathBuf>) -> Option<std::path::PathBuf> {
    let in_home = home.as_ref().map(|h| h.join("Downloads"));
    [downloads, in_home, home].into_iter().flatten().find(|d| d.is_dir())
}

/// Writes a new file into `dir` and reads it back, so that a path returned means a whole file on disk.
fn save_in(dir: &std::path::Path, name: &str, bytes: &[u8]) -> Result<std::path::PathBuf, String> {
    use std::io::Write;
    let name = std::path::Path::new(name).file_name().ok_or("No file name")?;
    let path = unused_path(dir, std::path::Path::new(name));
    let shown = |e: std::io::Error| format!("{}: {e}", path.display());
    let mut file = std::fs::File::create_new(&path).map_err(shown)?;
    let written = file.write_all(bytes).and_then(|()| file.sync_all()).and_then(|()| std::fs::read(&path));
    let problem = match written {
        Ok(back) if back == bytes => return Ok(path),
        Ok(_) => format!("{}: the file does not match", path.display()),
        Err(e) => shown(e),
    };
    let _ = std::fs::remove_file(&path);
    Err(problem)
}

/// Saves an export, and returns the full path of the file.
#[tauri::command]
async fn save_file(app: tauri::AppHandle, name: String, bytes: Vec<u8>) -> Result<String, String> {
    let dir = save_dir(app.path().download_dir().ok(), app.path().home_dir().ok()).ok_or("No folder to save in")?;
    save_in(&dir, &name, &bytes).map(|p| p.display().to_string())
}

/// `dir/name`, or `dir/name (2)` and so on, so an export never overwrites a file.
fn unused_path(dir: &std::path::Path, name: &std::path::Path) -> std::path::PathBuf {
    let stem = name.file_stem().unwrap_or_default().to_string_lossy();
    let ext = name
        .extension()
        .map(|e| format!(".{}", e.to_string_lossy()))
        .unwrap_or_default();
    let mut path = dir.join(name);
    let mut n = 1;
    while path.exists() {
        n += 1;
        path = dir.join(format!("{stem} ({n}){ext}"));
    }
    path
}

#[cfg(test)]
mod tests {
    use super::{permission, save_dir, save_in, unused_path};
    use tauri::webview::{PermissionKind, PermissionResponse};

    #[test]
    fn only_the_microphone_is_granted() {
        let answer = |kind| permission(kind);
        assert!(matches!(
            answer(PermissionKind::Microphone),
            PermissionResponse::Allow
        ));
        for kind in [
            PermissionKind::Camera,
            PermissionKind::Geolocation,
            PermissionKind::Notifications,
            PermissionKind::DisplayCapture,
            PermissionKind::Other,
        ] {
            assert!(matches!(answer(kind), PermissionResponse::Default));
        }
    }

    #[test]
    fn a_saved_export_is_on_disk_or_an_error() {
        let home = std::env::temp_dir().join(format!("kiwi106-save-{}", std::process::id()));
        std::fs::create_dir_all(&home).unwrap();
        let dir = save_dir(Some(home.join("missing")), Some(home.clone())).unwrap();
        assert_eq!(dir, home);
        let path = save_in(&dir, "../outside.syx", &[0xf0, 0xf7]).unwrap();
        assert_eq!(path, home.join("outside.syx"));
        assert_eq!(std::fs::read(&path).unwrap(), [0xf0, 0xf7]);
        assert_ne!(save_in(&dir, "outside.syx", &[1]).unwrap(), path);
        assert_eq!(std::fs::read(&path).unwrap(), [0xf0, 0xf7]);
        std::fs::create_dir(home.join("Downloads")).unwrap();
        assert_eq!(save_dir(None, Some(home.clone())).unwrap(), home.join("Downloads"));
        assert!(save_in(&home.join("missing"), "a.syx", &[1]).is_err());
        assert!(save_dir(None, None).is_none());
        std::fs::remove_dir_all(&home).unwrap();
    }

    #[test]
    fn an_export_never_overwrites() {
        let dir = std::env::temp_dir().join(format!("kiwi106-dl-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let name = std::path::Path::new("A.syx");
        assert_eq!(unused_path(&dir, name), dir.join("A.syx"));
        std::fs::write(dir.join("A.syx"), b"1").unwrap();
        std::fs::write(dir.join("A (2).syx"), b"2").unwrap();
        assert_eq!(unused_path(&dir, name), dir.join("A (3).syx"));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
