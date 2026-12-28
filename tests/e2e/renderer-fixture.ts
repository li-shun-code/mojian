import { expect, test as base, type Page } from '@playwright/test'
import type { DesktopBridge, OpenedDocument, WorkspaceFileEntry, WorkspaceImageAssetUsage, FileNode, MenuCommand, UpdateState } from '../../src/shared/types'

type RendererOptions = {
  startupDocument?: OpenedDocument | null
  lastFile?: string
  documents?: Record<string, string>
}

type CapturedExport = { path: string; content: string }

type RendererTestApi = {
  emitDocumentOpened: (document: OpenedDocument) => void
  emitMenuCommand: (command: MenuCommand) => void
  seedDocument: (path: string, content: string) => void
  setWorkspace: (root: string, tree: FileNode[], assets?: WorkspaceImageAssetUsage[]) => void
  setExportPath: (path: string) => void
  setUpdateState: (state: UpdateState) => void
  getUpdateActionCounts: () => { downloadUpdateCalls: number; installUpdateCalls: number }
  setNextHtmlKind: (kind: 'html' | 'unstyledHtml') => void
  getExport: (kind: 'html' | 'unstyledHtml' | 'pdf' | 'docx' | 'png') => CapturedExport | null
  getStartupReadCount: () => number
}

declare global {
  interface Window {
    desktop: DesktopBridge
    __mojianTest: RendererTestApi
  }
}

function installRendererBridge(options: RendererOptions): void {
  type EventName = 'documentOpened' | 'menuCommand' | 'workspaceSelected' | 'fileChanged' | 'updateState' | 'aiStream'
  const listeners: Record<EventName, Array<(value: unknown) => void>> = {
    documentOpened: [],
    menuCommand: [],
    workspaceSelected: [],
    fileChanged: [],
    updateState: [],
    aiStream: [],
  }
  const files: Record<string, string> = { ...options.documents }
  const recovery = new Map<string, { path: string; markdown: string; createdAt: number }>()
  const exports: Record<string, CapturedExport | null> = {
    html: null,
    unstyledHtml: null,
    pdf: null,
    docx: null,
    png: null,
  }
  let exportPath = ''
  let nextHtmlKind: 'html' | 'unstyledHtml' = 'html'
  let startupReadCount = 0
  let workspaceRoot = ''
  let workspaceTree: FileNode[] = []
  let workspaceAssets: WorkspaceImageAssetUsage[] = []
  let updateState: import('../../src/shared/types').UpdateState = { status: 'idle', currentVersion: '0.12.7' }
  let downloadUpdateCalls = 0
  let installUpdateCalls = 0
  const settings = { runners: {}, ai: { baseUrl: '', model: '', apiKeyConfigured: false } }
  let activeDocumentTheme = 'github'

  if (options.lastFile) localStorage.setItem('markdown-desk-last-file', options.lastFile)

  const emit = (name: EventName, value: unknown) => {
    for (const listener of [...listeners[name]]) listener(value)
  }
  const subscribe = <T,>(name: EventName, callback: (value: T) => void) => {
    const listener = (value: unknown) => callback(value as T)
    listeners[name].push(listener)
    return () => {
      listeners[name] = listeners[name].filter((registered) => registered !== listener)
    }
  }

  const bridge: DesktopBridge = {
    chooseWorkspace: async () => workspaceRoot || null,
    openMarkdownDialog: async () => undefined,
    openMarkdownPath: async (path) => emit('documentOpened', { path, content: files[path] ?? '' }),
    takeStartupDocument: async () => {
      startupReadCount += 1
      return options.startupDocument ?? null
    },
    listWorkspace: async () => workspaceTree,
    listWorkspaceAssets: async () => workspaceAssets,
    listWorkspaceFiles: async (root) => {
      const normalizedRoot = root.replace(/\\/g, '/').replace(/\/+$/, '')
      const prefix = `${normalizedRoot}/`
      const seen = new Map<string, WorkspaceFileEntry>()
      const addPath = (filePath: string) => {
        const normalized = filePath.replace(/\\/g, '/')
        const rel = normalized.toLowerCase().startsWith(prefix.toLowerCase())
          ? normalized.slice(prefix.length)
          : (normalized.split('/').pop() ?? normalized)
        seen.set(normalized, {
          name: normalized.split('/').pop() ?? normalized,
          path: filePath,
          relativePath: rel,
        })
      }
      Object.keys(files).forEach(addPath)
      const walk = (nodes: FileNode[]) => {
        for (const node of nodes) {
          if (node.kind === 'file') addPath(node.path)
          if (node.children) walk(node.children)
        }
      }
      walk(workspaceTree)
      return Array.from(seen.values()).sort((a, b) => a.relativePath.localeCompare(b.relativePath))
    },
    searchWorkspace: async () => ({ results: [], total: 0, truncated: false }),
    openDefaultAppsSettings: async () => true,
    readMarkdown: async (path) => {
      if (!(path in files)) throw new Error(`Document not found: ${path}`)
      return files[path]
    },
    writeMarkdown: async (path, content) => { files[path] = content },
    listDocumentVersions: async () => [],
    readDocumentVersion: async () => null,
    saveMarkdownAs: async (sourcePath, content) => ({ path: exportPath || sourcePath, content }),
    copyAsset: async (sourcePath) => sourcePath,
    exportHtml: async (path, html) => {
      exports[nextHtmlKind] = { path: exportPath || path, content: html }
      nextHtmlKind = 'html'
      return true
    },
    exportPdf: async (path, html) => { exports.pdf = { path: exportPath || path, content: html }; return true },
    exportDocx: async (path, docx) => { exports.docx = { path: exportPath || path, content: docx }; return true },
    exportPng: async (path, dataUrl) => { exports.png = { path: exportPath || path, content: dataUrl }; return true },
    print: async () => true,
    writeRecovery: async (snapshot) => { recovery.set(snapshot.path, snapshot) },
    readRecovery: async (path) => recovery.get(path) ?? null,
    clearRecovery: async (path) => { recovery.delete(path) },
    getAiSettings: async () => settings.ai,
    saveAiSettings: async (input) => ({ baseUrl: input.baseUrl, model: input.model, apiKeyConfigured: Boolean(input.apiKey) }),
    getWritingMemory: async () => '',
    saveWritingMemory: async () => undefined,
    learnWritingMemory: async () => '',
    startAiRequest: async (request) => request.requestId,
    cancelAiRequest: async () => undefined,
    resolvePath: async (baseDir, targetPath) => {
      const normalizedTarget = targetPath.replace(/\\/g, '/')
      const raw = /^[a-z]:\//i.test(normalizedTarget) || normalizedTarget.startsWith('/')
        ? normalizedTarget
        : `${baseDir.replace(/\\/g, '/').replace(/\/+$/, '')}/${normalizedTarget}`
      const segments: string[] = []
      for (const part of raw.split('/')) {
        if (!part || part === '.') continue
        if (part === '..') {
          if (segments.length > 1 || (segments.length === 1 && !/^[a-z]:$/i.test(segments[0]))) {
            segments.pop()
          }
          continue
        }
        segments.push(part)
      }
      return raw.startsWith('/') ? `/${segments.join('/')}` : segments.join('/')
    },
    openExternal: async () => true,
    showInFolder: async () => undefined,
    renameFile: async (oldPath, newName) => oldPath.replace(/[^/\\]+$/, newName),
    trashFile: async () => true,
    createFile: async (directoryPath, fileName) => `${directoryPath}/${fileName}`,
    createFolder: async (directoryPath, folderName) => `${directoryPath}/${folderName}`,
    getSettings: async () => settings,
    updateSettings: async (next) => Object.assign(settings, next),
    setTheme: async () => undefined,
    setActiveDocumentTheme: async (themeId) => { activeDocumentTheme = themeId },
    importDocumentTheme: async () => null,
    listDocumentThemes: async () => [],
    readDocumentTheme: async () => activeDocumentTheme === 'github' ? '' : null,
    detectEnvironments: async () => ({}),
    executeCode: async (request) => ({
      executionId: request.executionId,
      stdout: request.code.includes('Hello from JavaScript runner')
        ? 'Hello from JavaScript runner\n'
        : request.code.includes('Hello from Python runner') ? 'Hello from Python runner\n' : '',
      stderr: '',
      exitCode: 0,
      durationMs: 1,
      timedOut: false,
    }),
    cancelExecution: async () => true,
    checkForUpdates: async () => updateState,
    downloadUpdate: async () => {
      downloadUpdateCalls += 1
      return updateState
    },
    installUpdate: async () => {
      installUpdateCalls += 1
    },
    getUpdateState: async () => updateState,
    onUpdateState: (callback) => subscribe('updateState', callback),
    onAiStream: (callback) => subscribe('aiStream', callback),
    onMenuCommand: (callback) => subscribe('menuCommand', callback),
    onWorkspaceSelected: (callback) => subscribe('workspaceSelected', callback),
    onDocumentOpened: (callback) => subscribe('documentOpened', callback),
    onFileChanged: (callback) => subscribe('fileChanged', callback),
    logToFile: async () => undefined,
  }

  window.desktop = bridge
  window.__mojianTest = {
    emitDocumentOpened: (document) => emit('documentOpened', document),
    emitMenuCommand: (command) => emit('menuCommand', command),
    seedDocument: (path, content) => { files[path] = content },
    setWorkspace: (root, tree, assets = []) => {
      workspaceRoot = root
      workspaceTree = tree
      workspaceAssets = assets
    },
    setExportPath: (path) => { exportPath = path },
    setUpdateState: (next) => {
      updateState = next
      emit('updateState', next)
    },
    getUpdateActionCounts: () => ({ downloadUpdateCalls, installUpdateCalls }),
    setNextHtmlKind: (kind) => { nextHtmlKind = kind },
    getExport: (kind) => exports[kind],
    getStartupReadCount: () => startupReadCount,
  }
}

export class RendererHarness {
  constructor(readonly page: Page) {}

  async open(options: RendererOptions = {}): Promise<void> {
    await this.page.addInitScript(installRendererBridge, options)
    await this.page.goto('/')
    await expect(this.page.locator('.app-shell')).toBeVisible()
  }

  async openDocument(document: OpenedDocument): Promise<void> {
    await this.page.evaluate((value) => window.__mojianTest.emitDocumentOpened(value), document)
  }

  async sendMenuCommand(command: MenuCommand): Promise<void> {
    await this.page.evaluate((value) => window.__mojianTest.emitMenuCommand(value), command)
  }

  async setExportPath(path: string): Promise<void> {
    await this.page.evaluate((value) => window.__mojianTest.setExportPath(value), path)
  }

  async setUpdateState(state: UpdateState): Promise<void> {
    await this.page.evaluate((value) => window.__mojianTest.setUpdateState(value), state)
  }

  async setNextHtmlKind(kind: 'html' | 'unstyledHtml'): Promise<void> {
    await this.page.evaluate((value) => window.__mojianTest.setNextHtmlKind(value), kind)
  }

  async seedDocument(path: string, content: string): Promise<void> {
    await this.page.evaluate((value) => window.__mojianTest.seedDocument(value.path, value.content), { path, content })
  }

  async setWorkspace(root: string, tree: FileNode[], assets: WorkspaceImageAssetUsage[] = []): Promise<void> {
    await this.page.evaluate((value) => window.__mojianTest.setWorkspace(value.root, value.tree, value.assets), { root, tree, assets })
  }

  async getExport(kind: 'html' | 'unstyledHtml' | 'pdf' | 'docx' | 'png'): Promise<CapturedExport | null> {
    return this.page.evaluate((value) => window.__mojianTest.getExport(value), kind)
  }

  async getStartupReadCount(): Promise<number> {
    return this.page.evaluate(() => window.__mojianTest.getStartupReadCount())
  }
}

export const test = base.extend<{ renderer: RendererHarness }>({
  renderer: async ({ page }, use) => {
    await use(new RendererHarness(page))
  },
})

export { expect }
