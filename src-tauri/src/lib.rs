mod layout;
mod window_state;

use std::fs;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use serde::Serialize;
use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
    WindowEvent,
};

use layout::{Mode, MonitorInfo, Plan, Rect, SizeSetting};
use window_state::WindowState;

/// Name of the local read-write settings file (DR-9), stored in the app's
/// config directory.
const SETTINGS_FILE: &str = "user-settings.json";

/// Label of the app's one window (see tauri.conf.json).
const MAIN_WINDOW: &str = "main";

/// Sent to the frontend when the effective size changes without it asking —
/// the window was moved to a monitor where Auto picks a different size.
const WINDOW_INFO_EVENT: &str = "window-info";

/// How long the window must sit still before a move counts as finished. A drag
/// reports a stream of positions; only the last one matters.
const SETTLE_DELAY: Duration = Duration::from_millis(400);

/// The window starts hidden and is shown by the first `set_window_mode` call,
/// already in the right place and size. If the frontend never makes that call
/// (it failed to load), show the window anyway after this long.
const SHOW_FALLBACK_DELAY: Duration = Duration::from_secs(5);

/* ---- window state -------------------------------------------------------- */

/// The size and scale a plan asked for, to tell whether a new plan differs.
#[derive(Clone, Copy, PartialEq, Eq)]
struct Applied {
    scale_percent: u32,
    width: i32,
    height: i32,
}

impl Applied {
    fn of(plan: &Plan) -> Self {
        Self {
            scale_percent: layout::percent(plan.scale),
            width: plan.rect.width,
            height: plan.rect.height,
        }
    }
}

struct Shell {
    /// The footprint on screen; `None` until the frontend asks for the first.
    mode: Option<Mode>,
    /// The size setting that came with it.
    size: SizeSetting,
    /// What the last applied plan asked for.
    applied: Option<Applied>,
    /// Where the app itself last put the window. While the window is still
    /// exactly there, the user has not moved it.
    placed: Option<Rect>,
    /// The remembered window positions: where the user put each placement.
    positions: WindowState,
    /// The positions as last written to disk, to skip writes that change nothing.
    on_disk: WindowState,
}

/// Managed state. The mutex is only ever held for a field read or write, never
/// across a call into the window: moving or resizing a window makes the OS
/// call back into the event handlers on the same thread, and they need it too.
struct ShellState {
    shell: Mutex<Shell>,
    /// Wakes the settle thread each time the window moves.
    moved: Sender<()>,
}

impl ShellState {
    fn lock(&self) -> MutexGuard<'_, Shell> {
        self.shell.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

/// What the frontend needs to know about the size in effect.
#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowInfo {
    /// The size actually applied, as a percentage (100..=200).
    scale_percent: u32,
    /// What Auto picks on the monitor the window is on.
    auto_percent: u32,
}

impl WindowInfo {
    fn of(plan: &Plan) -> Self {
        Self {
            scale_percent: layout::percent(plan.scale),
            auto_percent: layout::percent(plan.auto_scale),
        }
    }
}

/* ---- reading the OS ------------------------------------------------------ */

/// Every connected monitor, in physical pixels.
fn monitors(window: &WebviewWindow) -> Vec<MonitorInfo> {
    let primary = window
        .primary_monitor()
        .ok()
        .flatten()
        .map(|monitor| *monitor.position());
    window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|monitor| {
            let position = monitor.position();
            let size = monitor.size();
            let area = monitor.work_area();
            let bounds = Rect::new(position.x, position.y, size.width as i32, size.height as i32);
            let work = Rect::new(
                area.position.x,
                area.position.y,
                area.size.width as i32,
                area.size.height as i32,
            );
            MonitorInfo {
                bounds,
                work: if work.width > 0 && work.height > 0 { work } else { bounds },
                scale_factor: monitor.scale_factor().max(0.1),
                primary: primary == Some(*position),
            }
        })
        .collect()
}

/// The window's rectangle as the OS reports it, in physical pixels.
fn os_rect(window: &WebviewWindow) -> Option<Rect> {
    let position = window.outer_position().ok()?;
    let size = window.outer_size().ok()?;
    Some(Rect::new(position.x, position.y, size.width as i32, size.height as i32))
}

/// Where the user can see the window right now — `None` while it is hidden or
/// minimised (a minimised window reports a parking spot far off-screen, which
/// must never be remembered as its position).
fn visible_rect(window: &WebviewWindow) -> Option<Rect> {
    if !window.is_visible().unwrap_or(false) || window.is_minimized().unwrap_or(true) {
        return None;
    }
    os_rect(window).filter(|rect| rect.width > 0 && rect.height > 0)
}

/* ---- moving the window --------------------------------------------------- */

/// Put the window where the plan says, at the plan's scale.
///
/// The scale is the webview's zoom factor, so the CSS stays written at 100%
/// and text, pictures and layout all grow together; the window is resized to
/// footprint x scale to match.
fn apply_plan(window: &WebviewWindow, plan: &Plan) -> tauri::Result<()> {
    let position = PhysicalPosition::new(plan.rect.x, plan.rect.y);
    let size = PhysicalSize::new(plan.rect.width as u32, plan.rect.height as u32);

    window.set_zoom(plan.scale)?;
    // Move, then size. The other order would grow the window from its old
    // corner first — off the screen edge, or onto a neighbouring monitor.
    window.set_position(position)?;
    window.set_size(size)?;
    // Arriving on a monitor with different Windows scaling makes the OS resize
    // the window itself as it lands. A second pass puts it exactly on the plan.
    if os_rect(window) != Some(plan.rect) {
        window.set_position(position)?;
        window.set_size(size)?;
    }
    Ok(())
}

/// Remember where the window is, for the placement it is showing.
///
/// A window the user has not moved since the app placed it keeps what was
/// already remembered (see `layout::position_to_remember`): the app shifting a
/// window to keep it on screen must not overwrite where the user docked it.
fn remember(shell: &mut Shell, rect: Rect) {
    let Some(mode) = shell.mode else { return };
    let placement = mode.placement();
    let keep = layout::position_to_remember(rect, shell.placed, shell.positions.get(placement));
    shell.positions.set(placement, keep);
}

/// Write the remembered positions to disk if they changed since the last write.
fn persist(app: &AppHandle) {
    let state = app.state::<ShellState>();
    let pending = {
        let shell = state.lock();
        (shell.positions != shell.on_disk).then(|| shell.positions.clone())
    };
    let Some(positions) = pending else { return };
    let Ok(dir) = app.path().app_config_dir() else {
        return;
    };
    match positions.save(&dir) {
        Ok(()) => state.lock().on_disk = positions,
        Err(err) => log::warn!("could not save window positions: {err}"),
    }
}

/// Switch to `mode` at `size`. Runs on the main thread.
fn show_mode(app: &AppHandle, mode: Mode, size: SizeSetting) -> Result<WindowInfo, String> {
    let window = app
        .get_webview_window(MAIN_WINDOW)
        .ok_or_else(|| "main window not found".to_string())?;
    let state = app.state::<ShellState>();

    // On the first call the window is still hidden at its built-in spot, which
    // means nothing; afterwards, where it is now is where the user left it.
    let first = state.lock().mode.is_none();
    let current = if first { None } else { visible_rect(&window) };

    // File that position under the placement being left, then look up the one
    // remembered for the placement being entered.
    let saved = {
        let mut shell = state.lock();
        if let Some(rect) = current {
            remember(&mut shell, rect);
        }
        shell.positions.get(mode.placement())
    };

    let Some(plan) = layout::plan_window(mode, size, saved, current, &monitors(&window)) else {
        // No monitor reported at all. Size the window and leave it where it is.
        let scale = match size {
            SizeSetting::Auto => layout::MIN_SCALE,
            SizeSetting::Percent(percent) => f64::from(percent) / 100.0,
        };
        let (width, height) = mode.base_size();
        {
            let mut shell = state.lock();
            shell.mode = Some(mode);
            shell.size = size;
            shell.applied = None;
            shell.placed = None;
        }
        window.set_zoom(scale).map_err(|err| err.to_string())?;
        window
            .set_size(LogicalSize::new(width * scale, height * scale))
            .map_err(|err| err.to_string())?;
        if first {
            let _ = window.show();
        }
        return Ok(WindowInfo {
            scale_percent: layout::percent(scale),
            auto_percent: layout::percent(layout::MIN_SCALE),
        });
    };

    {
        let mut shell = state.lock();
        shell.mode = Some(mode);
        shell.size = size;
        shell.applied = Some(Applied::of(&plan));
        shell.placed = Some(plan.rect);
        // A placement shown for the first time is remembered where it lands.
        // One with a usable remembered position keeps it, even when the
        // window had to be shifted to fit: that is still where the user put it.
        if saved.is_none() || saved.is_some_and(|rect| rect.x == plan.rect.x && rect.y == plan.rect.y) {
            shell.positions.set(mode.placement(), plan.rect);
        }
    }
    log::info!("window: {mode:?} at {size:?} -> {plan:?}");
    apply_plan(&window, &plan).map_err(|err| err.to_string())?;
    if first {
        let _ = window.show();
        let _ = window.set_focus();
    }
    persist(app);
    Ok(WindowInfo::of(&plan))
}

/// The window has stopped moving. Runs on the main thread.
///
/// Remembers where the user put it. And because it may now be on another
/// monitor — where Auto picks a different size, or where the chosen size no
/// longer fits — re-plans from its present corner and acts if the answer
/// changed. A move within one monitor changes nothing, so the window is left
/// exactly where the user dropped it.
fn settle(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let state = app.state::<ShellState>();
    let (mode, size, applied) = {
        let shell = state.lock();
        match shell.mode {
            Some(mode) => (mode, shell.size, shell.applied),
            None => return,
        }
    };
    let Some(rect) = visible_rect(&window) else {
        return;
    };

    if let Some(plan) = layout::plan_window(mode, size, None, Some(rect), &monitors(&window)) {
        let next = Applied::of(&plan);
        if applied != Some(next) {
            // Recorded before acting, so a size the OS refuses is tried once,
            // not on every later move.
            state.lock().applied = Some(next);
            log::info!("window: moved, re-planned {mode:?} at {size:?} -> {plan:?}");
            if apply_plan(&window, &plan).is_ok() {
                // The user chose this spot by dragging here; the app only
                // re-sized the window on it. Remember it as theirs.
                let mut shell = state.lock();
                shell.positions.set(mode.placement(), plan.rect);
                shell.placed = Some(plan.rect);
                drop(shell);
                let _ = window.emit(WINDOW_INFO_EVENT, WindowInfo::of(&plan));
                persist(app);
                return;
            }
        }
    }

    remember(&mut state.lock(), rect);
    persist(app);
}

/// The window is about to close: remember where it is, and write that down.
fn remember_on_close(app: &AppHandle) {
    let Some(window) = app.get_webview_window(MAIN_WINDOW) else {
        return;
    };
    let state = app.state::<ShellState>();
    if let Some(rect) = visible_rect(&window) {
        remember(&mut state.lock(), rect);
    }
    persist(app);
}

/// Debounce window moves: wait for them to stop, then settle on the main
/// thread (where footprint changes also run, so the two never interleave).
fn spawn_settle_thread(app: AppHandle, moves: Receiver<()>) {
    std::thread::spawn(move || {
        while moves.recv().is_ok() {
            loop {
                match moves.recv_timeout(SETTLE_DELAY) {
                    Ok(()) => continue,
                    Err(RecvTimeoutError::Timeout) => break,
                    Err(RecvTimeoutError::Disconnected) => return,
                }
            }
            let handle = app.clone();
            let _ = app.run_on_main_thread(move || settle(&handle));
        }
    });
}

/// Show the window after a delay if nothing else has by then.
fn spawn_show_fallback(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(SHOW_FALLBACK_DELAY);
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(window) = handle.get_webview_window(MAIN_WINDOW) {
                if !window.is_visible().unwrap_or(true) {
                    log::warn!("the frontend never asked for a window mode; showing the window");
                    let _ = window.show();
                }
            }
        });
    });
}

/* ---- commands ------------------------------------------------------------ */

/// Show a footprint: size the window to it, scale the UI, and put the window
/// where it belongs.
///
/// `mode` is `setup`, `collapsed`, `default` or `expanded`. `size_percent` is
/// the user's size setting: 100, 125, 150, 175 or 200, or `null` for Auto,
/// which is worked out for the monitor the window ends up on.
///
/// The window goes to the position remembered for the footprint's placement
/// (the pip, the strip, or setup), or else stays at its present corner; on the
/// first call after launch it is centred on the primary monitor if nothing is
/// remembered or the remembered monitor is gone. Either way it is kept wholly
/// inside the monitor's work area, shrinking to fit if the size is too big.
/// The first call also shows the window, which starts hidden.
///
/// Returns the size in effect, for the Settings screen to display.
///
/// Window behaviour is the only logic kept in the Rust backend — almost
/// everything else lives in the frontend (see the requirements). The rules
/// themselves are pure functions in `layout.rs`.
#[tauri::command]
fn set_window_mode(
    app: AppHandle,
    mode: String,
    size_percent: Option<u32>,
) -> Result<WindowInfo, String> {
    let mode = Mode::parse(&mode).ok_or_else(|| format!("unknown window mode: {mode}"))?;
    let size = SizeSetting::from_percent(size_percent)?;

    // All window work happens on the main thread, one piece at a time.
    let (reply, result) = mpsc::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let _ = reply.send(show_mode(&handle, mode, size));
    })
    .map_err(|err| err.to_string())?;
    result.recv().map_err(|err| err.to_string())?
}

/// Read the persisted user-settings file, or `None` if it does not exist yet.
///
/// This is plain file I/O — the frontend owns all parsing, defaults, and
/// schema migration, so the Rust side stays free of app logic.
#[tauri::command]
fn load_settings(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let path = app
        .path()
        .app_config_dir()
        .map_err(|err| err.to_string())?
        .join(SETTINGS_FILE);
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(err.to_string()),
    }
}

/// Write the user-settings file, creating the app config directory if needed.
#[tauri::command]
fn save_settings(app: tauri::AppHandle, contents: String) -> Result<(), String> {
    let dir = app.path().app_config_dir().map_err(|err| err.to_string())?;
    fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
    fs::write(dir.join(SETTINGS_FILE), contents).map_err(|err| err.to_string())
}

/// Hand off to winget to install the latest release.
///
/// The app is distributed through winget, so winget — not the app — owns
/// installs and upgrades (DR-11a). The app never downloads or self-installs;
/// it only detects a newer release and delegates here. This spawns
/// `winget upgrade` in its own console window via `start`, so it survives the
/// app closing and shows the user progress. The frontend closes the app right
/// after, so winget can replace the running executable.
#[tauri::command]
fn winget_upgrade(package_id: String) -> Result<(), String> {
    // `package_id` is an app-side constant, but validate anyway: restricting it
    // to winget PackageIdentifier characters guarantees nothing can be smuggled
    // onto the command line.
    if package_id.is_empty()
        || !package_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '+'))
    {
        return Err(format!("invalid winget package id: {package_id}"));
    }

    // `start` launches winget in a detached console, so the `spawn()` below
    // succeeds even when winget is missing — the user would just see the app
    // close with nothing happening. Probe for winget first, so the frontend
    // can surface a real error and fall back to the manual instructions.
    let winget_available = std::process::Command::new("cmd")
        .args(["/c", "where", "winget"])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|status| status.success())
        .unwrap_or(false);
    if !winget_available {
        return Err("winget was not found on this system".to_string());
    }

    std::process::Command::new("cmd")
        .args([
            "/c",
            "start",
            "",
            "winget",
            "upgrade",
            "--id",
            &package_id,
            "--exact",
            "--accept-package-agreements",
            "--accept-source-agreements",
        ])
        .spawn()
        .map(|_| ())
        .map_err(|err| err.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            let positions = app
                .path()
                .app_config_dir()
                .map(|dir| WindowState::load(&dir))
                .unwrap_or_default();
            let (moved, moves) = mpsc::channel();
            app.manage(ShellState {
                shell: Mutex::new(Shell {
                    mode: None,
                    size: SizeSetting::Auto,
                    applied: None,
                    placed: None,
                    on_disk: positions.clone(),
                    positions,
                }),
                moved,
            });
            spawn_settle_thread(app.handle().clone(), moves);
            spawn_show_fallback(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != MAIN_WINDOW {
                return;
            }
            match event {
                WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. } => {
                    if let Some(state) = window.try_state::<ShellState>() {
                        let _ = state.moved.send(());
                    }
                }
                WindowEvent::CloseRequested { .. } => remember_on_close(window.app_handle()),
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![
            set_window_mode,
            load_settings,
            save_settings,
            winget_upgrade
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
