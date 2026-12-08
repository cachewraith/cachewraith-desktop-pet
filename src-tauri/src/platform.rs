//! Platform facts and start-up tweaks.
//!
//! A desktop pet needs three things Wayland deliberately withholds from
//! clients: placing its own window, staying above other windows, and global
//! keyboard input. On a Wayland session that also runs XWayland we
//! therefore prefer the X11 backend (GNOME, KDE and wlroots compositors all
//! honour X11 positioning and "keep above" for XWayland clients). Users can
//! opt out with `CACHEWRAITH_WAYLAND=1`.

use serde::Serialize;

/// Where the API key is kept, named the way users know it.
#[cfg(target_os = "windows")]
pub const KEYSTORE_NAME: &str = "Windows Credential Manager";
#[cfg(target_os = "macos")]
pub const KEYSTORE_NAME: &str = "macOS Keychain";
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
pub const KEYSTORE_NAME: &str = "system keyring (Secret Service)";

/// Display server the app is actually using.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DisplayServer {
    Windows,
    Macos,
    X11,
    /// X11 client on a Wayland session (our default there).
    Xwayland,
    /// Native Wayland: positioning, always-on-top and global input are up
    /// to the compositor.
    Wayland,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformInfo {
    pub os: &'static str,
    pub display: DisplayServer,
    pub keystore: &'static str,
    /// Desktop environment / compositor as reported by XDG_CURRENT_DESKTOP.
    pub desktop: Option<String>,
    /// False when no audio output device can be opened.
    pub sound_available: bool,
    /// True on Linux: sounds are played by Rust, not the webview.
    pub native_sound: bool,
}

/// Linux plays sound natively (see `sound.rs`), so this is true whenever
/// an audio output device can be opened. Elsewhere the webview plays it.
pub fn sound_available() -> bool {
    #[cfg(target_os = "linux")]
    {
        crate::sound::available()
    }
    #[cfg(not(target_os = "linux"))]
    {
        true
    }
}

/// Decide the display backend from the session's environment variables.
/// Pure so it can be unit-tested; `env` returns a variable's value.
pub fn detect_display(env: impl Fn(&str) -> Option<String>) -> DisplayServer {
    if cfg!(target_os = "windows") {
        return DisplayServer::Windows;
    }
    if cfg!(target_os = "macos") {
        return DisplayServer::Macos;
    }
    let set = |name: &str| env(name).is_some_and(|v| !v.is_empty());
    let wayland_session =
        set("WAYLAND_DISPLAY") || env("XDG_SESSION_TYPE").as_deref() == Some("wayland");
    let backend = env("GDK_BACKEND").unwrap_or_default();
    match (wayland_session, backend.split(',').next().unwrap_or("")) {
        (false, _) => DisplayServer::X11,
        (true, "x11") => DisplayServer::Xwayland,
        (true, _) => DisplayServer::Wayland,
    }
}

/// The GDK backend to force before GTK starts, if any (GTK is Linux-only).
#[cfg(target_os = "linux")]
///
/// Compositors such as Hyprland export `GDK_BACKEND=wayland,x11` for every
/// app; that is a session-wide preference list, not a choice made for this
/// app, so it is overridden too. `CACHEWRAITH_WAYLAND=1` is the opt-out.
pub fn preferred_gdk_backend(env: impl Fn(&str) -> Option<String>) -> Option<&'static str> {
    let set = |name: &str| env(name).is_some_and(|v| !v.is_empty());
    let opted_out = env("CACHEWRAITH_WAYLAND").as_deref() == Some("1");
    let already_x11 = env("GDK_BACKEND").as_deref() == Some("x11");
    (set("WAYLAND_DISPLAY") && set("DISPLAY") && !opted_out && !already_x11).then_some("x11")
}

/// Call first thing in `main`, before any thread or GTK exists.
pub fn prepare_environment() {
    #[cfg(target_os = "linux")]
    if let Some(backend) = preferred_gdk_backend(|name| std::env::var(name).ok()) {
        // Safe: single-threaded at this point (start of main).
        std::env::set_var("GDK_BACKEND", backend);
    }
}

#[tauri::command]
pub fn platform_info() -> PlatformInfo {
    PlatformInfo {
        os: std::env::consts::OS,
        display: detect_display(|name| std::env::var(name).ok()),
        keystore: KEYSTORE_NAME,
        desktop: std::env::var("XDG_CURRENT_DESKTOP")
            .ok()
            .filter(|v| !v.is_empty()),
        sound_available: sound_available(),
        native_sound: cfg!(target_os = "linux"),
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        move |name| map.get(name).cloned()
    }

    #[test]
    fn plain_x11_session() {
        let e = env(&[("DISPLAY", ":0")]);
        assert_eq!(detect_display(&e), DisplayServer::X11);
        assert_eq!(preferred_gdk_backend(&e), None);
    }

    #[test]
    fn wayland_with_xwayland_prefers_x11() {
        let e = env(&[("WAYLAND_DISPLAY", "wayland-1"), ("DISPLAY", ":1")]);
        assert_eq!(preferred_gdk_backend(&e), Some("x11"));
    }

    #[test]
    fn wayland_without_xwayland_stays_native() {
        let e = env(&[("WAYLAND_DISPLAY", "wayland-1")]);
        assert_eq!(preferred_gdk_backend(&e), None);
        assert_eq!(detect_display(&e), DisplayServer::Wayland);
    }

    #[test]
    fn session_wide_backend_lists_are_overridden() {
        // Hyprland / Omarchy export this for every app.
        let e = env(&[
            ("WAYLAND_DISPLAY", "wayland-1"),
            ("DISPLAY", ":1"),
            ("GDK_BACKEND", "wayland,x11"),
        ]);
        assert_eq!(preferred_gdk_backend(&e), Some("x11"));
        assert_eq!(detect_display(&e), DisplayServer::Wayland);
    }

    #[test]
    fn opt_out_keeps_native_wayland() {
        let e = env(&[
            ("WAYLAND_DISPLAY", "wayland-1"),
            ("DISPLAY", ":1"),
            ("GDK_BACKEND", "wayland,x11"),
            ("CACHEWRAITH_WAYLAND", "1"),
        ]);
        assert_eq!(preferred_gdk_backend(&e), None);
    }

    #[test]
    fn forced_x11_on_wayland_is_xwayland() {
        let e = env(&[
            ("WAYLAND_DISPLAY", "wayland-1"),
            ("DISPLAY", ":1"),
            ("GDK_BACKEND", "x11"),
        ]);
        assert_eq!(detect_display(&e), DisplayServer::Xwayland);
    }
}
