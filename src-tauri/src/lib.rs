mod ai;
mod cli;
mod commands;
mod db;
#[cfg(desktop)]
mod drag;
mod events;
#[cfg(target_os = "linux")]
mod hyprland;
mod platform;
mod positioning;
#[cfg(desktop)]
mod shortcuts;
#[cfg(target_os = "linux")]
mod sound;
#[cfg(desktop)]
mod tray;
#[cfg(desktop)]
mod typing;
#[cfg(desktop)]
mod updates;

use tauri::WindowEvent;

/// Process-level preparation; call at the very top of `main`.
/// Exits right away for `--help` / `--version`.
pub fn prepare_environment() {
    if cli::print_and_exit_early() {
        std::process::exit(0);
    }
    platform::prepare_environment();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();

    // Must be the first plugin: a second launch forwards its arguments
    // (e.g. `--toggle`) to the running instance and exits.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
        cli::apply(app, cli::parse(&argv));
    }));

    let builder = builder
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_notification::init())
        .manage(db::Db::default());

    #[cfg(desktop)]
    let builder = builder
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init());

    builder
        .invoke_handler(tauri::generate_handler![
            commands::apply_saved_position,
            commands::reset_pet_position,
            commands::start_window_drag,
            commands::get_shortcut_status,
            commands::set_tray_tooltip,
            ai::ai_set_api_key,
            ai::ai_has_api_key,
            ai::ai_clear_api_key,
            ai::ai_chat,
            ai::ai_test_connection,
            platform::platform_info,
            #[cfg(target_os = "linux")]
            sound::sound_clip_play,
            #[cfg(target_os = "linux")]
            sound::sound_clip_stop,
            #[cfg(target_os = "linux")]
            sound::sound_tones,
            #[cfg(desktop)]
            updates::update_support,
            db::db_location,
            db::pet::pet_profile_load,
            db::pet::pet_profile_rename,
            db::pet::pet_stats_save,
            db::pet::pet_touch_interaction,
            db::pet::pet_progress_reset,
            db::pet::activity_log,
            db::pet::activity_clear,
            db::chat::chat_conversation_current,
            db::chat::chat_messages_load,
            db::chat::chat_message_save,
            db::chat::chat_conversation_clear,
            db::chat::chat_history_clear,
            db::characters::characters_load,
            db::characters::character_set_favorite,
            db::characters::characters_unlock_all,
            db::characters::active_pet_get,
            db::characters::active_pet_set,
            db::data::data_export,
            db::data::data_import,
            db::data::data_wipe,
        ])
        .setup(|app| {
            #[cfg(desktop)]
            {
                // Before any pet window maps: borderless, pinned pets on Hyprland.
                #[cfg(target_os = "linux")]
                hyprland::integrate();
                // A missing tray (no appindicator library, or a desktop
                // without a tray area) must not stop the app: fall back to
                // showing Settings so the user is never left without UI.
                if let Err(error) = tray::create_tray(app.handle()) {
                    eprintln!("[cachewraith] system tray unavailable: {error}");
                    cli::show_settings(app.handle());
                }
                shortcuts::register_toggle_shortcut(app.handle());
                typing::spawn_typing_watcher(app.handle().clone());
                // First launch with a flag, e.g. `cachewraith --settings`.
                let argv: Vec<String> = std::env::args().collect();
                match cli::parse(&argv) {
                    cli::Action::Activate => {}
                    action => cli::apply(app.handle(), action),
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the pet or settings window only hides it; the app
            // lives in the tray and quits exclusively through the tray
            // "Quit" entry. Companion windows really close (dismissal).
            if let WindowEvent::CloseRequested { api, .. } = event {
                if !window.label().starts_with("companion-") {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running CacheWraith");
}
