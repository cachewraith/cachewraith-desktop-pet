# Contributing to CacheWraith

Thanks for helping the little ghost grow!

## Getting started

1. Install the prerequisites listed in the README for your OS (Windows: Node.js, Rust MSVC,
   C++ Build Tools; Linux: Node.js, Rust and the WebKitGTK/tray/keyring/GStreamer packages).
2. `npm install`
3. `npm run tauri dev`

## Before opening a pull request

Run everything:

```bash
npm run check                 # prettier + eslint + tsc + vitest
cd src-tauri
cargo fmt
cargo clippy --all-targets -- -D warnings
cargo test
```

CI (`.github/workflows/ci.yml`) runs the same checks on Ubuntu and Windows for every pull
request into `master`, and after each merge also builds the installers and install-tests the
Linux packages on Debian, Ubuntu, Fedora and Arch.

## Guidelines

- Strict TypeScript; avoid `any`.
- Keep modules small and focused; the webview has no SQL access at all — storage goes through
  the Rust commands in `src-tauri/src/db`, wrapped by the repositories in `src/features/*`.
- Test Linux changes on both X11/XWayland and, where relevant, native Wayland
  (`CACHEWRAITH_WAYLAND=1`).
- Event names live in `src/types/events.ts` and `src-tauri/src/events.rs` — keep them in sync.
- Never commit API keys, `.env` files with secrets, databases or build output.
- New logic should come with Vitest tests when it is testable without a real window.
- Animation belongs in the PixiJS layer (`src/components/pet/ghost.ts`), not in React state.

## Commit style

Short imperative subject lines ("Add walk particles"), body only when the why is not obvious.
