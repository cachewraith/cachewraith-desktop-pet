//! Command-line control. Launching `cachewraith --toggle` while the app is
//! already running forwards the flag to that instance (single-instance
//! plugin) instead of starting a second pet. This is how Wayland users bind
//! a hotkey, since Wayland gives apps no global shortcuts:
//!
//!   Hyprland:  hl.bind("CTRL + SHIFT + SPACE", hl.dsp.exec_cmd("cachewraith --toggle"))
//!   GNOME/KDE: add a custom keyboard shortcut running `cachewraith --toggle`

use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::events;

pub const HELP: &str = "\
CacheWraith - a friendly desktop ghost pet

Usage: cachewraith [OPTION]

  --toggle     show the pet if hidden, hide it if shown
  --show       show the pet
  --hide       hide the pet
  --settings   open the settings window
  --reset-position
               move the pet back to the bottom-right corner
  --version    print the version and exit
  --help       print this help and exit

Options are sent to the already running CacheWraith when there is one.
Set CACHEWRAITH_WAYLAND=1 to use native Wayland instead of XWayland.";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Toggle,
    Show,
    Hide,
    Settings,
    ResetPosition,
    Version,
    Help,
    /// Plain relaunch (e.g. from the app menu) of an already running app.
    Activate,
}

/// Parse argv (including the program name in position 0). The first
/// recognised flag wins; unknown arguments are ignored.
pub fn parse<S: AsRef<str>>(argv: &[S]) -> Action {
    for arg in argv.iter().skip(1) {
        match arg.as_ref() {
            "--toggle" => return Action::Toggle,
            "--show" => return Action::Show,
            "--hide" => return Action::Hide,
            "--settings" => return Action::Settings,
            "--reset-position" => return Action::ResetPosition,
            "--version" | "-V" => return Action::Version,
            "--help" | "-h" => return Action::Help,
            _ => {}
        }
    }
    Action::Activate
}

/// Handle `--help` / `--version` before any window exists. Returns true
/// when the process should exit.
pub fn print_and_exit_early() -> bool {
    let argv: Vec<String> = std::env::args().collect();
    match parse(&argv) {
        Action::Help => {
            println!("{HELP}");
            true
        }
        Action::Version => {
            println!("cachewraith {}", env!("CARGO_PKG_VERSION"));
            true
        }
        _ => false,
    }
}

fn set_pet_visible<R: Runtime>(app: &AppHandle<R>, visible: bool) {
    let Some(window) = app.get_webview_window("pet") else {
        return;
    };
    if visible {
        let _ = window.show();
        let _ = window.set_focus();
        let _ = app.emit(events::SHOW_PET, ());
    } else {
        let _ = window.hide();
        let _ = app.emit(events::HIDE_PET, ());
    }
}

pub fn show_settings<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window("settings") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// Apply an action to the running app.
pub fn apply<R: Runtime>(app: &AppHandle<R>, action: Action) {
    match action {
        Action::Toggle => crate::shortcuts::toggle_pet_visibility(app),
        Action::Show => set_pet_visible(app, true),
        Action::Hide => set_pet_visible(app, false),
        Action::Settings => show_settings(app),
        Action::ResetPosition => {
            if crate::positioning::reset_to_corner(app).is_ok() {
                let _ = app.emit(events::RESET_POSITION, ());
            }
            set_pet_visible(app, true);
        }
        Action::Activate => {
            set_pet_visible(app, true);
            show_settings(app);
        }
        Action::Version | Action::Help => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_flags_after_program_name() {
        assert_eq!(parse(&["cachewraith", "--toggle"]), Action::Toggle);
        assert_eq!(parse(&["cachewraith", "--settings"]), Action::Settings);
        assert_eq!(
            parse(&["cachewraith", "--reset-position"]),
            Action::ResetPosition
        );
        assert_eq!(parse(&["cachewraith", "-V"]), Action::Version);
    }

    #[test]
    fn first_known_flag_wins_and_unknown_are_ignored() {
        assert_eq!(parse(&["cw", "--nope", "--hide", "--show"]), Action::Hide);
        assert_eq!(parse(&["cw"]), Action::Activate);
        // The program name itself is never treated as a flag.
        assert_eq!(parse(&["--toggle"]), Action::Activate);
    }
}
