# CacheWraith 👻

[![CI](https://github.com/cachewraith/cachewraith-desktop-pet/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/cachewraith/cachewraith-desktop-pet/actions/workflows/ci.yml)

A lightweight animated pixel-art AI desktop pet for **Windows and Linux** (Arch, Omarchy,
Ubuntu, Debian, Fedora). CacheWraith is a small, friendly digital ghost that floats above your
windows: it idles, walks, sleeps, eats, celebrates — and chats with you, either fully offline or
powered by your own OpenAI API key.

## Screenshots

> _Placeholders — add screenshots here._
>
> - Pet floating on the desktop
> - Chat panel open
> - Settings window

## Features

- Transparent, borderless, always-on-top pet window near the bottom-right corner
- Drag the ghost anywhere; its position is remembered and restored (monitor-aware — if a saved
  position is off-screen after a monitor change, it snaps back to the primary monitor)
- System tray with Show/Hide, Talk, Feed, autostart + mute toggles, Reset Position, About, Quit
- Global shortcut **Ctrl+Shift+Space** toggles pet visibility, plus a `cachewraith --toggle`
  command for Wayland compositor keybinds
- XState-driven behavior: idle, walking, sleeping, happy, sad, hungry, eating, talking,
  celebrating, dragging, hidden
- Twelve pixel-art pets with shading, outlines and per-pet effects
- Pet statistics (happiness, energy, hunger, XP, levels) persisted in SQLite
- Compact chat panel with history; works fully offline with local fallback replies
- Optional OpenAI integration (Responses API) — the key is stored in the OS keystore
  (**Windows Credential Manager** or the Linux **Secret Service** keyring), never in files,
  code or the database
- Settings window: General, Pet, Pet Library, AI, Data (JSON export/import) and About
- First-run onboarding, optional notifications, small sound effects
- Start on login via the official Tauri autostart plugin

## Technology stack

Tauri 2 · Rust · React 19 · TypeScript (strict) · Vite 7 · PixiJS 8 · XState 5 ·
SQLite (sqlx, owned by the Rust side) · tauri-plugin-store / autostart / notification /
global-shortcut / single-instance · ESLint · Prettier · Vitest

## Install

Download the installer for your system from the latest CI run (Actions → CI → artifacts) or a
release:

| System | Package | Install |
| --- | --- | --- |
| Windows 10/11 | `CacheWraith_*_x64-setup.exe` or `.msi` | run the installer |
| Ubuntu 22.04+ / Debian 12+ | `CacheWraith_*_amd64.deb` | `sudo apt install ./CacheWraith_*_amd64.deb` |
| Fedora | `CacheWraith-*.x86_64.rpm` | `sudo dnf install ./CacheWraith-*.x86_64.rpm` |
| Arch / Omarchy | `packaging/arch/PKGBUILD` | `cd packaging/arch && makepkg -si` |
| Any Linux | `CacheWraith_*_amd64.AppImage` | `chmod +x` it and run |

Every merge to `master` install-tests the `.deb`, `.rpm` and Arch dependencies on Debian 12/13,
Ubuntu 22.04/24.04, Fedora and Arch (see `.github/workflows/ci.yml`). Linux users on Wayland
should read [Linux and Wayland](#linux-and-wayland).

## Prerequisites for building

All platforms: **Node.js ≥ 20** and **Rust stable** (<https://rustup.rs>).

**Windows**

| Tool | Install |
| --- | --- |
| Rust (stable MSVC) | `winget install Rustlang.Rustup` then `rustup default stable-x86_64-pc-windows-msvc` |
| Microsoft C++ Build Tools | `winget install Microsoft.VisualStudio.2022.BuildTools` (select "Desktop development with C++") |
| WebView2 Runtime | Preinstalled on Windows 10/11; otherwise `winget install Microsoft.EdgeWebView2Runtime` |

**Linux** (WebKitGTK 4.1, tray, keyring and sound libraries)

```bash
# Arch / Omarchy
sudo pacman -S --needed base-devel webkit2gtk-4.1 libayatana-appindicator librsvg dbus \
  gst-plugins-base gst-plugins-good nodejs npm rustup

# Ubuntu / Debian
sudo apt install build-essential libwebkit2gtk-4.1-dev libayatana-appindicator3-dev \
  librsvg2-dev libxdo-dev libssl-dev libdbus-1-dev \
  gstreamer1.0-plugins-base gstreamer1.0-plugins-good

# Fedora
sudo dnf install webkit2gtk4.1-devel libayatana-appindicator-gtk3-devel librsvg2-devel \
  openssl-devel dbus-devel gstreamer1-plugins-base gstreamer1-plugins-good \
  @development-tools
```

## Setup

```bash
npm install
```

## Development

```bash
npm run tauri dev      # run the desktop app with hot reload
npm run dev            # frontend only (browser, limited functionality)
```

Frontend checks:

```bash
npm run check          # format:check + lint + typecheck + tests
npm run lint           # ESLint
npm run lint:fix
npm run format         # Prettier write
npm run format:check
npm run typecheck      # tsc --noEmit
npm test               # Vitest
```

Rust checks (run inside `src-tauri/`):

```bash
cargo fmt
cargo clippy --all-targets -- -D warnings
cargo test                          # unit + database tests
cargo test -- --ignored keystore    # round-trips a secret through your real OS keystore
```

## Continuous integration

`.github/workflows/ci.yml` runs on every pull request into `master` and on every push to
`master` (so each merge is checked again):

| Job | When | What |
| --- | --- | --- |
| Frontend | PRs + master | Prettier, ESLint, `tsc`, Vitest, production build |
| Rust (Ubuntu 22.04, Windows) | PRs + master | `cargo fmt --check`, clippy `-D warnings`, `cargo test` |
| Installers | master | `.deb`, `.rpm`, AppImage, `.msi`, NSIS `.exe` as downloadable artifacts |
| Install test | master | installs the packages on Debian 12/13, Ubuntu 22.04/24.04, Fedora and Arch, then checks shared libraries, `--version`, `--help` and the desktop entry |

To block merges that fail, mark **Frontend** and both **Rust** jobs as required status checks
under Settings → Branches → branch protection for `master`.

## Updates

Settings → General → **Updates** checks GitHub for a newer release and, with one click on
**Update & restart**, downloads it, verifies its signature, installs it and restarts the app.
Settings also checks quietly when it opens and shows an "Update" badge in the sidebar (turn
this off with the "Check automatically" switch).

| Installed from | In-app update |
| --- | --- |
| Windows `.exe` / `.msi` | yes |
| AppImage | yes (replaced in place) |
| `.deb` / `.rpm` | yes, through a graphical `pkexec` password prompt |
| Arch PKGBUILD, source or `tauri dev` builds | no — update the way you installed (`makepkg -si`, `git pull`) |

### Publishing a release (maintainers)

Updates are signed with a private key that never leaves the maintainer's machine and GitHub
secrets. The public half is in `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).

1. One-time: add the key as repository secrets (from the repo directory):

   ```bash
   gh secret set TAURI_SIGNING_PRIVATE_KEY < ~/.tauri/cachewraith-desktop-pet.key
   gh secret set TAURI_SIGNING_PRIVATE_KEY_PASSWORD < ~/.tauri/cachewraith-desktop-pet.key.password
   ```

   Back up both files: if the key or password is lost, existing installs can never receive
   another update.

2. Bump the version in `package.json`, `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`,
   merge, then push a tag: `git tag v0.4.0 && git push origin v0.4.0`.

`.github/workflows/release.yml` then checks that the tag matches all three versions, builds and
signs the Windows and Linux installers, attaches `latest.json` (the manifest the Update button
reads), and publishes the release once every platform has uploaded.

## Production build

```bash
npm run tauri build
```

Output lands in `src-tauri/target/release/bundle/`: `nsis/` and `msi/` on Windows; `deb/`,
`rpm/` and `appimage/` on Linux. Local builds are unsigned; to produce signed updater
artifacts like a release, run with `--config src-tauri/tauri.release.conf.json` and the two
`TAURI_SIGNING_PRIVATE_KEY*` variables set (the key's contents, not its path).

## Project structure

```text
src/                    React frontend
├── app/                App shells (pet window, settings window, error boundary)
├── components/         pet / chat / settings UI components
├── features/           pet (machine, stats, repo, service), chat, settings logic
├── services/           ai, database, storage, autostart, notifications, shortcuts, sound, windows
├── styles/             plain CSS, organized per surface
├── types/              shared types incl. central event names
└── utils/              logger, clamp

src-tauri/              Rust backend
├── capabilities/       Tauri permission capabilities (least privilege)
├── icons/              generated project-owned icons (scripts/generate-icon.mjs)
├── migrations/         SQLite migrations (embedded and run by src/db/mod.rs)
└── src/                lib.rs, tray.rs, positioning.rs, shortcuts.rs, ai.rs, commands.rs,
                        db/ (pet, chat, characters, data import/export, stat rules)
```

## AI configuration

1. Open **Settings → AI** (tray icon → Open Settings).
2. Enable AI, paste your OpenAI API key, and click **Save key**.
3. Optionally change the model (default: `gpt-5-mini`) and the pet personality.
4. Click **Test connection**.

**Privacy / key handling:** the key is stored in the OS keystore via the Rust `keyring` crate:
the Windows Credential Manager, or on Linux the Secret Service (GNOME Keyring, KWallet or
KeePassXC must be running). It is never written to preferences, SQLite, logs or the frontend. All OpenAI
requests are sent from the Rust side using the Responses API. Using your own key may incur
costs billed by OpenAI. Without a key, CacheWraith answers with honest local fallback phrases —
it never fakes an AI response.

## Database location

`%APPDATA%\com.cachewraith.desktoppet\cachewraith.db` (shown precisely in Settings → Data).
Preferences live next to it in `preferences.json`.

The database is owned by the Rust backend (`src-tauri/src/db`). The webview has no SQL
permission: it calls typed commands such as `pet_stats_save` or `data_import`, and Rust
validates and clamps every value and runs multi-step writes (import, reset, pet selection) in
a single transaction. Import/export validation lives there too, with unit tests
(`cargo test` in `src-tauri/`).

To change the schema, add a new file under `src-tauri/migrations/` and register it in
`migrations()` in `src-tauri/src/db/mod.rs`. Never edit a migration that has shipped: sqlx
checksums each one, and an edited file stops existing databases from opening.

## Creating Custom Pets

Built-in pets live in `src/assets/pets/<pet-slug>/`. Each character has a `manifest.json`, a
`thumbnail.png`, and horizontal PNG frame strips in `sprites/`. The renderer validates manifests
before loading them, and falls back to the bundled CacheWraith character if an asset is invalid.

| Built-in pet | Category | Rarity |
| --- | --- | --- |
| CacheWraith | Ghost | Common |
| ByteBunny | Animal | Common |
| NullCat | Animal | Rare |
| PingPup | Animal | Common |
| StackBot | Robot | Uncommon |
| GlitchSlime | Slime | Rare |
| EmberFox | Elemental | Epic |
| MossMunch | Nature | Uncommon |
| LunarMoth | Fantasy | Epic |
| OrbitOrb | Space | Rare |
| FrostFang | Elemental | Epic |
| RuneOwl | Fantasy | Legendary |

### Folder and manifest

```text
src/assets/pets/my-pet/
├── manifest.json
├── thumbnail.png
└── sprites/
    ├── idle.png
    ├── walk.png
    ├── sleep.png
    ├── happy.png
    ├── sad.png
    ├── hungry.png
    ├── eat.png
    ├── talk.png
    └── celebrate.png
```

Copy an existing `manifest.json` as the template. Give the pet a unique `id`, matching folder
`slug`, number, description, category, rarity, dialogue arrays, and an animation entry for every
required state. Each sprite sheet is a single horizontal row of equally sized frames; the manifest
declares `frameWidth`, `frameHeight`, `frameCount`, and `frameRate`. Built-ins use 32×32 pixel
frames and scale them by whole-number factors. Keep transparent backgrounds, hard pixel edges,
and use nearest-neighbor scaling—never blurred interpolation.

The required animations are `idle`, `walk`, `sleep`, `happy`, `sad`, `hungry`, `eat`, `talk`, and
`celebrate`. Missing files safely fall back to idle and then CacheWraith, but a complete custom pet
should provide all nine. Optional visual effects and dialogue are documented by the matching
built-in manifests. Test a new pet with `npm run typecheck`, `npm run build`, and by selecting it
from Pet Library. Built-in additions also need a seed row in `pet_characters`, added through a **new** migration
(see "Database location" above; never edit `0002_pet_characters.sql`) so unlock/favorite state is
persisted and the pet can be selected.

Only add artwork you own or are licensed to distribute. Imported packs must contain data and PNG
assets only: reject executable code, remote URLs, misleading copyrighted characters, and malformed
or oversized sprite files.

## Autostart

Settings → General → “Start with Windows” / “Start on login” uses the official Tauri autostart
plugin: a registry Run key (current user) on Windows, `~/.config/autostart/CacheWraith.desktop`
on Linux. The switch always reflects the real OS state; failures are reported instead of
silently claimed. Compositors that don't run XDG autostart entries (some Hyprland setups) need
`exec-once = cachewraith` / `hl.exec_cmd("cachewraith")` instead.

## Linux and Wayland

CacheWraith runs on X11 and Wayland. Wayland deliberately stops apps from placing their own
windows, staying on top, and reading global keys, which is exactly what a desktop pet needs. So
on a Wayland session with XWayland (the default on GNOME, KDE, Hyprland/Omarchy, Sway) the app
runs through **XWayland**, where it can position itself and keep above other windows. Set
`CACHEWRAITH_WAYLAND=1` to force native Wayland instead; the compositor then decides where the
pet goes.

**Command line.** A second launch talks to the running pet instead of starting another one:

```bash
cachewraith --toggle     # show/hide (bind this to a key on Wayland)
cachewraith --show | --hide | --settings | --reset-position | --version | --help
```

**Hotkey on Wayland.** `Ctrl+Shift+Space` only reaches the app while an XWayland window has
focus. Bind the CLI in your compositor instead:

- **Hyprland / Omarchy:** add a bind such as
  `hl.bind("CTRL + SHIFT + SPACE", hl.dsp.exec_cmd("cachewraith --toggle"))`. Snippets are in
  [`packaging/linux/hyprland/`](packaging/linux/hyprland/) (`cachewraith.lua` for Lua configs,
  checked with `Hyprland --verify-config`; `cachewraith.conf` for older `hyprland.conf`
  setups), installed by the Arch package to `/usr/share/cachewraith/hyprland/`.
- **GNOME:** Settings → Keyboard → Custom Shortcuts → command `cachewraith --toggle`.
- **KDE Plasma:** System Settings → Shortcuts → Add New → Command → `cachewraith --toggle`.

**Hyprland borders.** Hyprland draws a border, shadow and rounding around every window,
which shows up as an outline around the pet when you hover it. CacheWraith removes these from
its own pet windows automatically (and pins them to all workspaces): at start-up it adds a
window rule with `hyprctl eval`, and it restyles its windows after every config reload.
Nothing is written to your config. Opt out with `CACHEWRAITH_HYPRLAND_RULES=0`.

**Dragging.** On X11 and XWayland the app moves the window itself, following the pointer
until you release the button, so you can drop the pet anywhere on any monitor regardless of
how your window manager handles drag requests. `cachewraith --reset-position` brings it back if
it ever ends up off-screen.

**Tray.** Needs `libayatana-appindicator` and a tray host: GNOME requires the AppIndicator
extension (preinstalled on Ubuntu); on Hyprland, Waybar's `tray` module. Without a tray the app
opens Settings on start so you are never left without controls.

**Typing reaction.** The pet types along by reading the X11 keymap, so it reacts to typing in
X11/XWayland apps only; native Wayland windows don't expose key state to other apps.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+Shift+Space` | Toggle pet visibility (global) |
| `Enter` | Send chat message |
| `Shift+Enter` | New line in chat |
| `Esc` | Close chat panel |

## Troubleshooting

- **Pet is invisible** — press `Ctrl+Shift+Space` or double-click the tray icon. Use tray →
  Reset Pet Position if it ended up off-screen.
- **Shortcut not working** — another app may own `Ctrl+Shift+Space`; Settings → General shows
  the registration status.
- **Blank window** — Windows: make sure the WebView2 Runtime is installed. Linux (often
  NVIDIA): start with `WEBKIT_DISABLE_DMABUF_RENDERER=1 cachewraith`.
- **No sound on Linux** — install the GStreamer base and good plugins
  (`gst-plugins-good` / `gstreamer1.0-plugins-good` / `gstreamer1-plugins-good`).
- **"Could not … the system keyring" on Linux** — start a Secret Service provider such as
  GNOME Keyring, KWallet or KeePassXC.
- **Pet has a border or tiles on Hyprland** — the automatic rule needs `hyprctl` and a Lua
  config (Hyprland 0.53+); on older versions add `packaging/linux/hyprland/cachewraith.conf`.
- **AI errors** — Settings → AI → Test connection distinguishes invalid keys, rate limits and
  network problems.
- **Build fails with linker errors** — Windows: install the Microsoft C++ Build Tools workload.
  Linux: install the development packages listed under prerequisites.

## Known limitations

- Within its 280×320 window rectangle the transparent area still captures mouse events
  (Tauri/WebView2/WebKitGTK have no per-pixel hit testing).
- A pending AI request cannot be aborted mid-flight; a newer message simply supersedes it.
- The global shortcut is fixed to `Ctrl+Shift+Space` in this MVP; on Wayland use a compositor
  keybind for `cachewraith --toggle` instead.
- macOS is not built or tested.
- Import/export uses copy/paste JSON instead of file dialogs (keeps filesystem permissions at
  zero).

## Roadmap

1. Per-pixel window hit-testing so clicks pass through empty areas.
2. Configurable global shortcut and more pet skins/accessories.
3. Streaming AI responses with cancel support.

## License

MIT — see [LICENSE](LICENSE).
