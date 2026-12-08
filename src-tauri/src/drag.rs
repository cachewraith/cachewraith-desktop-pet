//! Dragging pet windows.
//!
//! On Windows and native Wayland the compositor moves the window
//! (`start_dragging`). On X11 and XWayland, which is how we run on Wayland
//! sessions, that path depends on each window manager handling
//! `_NET_WM_MOVERESIZE`, and some (Hyprland among them) do so unreliably for
//! XWayland clients. There the app moves the window itself: it follows the
//! absolute pointer position from the X server until the left button is
//! released, so the pet can be dropped anywhere, across monitors.

use tauri::{Runtime, WebviewWindow};

/// Start dragging `window`; returns immediately, the drag runs until the
/// mouse button is released.
pub fn start<R: Runtime>(window: WebviewWindow<R>) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    {
        use crate::platform::{detect_display, DisplayServer};
        let display = detect_display(|name| std::env::var(name).ok());
        if matches!(display, DisplayServer::X11 | DisplayServer::Xwayland) {
            linux::follow_pointer(window);
            return Ok(());
        }
    }
    window.start_dragging().map_err(|e| e.to_string())
}

/// Where the window goes when the pointer moved from `start` to `now`.
#[cfg(any(target_os = "linux", test))]
pub fn target_position(window_start: (i32, i32), start: (i32, i32), now: (i32, i32)) -> (i32, i32) {
    (
        window_start.0 + (now.0 - start.0),
        window_start.1 + (now.1 - start.1),
    )
}

#[cfg(target_os = "linux")]
mod linux {
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;
    use std::time::{Duration, Instant};

    use device_query::{DeviceQuery, DeviceState};
    use tauri::{PhysicalPosition, Runtime, WebviewWindow};

    /// ~120 Hz: smooth without measurable CPU cost.
    const FRAME: Duration = Duration::from_millis(8);
    /// Safety net if the release is never observed.
    const MAX_DRAG: Duration = Duration::from_secs(120);
    /// Only one window is dragged at a time.
    static DRAGGING: AtomicBool = AtomicBool::new(false);

    fn left_down(device: &DeviceState) -> Option<(bool, (i32, i32))> {
        let mouse = device.get_mouse();
        Some((*mouse.button_pressed.get(1)?, mouse.coords))
    }

    pub fn follow_pointer<R: Runtime>(window: WebviewWindow<R>) {
        if DRAGGING.swap(true, Ordering::AcqRel) {
            return;
        }
        thread::spawn(move || {
            run(&window);
            DRAGGING.store(false, Ordering::Release);
        });
    }

    fn run<R: Runtime>(window: &WebviewWindow<R>) {
        let Some(device) = DeviceState::checked_new() else {
            let _ = window.start_dragging();
            return;
        };
        let Some((true, pointer_start)) = left_down(&device) else {
            return; // button already released: it was a click, not a drag
        };
        let Ok(origin) = window.outer_position() else {
            return;
        };
        let window_start = (origin.x, origin.y);
        let mut last = window_start;
        let began = Instant::now();
        while began.elapsed() < MAX_DRAG {
            thread::sleep(FRAME);
            let Some((pressed, pointer)) = left_down(&device) else {
                break;
            };
            if !pressed {
                break;
            }
            let target = super::target_position(window_start, pointer_start, pointer);
            if target != last {
                let _ = window.set_position(PhysicalPosition::new(target.0, target.1));
                last = target;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn window_follows_pointer_delta() {
        assert_eq!(
            target_position((100, 200), (500, 500), (530, 480)),
            (130, 180)
        );
        // Crossing into a monitor at negative coordinates is allowed.
        assert_eq!(target_position((10, 10), (50, 50), (-400, 60)), (-440, 20));
    }
}
