-- CacheWraith on Hyprland (Lua config, Hyprland 0.53+).
--
-- You usually don't need this: CacheWraith applies the same rule itself at
-- start-up (via `hyprctl eval`) and re-applies it after config reloads.
-- Copy it into ~/.config/hypr/hyprland.lua only if you start the app with
-- CACHEWRAITH_HYPRLAND_RULES=0 or want the toggle keybind below.
--
-- Class is "Cachewraith" under XWayland (the default) and "cachewraith"
-- with CACHEWRAITH_WAYLAND=1. Pet titles are "CacheWraith" and
-- "CacheWraith · <pet>", so the "CacheWraith Settings" window is left alone.

hl.window_rule({
    name  = "cachewraith-pet",
    match = {
        class = "^[Cc]achewraith$",
        title = "^CacheWraith( · .+)?$",
    },
    float       = true,
    pin         = true, -- follow you across workspaces
    border_size = 0,
    no_shadow   = true,
    no_blur     = true,
    rounding    = 0,
    no_anim     = true,
})

-- Wayland gives apps no global shortcuts; let Hyprland call the CLI.
hl.bind("CTRL + SHIFT + SPACE", hl.dsp.exec_cmd("cachewraith --toggle"))

-- Start with the session (if your setup doesn't run XDG autostart entries):
-- hl.exec_cmd("cachewraith")
