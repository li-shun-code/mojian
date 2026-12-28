mod export;
mod menu;
mod runner;
mod storage;
mod types;
mod updater;
mod workspace;

use runner::RunnerCancelRegistry;
use updater::UpdaterState;
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde_json::Value;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
#[cfg(desktop)]
use tauri::Manager;
use tauri::{AppHandle, Emitter, State, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

#[derive(Default)]
struct FileWatcherInner {
    watcher: Option<RecommendedWatcher>,
    watched_file: Option<PathBuf>,
    suppress_until: HashMap<PathBuf, Instant>,
}

#[derive(Clone, Default)]
struct FileWatcherState {
    inner: Arc<Mutex<FileWatcherInner>>,
}

/// 启动参数里待打开的 Markdown 文件。
/// 不能靠固定延时 emit：渲染进程注册监听的时间不确定，事件可能在订阅前就丢失。
/// 改为暂存路径，由渲染端挂载完成后调用 take_startup_document 主动拉取。
#[derive(Clone, Default)]
struct StartupDocumentState {
    path: Arc<Mutex<Option<PathBuf>>>,
}

fn normalize_watch_key(path: &Path) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        PathBuf::from(path.to_string_lossy().to_lowercase())
    }
    #[cfg(not(target_os = "windows"))]
    {
        path.to_path_buf()
    }
}

impl FileWatcherState {
    fn suppress(&self, path: &Path) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.suppress_until.insert(
                normalize_watch_key(path),
                Instant::now() + Duration::from_millis(1500),
            );
        }
    }

    fn watch(&self, app: AppHandle, target: &Path) {
        let Some(parent) = target.parent() else {
            return;
        };
        let target_buf = target.to_path_buf();
        let target_key = normalize_watch_key(&target_buf);
        let state_ref = self.clone();

        let watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
            let Ok(event) = res else { return };
            if !matches!(event.kind, EventKind::Modify(_) | EventKind::Create(_)) {
                return;
            }
            if !event.paths.iter().any(|p| normalize_watch_key(p) == target_key) {
                return;
            }
            if let Ok(inner) = state_ref.inner.lock() {
                if let Some(until) = inner.suppress_until.get(&target_key) {
                    if Instant::now() < *until {
                        return;
                    }
                }
            }
            if let Ok(content) = fs::read_to_string(&target_buf) {
                let _ = app.emit(
                    "file-changed",
                    OpenedDocument {
                        path: target_buf.to_string_lossy().to_string(),
                        content,
                    },
                );
            }
        });

        if let Ok(mut w) = watcher {
            if w.watch(parent, RecursiveMode::NonRecursive).is_ok() {
                if let Ok(mut inner) = self.inner.lock() {
                    inner.watcher = Some(w);
                    inner.watched_file = Some(target.to_path_buf());
                }
            }
        }
    }
}
use types::{
    AppSettings, DocumentThemeSummary, DocumentVersion,
    DocumentVersionSummary, EnvStatus, ExecutionRequest, ExecutionResult, FileNode,
    ImportedDocumentTheme, OpenedDocument, RecoverySnapshot, TextSearchOptions, UpdateState,
    WorkspaceFileEntry, WorkspaceImageAsset, WorkspaceSearchResponse, WorkspaceSelection,
};

#[tauri::command]
async fn choose_workspace(app: AppHandle) -> Result<Option<String>, String> {
    let picked = app.dialog().file().blocking_pick_folder();
    let Some(folder) = picked else {
        return Ok(None);
    };
    let root = folder.into_path().map_err(|e| e.to_string())?;
    let root_str = root.to_string_lossy().to_string();
    let tree = workspace::list_workspace_tree(&root);
    let _ = app.emit(
        "workspace-selected",
        WorkspaceSelection {
            root: root_str.clone(),
            tree,
        },
    );
    Ok(Some(root_str))
}

fn is_binary_preview_extension(path: &Path) -> bool {
    matches!(
        path.extension()
            .and_then(|ext| ext.to_str())
            .map(|ext| ext.to_ascii_lowercase())
            .as_deref(),
        Some(
            "png"
                | "jpg"
                | "jpeg"
                | "gif"
                | "webp"
                | "bmp"
                | "ico"
                | "avif"
                | "pdf"
                | "zip"
                | "gz"
                | "tar"
                | "7z"
                | "rar"
                | "exe"
                | "dll"
                | "bin"
        )
    )
}

fn read_opened_document_content(path: &Path) -> Result<String, String> {
    if !path.is_file() {
        return Err(format!("文件不存在：{}", path.display()));
    }
    if is_binary_preview_extension(path) {
        return Ok(String::new());
    }
    match fs::read_to_string(path) {
        Ok(content) => Ok(content),
        Err(err) if err.kind() == std::io::ErrorKind::InvalidData => Ok(String::new()),
        Err(err) => Err(err.to_string()),
    }
}

#[tauri::command]
async fn open_markdown_dialog(app: AppHandle) -> Result<(), String> {
    let picked = app
        .dialog()
        .file()
        .add_filter(
            "支持的文件",
            &[
                "md", "markdown", "mdown", "mkdn", "mkd", "html", "htm", "py", "ts", "tsx", "js",
                "jsx", "json", "yaml", "yml", "xml", "css", "scss", "sql", "rs", "go", "java",
                "txt", "log", "pdf", "png", "jpg", "jpeg", "webp", "svg",
            ],
        )
        .add_filter("Markdown", &["md", "markdown", "mdown", "mkdn", "mkd"])
        .add_filter("All Files", &["*"])
        .blocking_pick_file();
    if let Some(file) = picked {
        let path = file.into_path().map_err(|e| e.to_string())?;
        let content = read_opened_document_content(&path)?;
        let _ = app.emit(
            "document-opened",
            OpenedDocument {
                path: path.to_string_lossy().to_string(),
                content,
            },
        );
    }
    Ok(())
}

#[tauri::command]
fn open_markdown_path(
    app: AppHandle,
    watcher: State<'_, FileWatcherState>,
    path: String,
) -> Result<(), String> {
    let path_ref = Path::new(&path);
    let content = read_opened_document_content(path_ref)?;
    if !is_binary_preview_extension(path_ref) {
        watcher.watch(app.clone(), path_ref);
    }
    let _ = app.emit("document-opened", OpenedDocument { path, content });
    Ok(())
}

/// 渲染端就绪后取启动参数里的 Markdown 文件。
/// 不在此处清空：React 严格模式会重复挂载并触发两次，清空会导致第二次拿到空值；
/// 由渲染端用一次性守卫保证只打开一次。
#[tauri::command]
fn take_startup_document(
    app: AppHandle,
    watcher: State<'_, FileWatcherState>,
    state: State<'_, StartupDocumentState>,
) -> Result<Option<OpenedDocument>, String> {
    let path = match state.path.lock() {
        Ok(slot) => slot.clone(),
        Err(_) => None,
    };
    let Some(path) = path else {
        return Ok(None);
    };
    let content = read_opened_document_content(&path)?;
    if !is_binary_preview_extension(&path) {
        watcher.watch(app, &path);
    }
    Ok(Some(OpenedDocument {
        path: path.to_string_lossy().to_string(),
        content,
    }))
}

#[tauri::command]
fn watch_document_path(
    app: AppHandle,
    watcher: State<'_, FileWatcherState>,
    path: String,
) -> Result<(), String> {
    if !path.is_empty() {
        watcher.watch(app, Path::new(&path));
    }
    Ok(())
}

#[tauri::command]
async fn list_workspace(root: String) -> Vec<FileNode> {
    tauri::async_runtime::spawn_blocking(move || workspace::list_workspace_tree(Path::new(&root)))
        .await
        .unwrap_or_default()
}

#[tauri::command]
fn list_workspace_assets(root: String) -> Result<Vec<WorkspaceImageAsset>, String> {
    workspace::list_workspace_assets(Path::new(&root))
}

#[tauri::command]
async fn list_workspace_files(root: String) -> Result<Vec<WorkspaceFileEntry>, String> {
    tauri::async_runtime::spawn_blocking(move || workspace::list_workspace_all_files(Path::new(&root)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn search_workspace(
    root: String,
    query: String,
    options: TextSearchOptions,
) -> Result<WorkspaceSearchResponse, String> {
    workspace::search_workspace_files(Path::new(&root), &query, &options)
}

#[tauri::command]
fn open_default_apps_settings() -> bool {
    #[cfg(target_os = "windows")]
    {
        workspace::open_external_url("ms-settings:defaultapps")
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

#[tauri::command]
fn read_markdown(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_markdown(
    watcher: State<'_, FileWatcherState>,
    path: String,
    content: String,
    reason: Option<String>,
) -> Result<(), String> {
    if let Some(parent) = Path::new(&path).parent() {
        let _ = fs::create_dir_all(parent);
    }
    watcher.suppress(Path::new(&path));
    fs::write(&path, &content).map_err(|e| e.to_string())?;
    let reason_str = reason.unwrap_or_else(|| "manual".to_string());
    let _ = storage::save_document_version(&path, &content, &reason_str);
    Ok(())
}

#[tauri::command]
fn list_document_versions(path: String) -> Vec<DocumentVersionSummary> {
    storage::list_document_versions(&path)
}

#[tauri::command]
fn read_document_version(path: String, id: String) -> Option<DocumentVersion> {
    storage::read_document_version(&path, &id)
}

#[tauri::command]
async fn save_markdown_as(
    app: AppHandle,
    source_path: String,
    content: String,
) -> Result<Option<OpenedDocument>, String> {
    let mut dialog = app
        .dialog()
        .file()
        .add_filter("Markdown", &["md", "markdown"]);
    if !source_path.is_empty() {
        if let Some(name) = Path::new(&source_path).file_name().and_then(|n| n.to_str()) {
            dialog = dialog.set_file_name(name);
        }
    } else {
        dialog = dialog.set_file_name("untitled.md");
    }
    let Some(target) = dialog.blocking_save_file() else {
        return Ok(None);
    };
    let path = target.into_path().map_err(|e| e.to_string())?;
    fs::write(&path, &content).map_err(|e| e.to_string())?;
    let path_str = path.to_string_lossy().to_string();
    let _ = storage::save_document_version(&path_str, &content, "manual");
    Ok(Some(OpenedDocument {
        path: path_str,
        content,
    }))
}

#[tauri::command]
fn copy_asset(source_path: String, workspace_root: String) -> Result<String, String> {
    workspace::copy_asset_to_workspace(&source_path, &workspace_root)
}

#[tauri::command]
async fn export_html(app: AppHandle, source_path: String, html: String) -> Result<bool, String> {
    let default_name = Path::new(&source_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| format!("{s}.html"))
        .unwrap_or_else(|| "document.html".to_string());
    let Some(target) = app
        .dialog()
        .file()
        .add_filter("HTML", &["html", "htm"])
        .set_file_name(&default_name)
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = target.into_path().map_err(|e| e.to_string())?;
    fs::write(path, html).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
async fn export_pdf(window: WebviewWindow) -> Result<bool, String> {
    window.print().map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
async fn export_docx(app: AppHandle, source_path: String, html: String) -> Result<bool, String> {
    let default_name = Path::new(&source_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| format!("{s}.docx"))
        .unwrap_or_else(|| "document.docx".to_string());
    let Some(target) = app
        .dialog()
        .file()
        .add_filter("Word Document", &["docx"])
        .set_file_name(&default_name)
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = target.into_path().map_err(|e| e.to_string())?;
    export::write_minimal_docx(&path, &html)?;
    Ok(true)
}

#[tauri::command]
async fn export_png(app: AppHandle, source_path: String, data_url: String) -> Result<bool, String> {
    let source = Path::new(&source_path);
    let default_name = Path::new(&source_path)
        .file_stem()
        .and_then(|s| s.to_str())
        .map(|s| format!("{s}.png"))
        .unwrap_or_else(|| "document.png".to_string());
    let default_directory = source
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let Some(target) = app
        .dialog()
        .file()
        .add_filter("PNG Image", &["png"])
        .set_directory(default_directory)
        .set_file_name(&default_name)
        .blocking_save_file()
    else {
        return Ok(false);
    };
    let path = target.into_path().map_err(|e| e.to_string())?;
    let encoded = data_url
        .split_once(',')
        .map(|(_, payload)| payload)
        .unwrap_or(data_url.as_str());
    let bytes = export::decode_base64_bytes(encoded)?;
    fs::write(path, bytes).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn print_document(window: WebviewWindow) -> Result<bool, String> {
    window.print().map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn write_recovery(snapshot: RecoverySnapshot) -> Result<(), String> {
    storage::write_recovery(&snapshot)
}

#[tauri::command]
fn read_recovery(path: String) -> Option<RecoverySnapshot> {
    storage::read_recovery(&path)
}

#[tauri::command]
fn clear_recovery(path: String) -> Result<(), String> {
    storage::clear_recovery(&path)
}

#[tauri::command]
fn resolve_path(base_dir: String, target_path: String) -> Option<String> {
    workspace::resolve_relative_path(&base_dir, &target_path)
}

#[tauri::command]
fn open_external(url: String) -> bool {
    workspace::open_external_url(&url)
}

#[tauri::command]
fn show_in_folder(file_path: String) {
    workspace::show_path_in_folder(&file_path);
}

#[tauri::command]
fn rename_file(old_path: String, new_name: String) -> Result<String, String> {
    let old = Path::new(&old_path);
    let parent = old.parent().ok_or("无效路径")?;
    let new_path = parent.join(&new_name);
    let same_case_insensitive = old
        .to_string_lossy()
        .eq_ignore_ascii_case(&new_path.to_string_lossy());
    if new_path.exists() && !same_case_insensitive {
        return Err("目标名称已存在".to_string());
    }
    fs::rename(old, &new_path).map_err(|e| e.to_string())?;
    let new_str = new_path.to_string_lossy().to_string();
    storage::migrate_document_metadata(&old_path, &new_str);
    Ok(new_str)
}

#[tauri::command]
fn trash_file(file_path: String) -> Result<bool, String> {
    trash::delete(file_path).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
fn create_file(directory_path: String, file_name: String) -> Result<String, String> {
    let target = Path::new(&directory_path).join(file_name);
    if target.exists() {
        return Err("文件已存在".to_string());
    }
    fs::write(&target, "").map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn create_folder(directory_path: String, folder_name: String) -> Result<String, String> {
    let target = Path::new(&directory_path).join(folder_name);
    if target.exists() {
        return Err("文件夹已存在".to_string());
    }
    fs::create_dir_all(&target).map_err(|e| e.to_string())?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn get_settings() -> AppSettings {
    storage::to_public_settings(&storage::load_stored_settings())
}

#[tauri::command]
fn update_settings(settings: Value) -> Result<AppSettings, String> {
    let mut stored = storage::load_stored_settings();
    if let Some(runners_val) = settings.get("runners") {
        if let Ok(runners) = serde_json::from_value(runners_val.clone()) {
            stored.runners = runners;
        }
    }
    storage::save_stored_settings(&stored)?;
    Ok(storage::to_public_settings(&stored))
}

#[tauri::command]
fn set_theme(window: WebviewWindow, theme: String) -> Result<(), String> {
    let t = if theme == "dark" {
        Some(tauri::Theme::Dark)
    } else {
        Some(tauri::Theme::Light)
    };
    window.set_theme(t).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_active_document_theme(_theme_id: String) -> Result<(), String> {
    Ok(())
}

#[tauri::command]
async fn import_document_theme(app: AppHandle) -> Result<Option<ImportedDocumentTheme>, String> {
    let Some(picked) = app
        .dialog()
        .file()
        .add_filter("CSS 主题", &["css"])
        .blocking_pick_file()
    else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|e| e.to_string())?;
    let imported = storage::import_theme_from_file(&path)?;
    Ok(Some(imported))
}

#[tauri::command]
fn list_document_themes() -> Vec<DocumentThemeSummary> {
    storage::list_imported_themes()
}

#[tauri::command]
fn read_document_theme(id: String) -> Option<String> {
    storage::read_imported_theme(&id)
}

#[tauri::command]
fn detect_environments(_force_refresh: Option<bool>) -> HashMap<String, EnvStatus> {
    runner::detect_all_environments()
}

#[tauri::command]
async fn execute_code(
    registry: State<'_, RunnerCancelRegistry>,
    request: ExecutionRequest,
) -> Result<ExecutionResult, String> {
    Ok(runner::execute_code_snippet(registry.inner().clone(), request).await)
}

#[tauri::command]
async fn cancel_execution(
    registry: State<'_, RunnerCancelRegistry>,
    execution_id: String,
) -> Result<bool, String> {
    Ok(registry.cancel(&execution_id).await)
}

#[tauri::command]
async fn check_for_updates(app: AppHandle, updater: State<'_, UpdaterState>) -> Result<UpdateState, String> {
    Ok(updater.inner().clone().check_only(app).await)
}

#[tauri::command]
async fn download_update(app: AppHandle, updater: State<'_, UpdaterState>) -> Result<UpdateState, String> {
    Ok(updater.inner().clone().start_download(app).await)
}

#[tauri::command]
async fn install_update(app: AppHandle, updater: State<'_, UpdaterState>) -> Result<(), String> {
    updater.inner().install(&app).await
}

#[tauri::command]
async fn get_update_state(updater: State<'_, UpdaterState>) -> Result<UpdateState, String> {
    Ok(updater.inner().get_state().await)
}

#[tauri::command]
fn log_to_file(level: String, message: String, meta: Option<Value>) {
    storage::append_log(&level, &message, meta);
}

#[cfg(desktop)]
fn open_document_from_launch(app: &AppHandle, path: PathBuf) {
    if let Some(startup_state) = app.try_state::<StartupDocumentState>() {
        if let Ok(mut slot) = startup_state.path.lock() {
            *slot = Some(path.clone());
        }
    }
    let Ok(content) = fs::read_to_string(&path) else {
        return;
    };
    if let Some(watcher) = app.try_state::<FileWatcherState>() {
        watcher.watch(app.clone(), &path);
    }
    let _ = app.emit(
        "document-opened",
        OpenedDocument {
            path: path.to_string_lossy().to_string(),
            content,
        },
    );
}

#[cfg(desktop)]
fn handle_second_instance(app: &AppHandle, args: Vec<String>, cwd: String) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
    let cwd_opt = (!cwd.is_empty()).then_some(cwd.as_str());
    if let Some(path) = workspace::find_markdown_arg(&args, cwd_opt) {
        open_document_from_launch(app, path);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let updater_state = UpdaterState::default();
    let startup_document = StartupDocumentState::default();
    let startup_document_for_setup = startup_document.clone();
    let mut builder = tauri::Builder::default();
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(handle_second_instance));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(FileWatcherState::default())
        .manage(RunnerCancelRegistry::default())
        .manage(updater_state.clone())
        .manage(startup_document)
        .setup(move |app| {
            let startup_document = startup_document_for_setup.clone();
            let menu = menu::build_app_menu(app.handle())?;
            app.set_menu(menu)?;
            app.on_menu_event(|app_handle, event| {
                menu::handle_menu_event(app_handle, event.id().as_ref());
            });

            // Silent update check 4s after startup
            let startup_app = app.handle().clone();
            let startup_updater = updater_state.clone();
            tauri::async_runtime::spawn(async move {
                tokio::time::sleep(std::time::Duration::from_secs(4)).await;
                let _ = startup_updater.check_only(startup_app).await;
            });

            // 记录启动参数里的 Markdown 文件，等渲染端就绪后主动取走
            let args: Vec<String> = std::env::args().collect();
            let cwd = std::env::current_dir()
                .ok()
                .map(|dir| dir.to_string_lossy().into_owned());
            if let Some(path) = workspace::find_markdown_arg(&args, cwd.as_deref()) {
                if let Ok(mut slot) = startup_document.path.lock() {
                    *slot = Some(path);
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            choose_workspace,
            open_markdown_dialog,
            open_markdown_path,
            take_startup_document,
            watch_document_path,
            list_workspace,
            list_workspace_assets,
            list_workspace_files,
            search_workspace,
            open_default_apps_settings,
            read_markdown,
            write_markdown,
            list_document_versions,
            read_document_version,
            save_markdown_as,
            copy_asset,
            export_html,
            export_pdf,
            export_docx,
            export_png,
            print_document,
            write_recovery,
            read_recovery,
            clear_recovery,
            resolve_path,
            open_external,
            show_in_folder,
            rename_file,
            trash_file,
            create_file,
            create_folder,
            get_settings,
            update_settings,
            set_theme,
            set_active_document_theme,
            import_document_theme,
            list_document_themes,
            read_document_theme,
            detect_environments,
            execute_code,
            cancel_execution,
            check_for_updates,
            download_update,
            install_update,
            get_update_state,
            log_to_file,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
