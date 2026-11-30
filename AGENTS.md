## Agent skills

### Issue tracker

Issues and specs for this repo live in GitHub Issues. Use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

Use the single-context layout: root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.

### Architecture

- Bridge contract: `src/shared/types.ts` (`DesktopBridge` / `window.api`).
- Release desktop runtime: `src-tauri/` (Tauri v2 Rust backend, code runner, updater, tray).
- Legacy/test desktop runtime: `src/main/` & `src/preload/` (Electron, still referenced by `npm run build`).
- CI & Release: `.github/workflows/build.yml` and `npm run release:check`.
