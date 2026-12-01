## Agent skills

### Issue tracker

Issues and specs for this repo live in GitHub Issues. Use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default labels `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Use the single-context layout: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

### Architecture

- Bridge contract: `src/shared/types.ts` (`DesktopBridge` / `window.desktop`), implemented by `src/renderer/src/tauri-bridge.ts` and Rust commands in `src-tauri/`.
- Desktop runtime: `src-tauri/` (Tauri v2 Rust backend, code runner, updater, tray); the renderer is React/Vite in `src/renderer/`.
- Development and builds: `npm run dev`, `npm run build`, `npm run tauri:dev`, and `npm run tauri:build`.
- CI & Release: `.github/workflows/build.yml`, `npm run release:check`, and `npm run smoke:tauri`.
- Release gate: changes to UI layout, `src-tauri/capabilities/`, or OS process/file commands must pass `npm run smoke:tauri` (real Tauri window close, source-mode scroll, zero console errors) and `npm run release:check` before tagging.
