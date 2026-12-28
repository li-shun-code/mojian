import type { TextSearchOptions } from './text-search'

export type MarkdownMode = 'wysiwyg' | 'source'

export type FileNode = {
  name: string
  path: string
  kind: 'file' | 'directory'
  children?: FileNode[]
}

export type WorkspaceImageAsset = {
  name: string
  path: string
  relativePath: string
}

export type WorkspaceMarkdownContent = {
  path: string
  content: string
}

export type WorkspaceImageReference = {
  path: string
  relativePath: string
}

export type WorkspaceImageAssetUsage = WorkspaceImageAsset & {
  referencedBy: WorkspaceImageReference[]
}

export type DocumentState = {
  path: string
  markdown: string
  mode: MarkdownMode
  dirty: boolean
  cursor: { line: number; column: number }
}

export type RecoverySnapshot = {
  path: string
  markdown: string
  createdAt: number
}

export type DocumentSaveReason = 'manual' | 'auto' | 'restore'

export type DocumentVersionSummary = {
  id: string
  createdAt: number
  reason: DocumentSaveReason
  preview: string
}

export type DocumentVersion = DocumentVersionSummary & {
  markdown: string
}

export type WorkspaceSelection = {
  root: string
  tree: FileNode[]
}

export type WorkspaceFileEntry = {
  name: string
  path: string
  relativePath: string
}

export type WorkspaceSearchResult = {
  path: string
  relativePath: string
  line: number
  column: number
  excerpt: string
  matchStart: number
  matchText: string
}

export type WorkspaceSearchResponse = {
  results: WorkspaceSearchResult[]
  total: number
  truncated: boolean
}

export type OpenedDocument = {
  path: string
  content: string
}

export type AiOperation =
  | 'qa'
  | 'rewrite'
  | 'polish'
  | 'expand'
  | 'shorten'
  | 'translate'
  | 'proofread'
  | 'continue'
  | 'summarize'

export type AiMessage = {
  role: 'user' | 'assistant'
  content: string
}

export type AiContextChunk = {
  id: string
  text: string
  heading: string
  startLine: number
  endLine: number
}

export type AiSelection = {
  text: string
  startLine: number
  endLine: number
}

export type AiCitation = {
  id: string
  heading: string
  startLine: number
  endLine: number
  snippet: string
}

export type AiSettings = {
  baseUrl: string
  model: string
  apiKeyConfigured: boolean
}

export type AiSettingsInput = {
  baseUrl: string
  model: string
  apiKey?: string
}

export type RunnerDefinition = {
  id: string
  name: string
  language: string
  extension: string
  commandTemplate: string
  enabled: boolean
  detectedPath?: string
  detectedVersion?: string
}

export type ExecutionRequest = {
  executionId: string
  language: string
  code: string
  documentPath?: string
  workingDirectory?: string
}

export type ExecutionResult = {
  executionId: string
  stdout: string
  stderr: string
  exitCode: number | null
  durationMs: number
  timedOut: boolean
  error?: string
}

export type AppSettings = {
  runners: Record<string, RunnerDefinition>
  ai: AiSettings
}

export type DocumentThemeSummary = {
  id: string
  name: string
}

export type ImportedDocumentTheme = DocumentThemeSummary & {
  css: string
}

export type AiRequest = {
  requestId: string
  operation: AiOperation
  prompt: string
  documentTitle: string
  history: AiMessage[]
  documentSnapshot?: string
  selection?: AiSelection
}

export type AiDocumentEdit = {
  startLine: number
  endLine: number
  original: string
  replacement: string
}

export type AiStreamEvent =
  | { requestId: string; type: 'delta'; text: string }
  | { requestId: string; type: 'tool'; label: string }
  | { requestId: string; type: 'edit'; edits: AiDocumentEdit[] }
  | { requestId: string; type: 'done'; citations: AiCitation[] }
  | { requestId: string; type: 'error'; message: string }

export type MenuCommand =
  | 'file.new'
  | 'file.openFolder'
  | 'file.open'
  | 'file.quickOpen'
  | 'file.revealInFolder'
  | 'file.save'
  | 'file.saveAs'
  | 'file.exportHtml'
  | 'file.exportUnstyledHtml'
  | 'file.exportPdf'
  | 'file.exportDocx'
  | 'file.exportPng'
  | 'file.print'
  | 'edit.undo'
  | 'edit.redo'
  | 'edit.cut'
  | 'edit.copy'
  | 'edit.copyAsMarkdown'
  | 'edit.copyAsHtml'
  | 'edit.paste'
  | 'edit.pastePlainText'
  | 'edit.selectAll'
  | 'format.bold'
  | 'format.italic'
  | 'format.underline'
  | 'format.strike'
  | 'format.highlight'
  | 'format.superscript'
  | 'format.subscript'
  | 'format.inlineCode'
  | 'format.link'
  | 'format.image'
  | 'format.clearFormat'
  | 'paragraph.heading1'
  | 'paragraph.heading2'
  | 'paragraph.heading3'
  | 'paragraph.heading4'
  | 'paragraph.heading5'
  | 'paragraph.heading6'
  | 'paragraph.paragraph'
  | 'paragraph.increaseHeading'
  | 'paragraph.decreaseHeading'
  | 'paragraph.table'
  | 'paragraph.bulletList'
  | 'paragraph.orderedList'
  | 'paragraph.taskList'
  | 'paragraph.blockquote'
  | 'paragraph.codeBlock'
  | 'paragraph.mathBlock'
  | 'paragraph.toc'
  | 'paragraph.yamlFrontMatter'
  | 'paragraph.horizontalRule'
  | 'view.toggleSidebar'
  | 'view.toggleOutline'
  | 'view.toggleFiles'
  | 'view.toggleSearch'
  | 'view.toggleAssets'
  | 'view.toggleSource'
  | 'view.toggleFocus'
  | 'view.zoomIn'
  | 'view.zoomOut'
  | 'view.resetZoom'
  | 'view.toggleTypewriter'
  | 'edit.find'
  | 'edit.replace'
  | 'edit.searchWorkspace'
  | 'system.openDefaultApps'
  | { type: 'theme.select'; themeId: string }
  | { type: 'file.openRecent'; path: string }
  | 'help.shortcuts'
  | 'help.welcomeDocument'
  | 'settings.open'
  | 'settings.openTheme'

export type UpdateState = {
  status:
    | 'idle'
    | 'checking'
    | 'available'
    | 'not-available'
    | 'downloading'
    | 'downloaded'
    | 'error'
    | 'unsupported'
  /** 当前安装版本号 */
  currentVersion?: string
  /** 新版本号（available / not-available / downloading / downloaded 时存在） */
  version?: string
  /** 更新说明（GitHub Release Markdown 正文） */
  notes?: string
  /** 发布时间（ISO 字符串） */
  publishedAt?: string
  /** GitHub Release 页面 URL */
  releaseUrl?: string
  /** 下载进度百分比（downloading 时存在） */
  percent?: number
  /** 失败原因（error 时存在） */
  error?: string
}

export type DesktopBridge = {
  chooseWorkspace: () => Promise<string | null>
  openMarkdownDialog: () => Promise<void>
  openMarkdownPath: (path: string) => Promise<void>
  takeStartupDocument: () => Promise<OpenedDocument | null>
  listWorkspace: (root: string) => Promise<FileNode[]>
  listWorkspaceAssets: (root: string) => Promise<WorkspaceImageAsset[]>
  listWorkspaceFiles: (root: string) => Promise<WorkspaceFileEntry[]>
  searchWorkspace: (root: string, query: string, options: TextSearchOptions) => Promise<WorkspaceSearchResponse>
  openDefaultAppsSettings: () => Promise<boolean>
  readMarkdown: (path: string) => Promise<string>
  writeMarkdown: (path: string, content: string, reason?: DocumentSaveReason) => Promise<void>
  listDocumentVersions: (path: string) => Promise<DocumentVersionSummary[]>
  readDocumentVersion: (path: string, id: string) => Promise<DocumentVersion | null>
  saveMarkdownAs: (sourcePath: string, content: string) => Promise<OpenedDocument | null>
  copyAsset: (sourcePath: string, workspaceRoot: string) => Promise<string>
  exportHtml: (path: string, html: string) => Promise<boolean>
  exportPdf: (path: string, html: string) => Promise<boolean>
  exportDocx: (path: string, html: string) => Promise<boolean>
  exportPng: (path: string, dataUrl: string) => Promise<boolean>
  print: () => Promise<boolean>
  writeRecovery: (snapshot: RecoverySnapshot) => Promise<void>
  readRecovery: (path: string) => Promise<RecoverySnapshot | null>
  clearRecovery: (path: string) => Promise<void>
  getAiSettings: () => Promise<AiSettings>
  saveAiSettings: (settings: AiSettingsInput) => Promise<AiSettings>
  getWritingMemory: () => Promise<string>
  saveWritingMemory: (memory: string) => Promise<void>
  learnWritingMemory: (sample: string) => Promise<string>
  startAiRequest: (request: AiRequest) => Promise<string>
  cancelAiRequest: (requestId: string) => Promise<void>
  resolvePath: (baseDir: string, targetPath: string) => Promise<string | null>
  openExternal: (url: string) => Promise<boolean>
  showInFolder: (filePath: string) => Promise<void>
  renameFile: (oldPath: string, newName: string) => Promise<string>
  trashFile: (filePath: string) => Promise<boolean>
  createFile: (directoryPath: string, fileName: string) => Promise<string>
  createFolder: (directoryPath: string, folderName: string) => Promise<string>
  getSettings: () => Promise<AppSettings>
  updateSettings: (settings: Partial<AppSettings>) => Promise<AppSettings>
  setTheme: (theme: 'light' | 'dark') => Promise<void>
  setActiveDocumentTheme: (themeId: string) => Promise<void>
  importDocumentTheme: () => Promise<ImportedDocumentTheme | null>
  listDocumentThemes: () => Promise<DocumentThemeSummary[]>
  readDocumentTheme: (id: string) => Promise<string | null>
  detectEnvironments: (forceRefresh?: boolean) => Promise<Record<string, { available: boolean; path?: string; version?: string }>>
  executeCode: (request: ExecutionRequest) => Promise<ExecutionResult>
  cancelExecution: (executionId: string) => Promise<boolean>
  checkForUpdates: () => Promise<UpdateState>
  downloadUpdate: () => Promise<UpdateState>
  installUpdate: () => Promise<void>
  getUpdateState: () => Promise<UpdateState>
  onUpdateState: (callback: (state: UpdateState) => void) => () => void
  onAiStream: (callback: (event: AiStreamEvent) => void) => () => void
  onMenuCommand: (callback: (command: MenuCommand) => void) => () => void
  onWorkspaceSelected: (callback: (selection: WorkspaceSelection) => void) => () => void
  onDocumentOpened: (callback: (document: OpenedDocument) => void) => () => void
  onFileChanged: (callback: (path: string) => void) => () => void
  logToFile: (level: 'info' | 'warn' | 'error', message: string, meta?: unknown) => Promise<void>
}

export type DesktopApi = DesktopBridge

