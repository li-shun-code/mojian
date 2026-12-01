## Agent skills

### Issue tracker

Issues and specs for this repo live in GitHub Issues. Use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the default labels `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, and `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Use the single-context layout: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

### Architecture

- Bridge contract: `src/shared/types.ts` (`DesktopBridge` / `window.api`).
- Release desktop runtime: `src-tauri/` (Tauri v2 Rust backend, code runner, updater, tray).
- Legacy/test desktop runtime: `src/main/` & `src/preload/` (Electron, still referenced by `npm run build`).
- CI & Release: `.github/workflows/build.yml`, `npm run release:check`, and `npm run smoke:tauri`.
- Release gate: changes to UI layout, `src-tauri/capabilities/`, or OS process/file commands must pass `npm run smoke:tauri` (real Tauri window close, source-mode scroll, zero console errors) and `npm run release:check` before tagging.
