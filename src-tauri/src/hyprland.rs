//! Hyprland integration (Linux only).
//!
//! Hyprland draws a border, shadow and rounding around every window and
//! keeps floating windows on one workspace, which makes a transparent
//! desktop pet look boxed in, most visibly as a coloured outline when the
//! mouse hovers it. When running under Hyprland we therefore:
//!
//! 1. add a window rule for our pet windows (float, pin to all
//!    workspaces, no border/shadow/blur/rounding/animation), so windows
//!    opened later are styled as they map; and
//! 2. listen on Hyprland's event socket and set the same properties on each
//!    pet window directly when it opens or the config is reloaded (a reload
//!    drops rules added at runtime).
//!
//! Only our own windows are touched and nothing is written to the user's
//! config. Opt out with `CACHEWRAITH_HYPRLAND_RULES=0`.

use std::io::{BufRead, BufReader};
use std::os::unix::net::UnixStream;
use std::path::PathBuf;
use std::process::Command;
use std::thread;

/// Title of the settings window (tauri.conf.json); every other window of
/// ours is a pet: "CacheWraith" or "CacheWraith · <pet name>".
const SETTINGS_TITLE: &str = "CacheWraith Settings";

/// Regex for the rule's title match; excludes the settings window.
const PET_TITLE_REGEX: &str = "^CacheWraith( · .+)?$";

/// Per-window properties; Hyprland expects string values.
const PROPS: [(&str, &str); 5] = [
    ("border_size", "0"),
    ("no_shadow", "1"),
    ("no_blur", "1"),
    ("rounding", "0"),
    ("no_anim", "1"),
];

fn rule_lua() -> String {
    format!(
        r#"hl.window_rule({{ name = "cachewraith-pet", match = {{ class = "^[Cc]achewraith$", title = "{PET_TITLE_REGEX}" }}, float = true, pin = true, border_size = 0, no_shadow = true, no_blur = true, rounding = 0, no_anim = true }})"#
    )
}

/// One `hyprctl eval` call styling a window. `hyprctl eval` prefixes the
/// code with `return`, so several dispatches go inside a function.
fn style_lua(address: &str) -> String {
    let calls: String = PROPS
        .iter()
        .map(|(prop, value)| {
            format!(
                r#"hl.dispatch(hl.dsp.window.set_prop({{ window = "address:0x{address}", prop = "{prop}", value = "{value}" }})) "#
            )
        })
        .collect();
    format!("(function() {calls}end)()")
}

pub fn is_pet_window(class: &str, title: &str) -> bool {
    class.eq_ignore_ascii_case("cachewraith") && title != SETTINGS_TITLE
}

/// Parse `openwindow>>ADDRESS,WORKSPACE,CLASS,TITLE`; returns the address
/// (hex, no `0x`) when it is one of our pet windows.
pub fn pet_from_open_event(line: &str) -> Option<String> {
    let payload = line.strip_prefix("openwindow>>")?;
    let mut parts = payload.splitn(4, ',');
    let address = parts.next()?;
    let _workspace = parts.next()?;
    let class = parts.next()?;
    let title = parts.next().unwrap_or("");
    let address = address.trim_start_matches("0x");
    let valid = !address.is_empty() && address.chars().all(|c| c.is_ascii_hexdigit());
    (valid && is_pet_window(class, title)).then(|| address.to_string())
}

fn hyprctl(args: &[&str]) -> Option<String> {
    let output = Command::new("hyprctl").args(args).output().ok()?;
    output
        .status
        .success()
        .then(|| String::from_utf8_lossy(&output.stdout).trim().to_string())
}

fn eval(code: &str) -> bool {
    hyprctl(&["eval", code]).is_some_and(|out| out == "ok")
}

fn add_rule() {
    if !eval(&rule_lua()) {
        eprintln!(
            "[cachewraith] could not add the Hyprland window rule (Hyprland without Lua \
             config?); see packaging/linux/hyprland/ for manual rules"
        );
    }
}

fn style_window(address: &str) {
    eval(&style_lua(address));
}

/// Style every pet window that is already open.
fn style_existing() {
    let Some(json) = hyprctl(&["clients", "-j"]) else {
        return;
    };
    let Ok(serde_json::Value::Array(clients)) = serde_json::from_str(&json) else {
        return;
    };
    for client in clients {
        let field = |name: &str| client.get(name).and_then(|v| v.as_str()).unwrap_or("");
        if is_pet_window(field("class"), field("title")) {
            style_window(field("address").trim_start_matches("0x"));
        }
    }
}

fn event_socket() -> Option<PathBuf> {
    let signature = std::env::var("HYPRLAND_INSTANCE_SIGNATURE").ok()?;
    let runtime = std::env::var("XDG_RUNTIME_DIR").ok()?;
    Some(
        PathBuf::from(runtime)
            .join("hypr")
            .join(signature)
            .join(".socket2.sock"),
    )
}

/// Start the integration if we run under Hyprland. Never blocks start-up.
pub fn integrate() {
    if std::env::var("CACHEWRAITH_HYPRLAND_RULES").as_deref() == Ok("0") {
        return;
    }
    let Some(socket) = event_socket() else {
        return; // not Hyprland
    };
    thread::spawn(move || {
        add_rule();
        style_existing();
        let Ok(stream) = UnixStream::connect(&socket) else {
            eprintln!("[cachewraith] Hyprland event socket unavailable");
            return;
        };
        for line in BufReader::new(stream).lines() {
            let Ok(line) = line else { break };
            if let Some(address) = pet_from_open_event(&line) {
                style_window(&address);
            } else if line.starts_with("configreloaded>>") {
                add_rule();
                style_existing();
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognises_pet_windows_but_not_settings() {
        assert!(is_pet_window("Cachewraith", "CacheWraith"));
        assert!(is_pet_window("cachewraith", "CacheWraith · NullCat"));
        assert!(!is_pet_window("Cachewraith", "CacheWraith Settings"));
        assert!(!is_pet_window("firefox", "CacheWraith"));
    }

    #[test]
    fn parses_open_events() {
        assert_eq!(
            pet_from_open_event("openwindow>>555ce17d94a0,41,Cachewraith,CacheWraith"),
            Some("555ce17d94a0".into())
        );
        // Titles may contain commas.
        assert_eq!(
            pet_from_open_event("openwindow>>abc,1,cachewraith,CacheWraith · A, B"),
            Some("abc".into())
        );
        assert_eq!(
            pet_from_open_event("openwindow>>abc,1,Cachewraith,CacheWraith Settings"),
            None
        );
        assert_eq!(
            pet_from_open_event("activewindow>>Cachewraith,CacheWraith"),
            None
        );
        // Never interpolate anything but a hex address into Lua.
        assert_eq!(
            pet_from_open_event("openwindow>>\") os.exit(\",1,Cachewraith,CacheWraith"),
            None
        );
    }

    #[test]
    fn style_code_is_one_returnable_expression() {
        let code = style_lua("abc123");
        assert!(code.starts_with("(function() "));
        assert!(code.ends_with("end)()"));
        assert_eq!(code.matches("hl.dispatch(").count(), PROPS.len());
        assert!(code.contains(r#"window = "address:0xabc123""#));
    }
}
