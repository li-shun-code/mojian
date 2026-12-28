import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import type {
  AiStreamEvent,
  DesktopBridge,
  MenuCommand,
  OpenedDocument,
  UpdateState,
  WorkspaceSelection,
  WorkspaceImageAsset,
} from '@shared/types'

function subscribe<T>(eventName: string, callback: (value: T) => void): () => void {
  let unlisten: (() => void) | null = null
  let disposed = false
  void listen<T>(eventName, (event) => {
    if (!disposed) callback(event.payload)
  }).then((fn) => {
    if (disposed) fn()
    else unlisten = fn
  })
  return () => {
    disposed = true
    unlisten?.()
  }
}

export function installTauriDesktopBridge(): void {
  if (typeof window === 'undefined') return
  if (window.desktop) return
  if (!('__TAURI_INTERNALS__' in window)) return

  const bridge: DesktopBridge = {
    chooseWorkspace: () => invoke('choose_workspace'),
    openMarkdownDialog: () => invoke('open_markdown_dialog'),
    openMarkdownPath: (path) => invoke('open_markdown_path', { path }),
    takeStartupDocument: () => invoke('take_startup_document'),
    listWorkspace: (root) => invoke('list_workspace', { root }),
    listWorkspaceAssets: (root) => invoke<WorkspaceImageAsset[]>('list_workspace_assets', { root }),
    listWorkspaceFiles: (root) => invoke('list_workspace_files', { root }),
    searchWorkspace: (root, query, options) => invoke('search_workspace', { root, query, options }),
    openDefaultAppsSettings: () => invoke('open_default_apps_settings'),
    readMarkdown: (path) => invoke('read_markdown', { path }),
    writeMarkdown: (path, content, reason) => invoke('write_markdown', { path, content, reason }),
    listDocumentVersions: (path) => invoke('list_document_versions', { path }),
    readDocumentVersion: (path, id) => invoke('read_document_version', { path, id }),
    saveMarkdownAs: (sourcePath, content) => invoke('save_markdown_as', { sourcePath, content }),
    copyAsset: (sourcePath, workspaceRoot) => invoke('copy_asset', { sourcePath, workspaceRoot }),
    exportHtml: (sourcePath, html) => invoke('export_html', { sourcePath, html }),
    exportPdf: () => invoke('export_pdf'),
    exportDocx: (sourcePath, html) => invoke('export_docx', { sourcePath, html }),
    exportPng: (sourcePath, dataUrl) => invoke('export_png', { sourcePath, dataUrl }),
    print: () => invoke('print_document'),
    writeRecovery: (snapshot) => invoke('write_recovery', { snapshot }),
    readRecovery: (path) => invoke('read_recovery', { path }),
    clearRecovery: (path) => invoke('clear_recovery', { path }),
    getAiSettings: () => invoke('get_ai_settings'),
    saveAiSettings: (settings) => invoke('save_ai_settings', { settings }),
    getWritingMemory: () => invoke('get_writing_memory'),
    saveWritingMemory: (memory) => invoke('save_writing_memory', { memory }),
    learnWritingMemory: (sample) => invoke('learn_writing_memory', { sample }),
    startAiRequest: (request) => invoke('start_ai_request', { request }),
    cancelAiRequest: (requestId) => invoke('cancel_ai_request', { requestId }),
    resolvePath: (baseDir, targetPath) => invoke('resolve_path', { baseDir, targetPath }),
    openExternal: (url) => invoke('open_external', { url }),
    showInFolder: (filePath) => invoke('show_in_folder', { filePath }),
    renameFile: (oldPath, newName) => invoke('rename_file', { oldPath, newName }),
    trashFile: (filePath) => invoke('trash_file', { filePath }),
    createFile: (directoryPath, fileName) => invoke('create_file', { directoryPath, fileName }),
    createFolder: (directoryPath, folderName) => invoke('create_folder', { directoryPath, folderName }),
    getSettings: () => invoke('get_settings'),
    updateSettings: (settings) => invoke('update_settings', { settings }),
    setTheme: (theme) => invoke('set_theme', { theme }),
    setActiveDocumentTheme: (themeId) => invoke('set_active_document_theme', { themeId }),
    importDocumentTheme: () => invoke('import_document_theme'),
    listDocumentThemes: () => invoke('list_document_themes'),
    readDocumentTheme: (id) => invoke('read_document_theme', { id }),
    detectEnvironments: (forceRefresh) => invoke('detect_environments', { forceRefresh }),
    executeCode: (request) => invoke('execute_code', { request }),
    cancelExecution: (executionId) => invoke('cancel_execution', { executionId }),
    checkForUpdates: () => invoke('check_for_updates'),
    downloadUpdate: () => invoke('download_update'),
    installUpdate: () => invoke('install_update'),
    getUpdateState: () => invoke('get_update_state'),
    onUpdateState: (callback) => subscribe<UpdateState>('update-state', callback),
    onAiStream: (callback) => subscribe<AiStreamEvent>('ai-stream', callback),
    onMenuCommand: (callback) => subscribe<MenuCommand>('menu-command', callback),
    onWorkspaceSelected: (callback) => subscribe<WorkspaceSelection>('workspace-selected', callback),
    onDocumentOpened: (callback) => subscribe<OpenedDocument>('document-opened', callback),
    onFileChanged: (callback) => subscribe<string>('file-changed', callback),
    logToFile: (level, message, meta) => invoke('log_to_file', { level, message, meta }),
  }

  window.desktop = bridge
}
