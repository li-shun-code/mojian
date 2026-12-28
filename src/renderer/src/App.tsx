import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent, type WheelEvent } from 'react'
import {
  AlertTriangle,
  AlignCenter,
  ArrowUpCircle,
  Camera,
  ChevronLeft,
  Code2,
  Columns2,
  FileCode2,
  FileText,
  Focus,
  FolderOpen,
  FolderTree,
  History,
  Image as ImageIcon,
  ListTree,
  PanelLeft,
  Search,
  Settings,
  X,
} from 'lucide-react'
import type { FileNode, MenuCommand, MarkdownMode, OpenedDocument, RecoverySnapshot, UpdateState, WorkspaceImageAsset, WorkspaceImageAssetUsage, WorkspaceMarkdownContent, WorkspaceSearchResponse, WorkspaceSelection } from '@shared/types'
import {
  classifyDocumentKind,
  formatLineRangeLabel,
  formatLineRangeTag,
  getFileName,
  getPreviewBadgeLabel,
  shouldReadTextContent,
  splitFileReferenceTarget,
  toRelativeReferencePath,
  type LineRange,
} from '@shared/document-kind'
import { FileTree } from '@renderer/components/FileTree'
import { WorkspaceAssets } from '@renderer/components/WorkspaceAssets'
import { IconButton } from '@renderer/components/IconButton'
import { MarkdownEditor, type EditorCommands, type EditorPreview } from '@renderer/components/MarkdownEditor'
import { getSearchPatternError, type TextSearchOptions } from '@shared/text-search'
import { Outline } from '@renderer/components/Outline'
import { SettingsModal, type SettingsTab } from './components/SettingsModal'
import { CodeRunnerDialog } from '@renderer/components/CodeRunnerDialog'
import { VersionHistoryModal } from '@renderer/components/VersionHistoryModal'
import { ContextMenu, type ContextMenuItem } from '@renderer/components/ContextMenu'
import { FilePreviewDrawer, type PreviewDrawerDocument } from '@renderer/components/FilePreviewDrawer'
import { CodeReferenceModal } from '@renderer/components/CodeReferenceModal'
import { UpdateModal } from '@renderer/components/UpdateModal'
import {
  buildExportHtml,
  buildUnstyledExportHtml,
  countDocument,
  extractOutline,
  getDocumentBaseDirectory,
  markdownFromEditor,
  toLocalAssetUrl,
} from '@renderer/utils/markdown'
import type { OutlineItem, OutlineMovePosition } from '@renderer/utils/markdown'
import { buildDocxBase64FromHtml } from '@renderer/utils/docx-export'
import { downloadDiagram, downloadImage, type ExportFormat } from '@renderer/utils/diagram-export'
import { DEFAULT_DOCUMENT_THEME_ID, getBuiltInDocumentTheme, scopeDocumentThemeCss } from '@renderer/utils/document-themes'
import { loadEditorPreferences, saveEditorPreferences, type EditorPreferences } from '@renderer/utils/editor-preferences'
import { normalizeDocumentThemeId } from '@shared/document-theme-options'
import { annotateWorkspaceImageAssets } from '@shared/markdown-image-references'
import { WELCOME_DOCUMENT_MARKDOWN } from '@renderer/utils/welcome-document'
import './styles.css'

type SidebarTab = 'files' | 'outline' | 'search' | 'assets'
type Theme = 'light' | 'dark'
type DocumentTab = {
  id: string
  path: string
  markdown: string
  savedMarkdown: string
  workspaceRoot: string
  mode: MarkdownMode
}
type TabContextMenu = { x: number; y: number; tabId: string }

function normalizeDocumentPath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

function collectWorkspaceMarkdownPaths(nodes: FileNode[]): string[] {
  return nodes.flatMap((node) => node.kind === 'directory'
    ? collectWorkspaceMarkdownPaths(node.children ?? [])
    : [node.path])
}

function workspaceDocumentPathKey(value: string, root: string): string {
  const normalized = value.replace(/\\/g, '/').replace(/\/+$/, '')
  return /^[a-z]:[\\/]/i.test(root) || root.includes('\\') ? normalized.toLowerCase() : normalized
}

const DEFAULT_SIDEBAR_WIDTH = 280
const MIN_SIDEBAR_WIDTH = 220
const MAX_SIDEBAR_WIDTH = 480

function readStoredPanelWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const raw = Number(localStorage.getItem(key))
    if (Number.isFinite(raw) && raw >= min && raw <= max) return Math.round(raw)
  } catch { /* ignore */ }
  return fallback
}

export function App() {
  const editorRef = useRef<EditorCommands>(null)
  const [initialTabId] = useState(() => crypto.randomUUID())
  const [documentTabs, setDocumentTabs] = useState<DocumentTab[]>(() => [{
    id: initialTabId,
    path: '',
    markdown: WELCOME_DOCUMENT_MARKDOWN,
    savedMarkdown: WELCOME_DOCUMENT_MARKDOWN,
    workspaceRoot: '',
    mode: 'wysiwyg',
  }])
  const documentTabsRef = useRef(documentTabs)
  documentTabsRef.current = documentTabs
  const [activeTabId, setActiveTabId] = useState(initialTabId)
  const [tabContextMenu, setTabContextMenu] = useState<TabContextMenu | null>(null)
  const documentWriteQueueRef = useRef<Promise<void>>(Promise.resolve())
  const openingDocumentsRef = useRef(new Map<string, Promise<void>>())
  const enqueueDocumentWrite = useCallback(<T,>(write: () => Promise<T>) => {
    const next = documentWriteQueueRef.current.then(write, write)
    documentWriteQueueRef.current = next.then(() => undefined, () => undefined)
    return next
  }, [])
  const [workspaceRoot, setWorkspaceRoot] = useState('')
  const [fileTree, setFileTree] = useState<FileNode[]>([])
  const [expandedPaths, setExpandedPaths] = useState<Set<string>>(new Set())
  const [activePath, setActivePath] = useState('')
  const [markdown, setMarkdown] = useState(WELCOME_DOCUMENT_MARKDOWN)
  const [savedMarkdown, setSavedMarkdown] = useState(WELCOME_DOCUMENT_MARKDOWN)
  const [mode, setMode] = useState<MarkdownMode>('wysiwyg')
  const [sidebarTab, setSidebarTab] = useState<SidebarTab>('outline')
  const [sidebarOpen, setSidebarOpen] = useState(() => localStorage.getItem('markdown-desk-sidebar') !== 'closed')
  const [sidebarWidth, setSidebarWidth] = useState(() => readStoredPanelWidth('markdown-desk-sidebar-width', DEFAULT_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH))
  const [resizingPanel, setResizingPanel] = useState<'sidebar' | null>(null)
  const [focusMode, setFocusMode] = useState(false)
  const [wideEditor, setWideEditor] = useState(() => localStorage.getItem('markdown-desk-wide-editor') === 'on')
  const [preferences, setPreferences] = useState<EditorPreferences>(() => loadEditorPreferences())
  const handlePreferencesChange = useCallback((next: EditorPreferences) => {
    setPreferences(next)
    saveEditorPreferences(next)
  }, [])
  const [recentFiles, setRecentFiles] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('markdown-desk-recent-files')
      const parsed = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 20) : []
    } catch {
      return []
    }
  })
  const [selectedText, setSelectedText] = useState('')
  const [quickOpenOpen, setQuickOpenOpen] = useState(false)
  const [quickOpenQuery, setQuickOpenQuery] = useState('')
  const [linkPromptOpen, setLinkPromptOpen] = useState(false)
  const [linkPromptUrl, setLinkPromptUrl] = useState('https://')
  const [imagePromptOpen, setImagePromptOpen] = useState(false)
  const [imagePromptUrl, setImagePromptUrl] = useState('')
  const [imagePromptAlt, setImagePromptAlt] = useState('')
  const [wordCountOpen, setWordCountOpen] = useState(false)
  const [typewriterMode, setTypewriterMode] = useState(() => localStorage.getItem('markdown-desk-typewriter') === 'on')
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('markdown-desk-theme') as Theme | null) ?? 'light')
  const [documentThemeId, setDocumentThemeId] = useState(() => normalizeDocumentThemeId(localStorage.getItem('markdown-desk-document-theme') ?? DEFAULT_DOCUMENT_THEME_ID))
  const [documentThemeCss, setDocumentThemeCss] = useState(() => {
    const savedThemeId = normalizeDocumentThemeId(localStorage.getItem('markdown-desk-document-theme') ?? DEFAULT_DOCUMENT_THEME_ID)
    return getBuiltInDocumentTheme(savedThemeId)?.css ?? getBuiltInDocumentTheme(DEFAULT_DOCUMENT_THEME_ID)?.css ?? ''
  })
  const [zoom, setZoom] = useState(1)
  const [cursor, setCursor] = useState({ line: 1, column: 1 })
  const [searchOpen, setSearchOpen] = useState(false)
  const [replaceOpen, setReplaceOpen] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [replacementQuery, setReplacementQuery] = useState('')
  const [searchOptions, setSearchOptions] = useState<TextSearchOptions>({ caseSensitive: false, wholeWord: false, useRegex: false })
  const [searchPosition, setSearchPosition] = useState<{ index: number; total: number } | null>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const workspaceSearchInputRef = useRef<HTMLInputElement>(null)
  const [workspaceSearchQuery, setWorkspaceSearchQuery] = useState('')
  const [workspaceSearchResponse, setWorkspaceSearchResponse] = useState<WorkspaceSearchResponse>({ results: [], total: 0, truncated: false })
  const [workspaceSearchLoading, setWorkspaceSearchLoading] = useState(false)
  const [workspaceSearchError, setWorkspaceSearchError] = useState('')
  const [workspaceAssets, setWorkspaceAssets] = useState<WorkspaceImageAsset[]>([])
  const [workspaceMarkdownContent, setWorkspaceMarkdownContent] = useState<WorkspaceMarkdownContent[]>([])
  const [workspaceAssetsLoading, setWorkspaceAssetsLoading] = useState(false)
  const [workspaceAssetsError, setWorkspaceAssetsError] = useState('')
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState<EditorPreview | null>(null)
  const [previewZoom, setPreviewZoom] = useState(1)
  const [previewDrawer, setPreviewDrawer] = useState<PreviewDrawerDocument | null>(null)
  const previewDrawerRequestIdRef = useRef(0)
  const [codeRefModalOpen, setCodeRefModalOpen] = useState(false)
  const [linkHoverPreview, setLinkHoverPreview] = useState<{
    path: string
    fileName: string
    badge: string
    lineRange: LineRange | null
    startNumber: number
    lines: string[]
    x: number
    y: number
  } | null>(null)
  const snippetCacheRef = useRef<Map<string, string[]>>(new Map())
  const hoverShowTimerRef = useRef<number | null>(null)
  const hoverHideTimerRef = useRef<number | null>(null)
  const hoverRequestIdRef = useRef(0)
  const [recoveryBanner, setRecoveryBanner] = useState<{ path: string; snapshot: RecoverySnapshot } | null>(null)
  const [externalChangeBanner, setExternalChangeBanner] = useState<{ path: string; newContent: string } | null>(null)
  const [autoSaveStatus, setAutoSaveStatus] = useState<'idle' | 'pending' | 'saving' | 'saved' | 'error'>('idle')
  const [versionHistoryOpen, setVersionHistoryOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('appearance')
  const [runnerDialog, setRunnerDialog] = useState<{ language: string; code: string; workingDirectory?: string } | null>(null)
  const [updateState, setUpdateState] = useState<UpdateState>({ status: 'idle' })
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false)
  const [updateModalOpen, setUpdateModalOpen] = useState(false)

  useEffect(() => {
    setSearchPosition(null)
  }, [activeTabId, markdown, searchOptions, searchQuery])

  const deferredMarkdown = useDeferredValue(markdown)
  const deferredSearchQuery = useDeferredValue(searchQuery)
  const deferredWorkspaceSearchQuery = useDeferredValue(workspaceSearchQuery)
  const outline = useMemo(() => extractOutline(deferredMarkdown), [deferredMarkdown])
  const stats = useMemo(() => countDocument(deferredMarkdown), [deferredMarkdown])
  const selectionStats = useMemo(() => (selectedText.trim() ? countDocument(selectedText) : null), [selectedText])
  const workspaceAssetInventory = useMemo<WorkspaceImageAssetUsage[]>(() => {
    if (!workspaceRoot || sidebarTab !== 'assets') return []

    const documentsByPath = new Map(workspaceMarkdownContent.map((document) => [workspaceDocumentPathKey(document.path, workspaceRoot), document]))
    const rootPrefix = `${workspaceDocumentPathKey(workspaceRoot, workspaceRoot)}/`
    for (const tab of documentTabs) {
      if (!tab.path || !workspaceDocumentPathKey(tab.path, workspaceRoot).startsWith(rootPrefix)) continue
      const content = tab.id === activeTabId
        ? mode === 'wysiwyg' ? markdown : markdownFromEditor(markdown, getDocumentBaseDirectory(tab.path, tab.workspaceRoot), tab.workspaceRoot)
        : tab.mode === 'wysiwyg' ? tab.markdown : markdownFromEditor(tab.markdown, getDocumentBaseDirectory(tab.path, tab.workspaceRoot), tab.workspaceRoot)
      documentsByPath.set(workspaceDocumentPathKey(tab.path, workspaceRoot), { path: tab.path, content })
    }

    if (activePath && workspaceDocumentPathKey(activePath, workspaceRoot).startsWith(rootPrefix)) {
      documentsByPath.set(workspaceDocumentPathKey(activePath, workspaceRoot), {
        path: activePath,
        content: mode === 'wysiwyg' ? markdown : markdownFromEditor(markdown, getDocumentBaseDirectory(activePath, workspaceRoot), workspaceRoot),
      })
    }

    return annotateWorkspaceImageAssets(workspaceAssets, [...documentsByPath.values()], workspaceRoot)
  }, [activePath, activeTabId, documentTabs, markdown, mode, sidebarTab, workspaceAssets, workspaceMarkdownContent, workspaceRoot])
  const searchMatchCount = searchOpen && deferredSearchQuery
    ? editorRef.current?.countSearchMatches(deferredSearchQuery, searchOptions) ?? 0
    : 0
  const searchPatternError = searchOpen && searchQuery ? editorRef.current?.getSearchPatternError(searchQuery, searchOptions) ?? null : null
  const dirty = markdown !== savedMarkdown
  const documentTitle = activePath ? activePath.split(/[\\/]/).pop() ?? '未命名文档' : '未命名文档'

  useEffect(() => {
    if (sidebarTab !== 'search') return
    const query = deferredWorkspaceSearchQuery.trim()
    if (!workspaceRoot || !query) {
      setWorkspaceSearchResponse({ results: [], total: 0, truncated: false })
      setWorkspaceSearchLoading(false)
      setWorkspaceSearchError('')
      return
    }

    const patternError = getSearchPatternError(query, searchOptions)
    if (patternError) {
      setWorkspaceSearchResponse({ results: [], total: 0, truncated: false })
      setWorkspaceSearchLoading(false)
      setWorkspaceSearchError(patternError)
      return
    }

    let cancelled = false
    setWorkspaceSearchLoading(true)
    setWorkspaceSearchError('')
    const timer = window.setTimeout(() => {
      window.desktop.searchWorkspace(workspaceRoot, query, searchOptions)
        .then((response) => { if (!cancelled) setWorkspaceSearchResponse(response) })
        .catch((error) => { if (!cancelled) setWorkspaceSearchError(error instanceof Error ? error.message : '工作区搜索失败') })
        .finally(() => { if (!cancelled) setWorkspaceSearchLoading(false) })
    }, 180)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [deferredWorkspaceSearchQuery, searchOptions, sidebarTab, workspaceRoot])

  useEffect(() => {
    if (sidebarTab !== 'assets' || !workspaceRoot) return

    let cancelled = false
    setWorkspaceAssetsLoading(true)
    setWorkspaceAssetsError('')
    setWorkspaceAssets([])
    setWorkspaceMarkdownContent([])

    const rootPath = workspaceDocumentPathKey(workspaceRoot, workspaceRoot)
    const markdownPaths = collectWorkspaceMarkdownPaths(fileTree)
      .filter((filePath) => workspaceDocumentPathKey(filePath, workspaceRoot).startsWith(`${rootPath}/`))

    void Promise.all([
      window.desktop.listWorkspaceAssets(workspaceRoot),
      Promise.all(markdownPaths.map(async (filePath) => {
        try {
          return { path: filePath, content: await window.desktop.readMarkdown(filePath) }
        } catch {
          return null
        }
      })),
    ]).then(([assets, documents]) => {
      if (cancelled) return
      setWorkspaceAssets(assets)
      setWorkspaceMarkdownContent(documents.filter((document): document is WorkspaceMarkdownContent => document !== null))
    }).catch((error: unknown) => {
      if (!cancelled) setWorkspaceAssetsError(error instanceof Error ? error.message : '工作区图片读取失败')
    }).finally(() => {
      if (!cancelled) setWorkspaceAssetsLoading(false)
    })

    return () => { cancelled = true }
  }, [fileTree, sidebarTab, workspaceRoot])

  const autoOpenedRef = useRef(false)
  const startupHandledRef = useRef(false)
  const startupDocumentPromiseRef = useRef<Promise<OpenedDocument | null> | null>(null)
  const startupRestoreTimerRef = useRef<number | null>(null)
  const activePathRef = useRef(activePath)
  activePathRef.current = activePath
  const markdownRef = useRef(markdown)
  markdownRef.current = markdown

  const rememberRecent = useCallback((filePath: string) => {
    try { localStorage.setItem('markdown-desk-last-file', filePath) } catch { /* ignore */ }
    setRecentFiles((prev) => {
      const norm = normalizeDocumentPath(filePath)
      const next = [filePath, ...prev.filter((item) => normalizeDocumentPath(item) !== norm)].slice(0, 20)
      try { localStorage.setItem('markdown-desk-recent-files', JSON.stringify(next)) } catch { /* ignore */ }
      return next
    })
  }, [])

  const showNotice = useCallback((message: string) => {
    setNotice(message)
    window.setTimeout(() => setNotice((current) => (current === message ? '' : current)), 2800)
  }, [])

  useEffect(() => {
    setDocumentTabs((current) => {
      const index = current.findIndex((tab) => tab.id === activeTabId)
      if (index < 0) return current
      const currentTab = current[index]
      if (
        currentTab.path === activePath &&
        currentTab.markdown === markdown &&
        currentTab.savedMarkdown === savedMarkdown &&
        currentTab.workspaceRoot === workspaceRoot &&
        currentTab.mode === mode
      ) return current
      const next = [...current]
      next[index] = { ...currentTab, path: activePath, markdown, savedMarkdown, workspaceRoot, mode }
      return next
    })
  }, [activePath, activeTabId, markdown, mode, savedMarkdown, workspaceRoot])

  const handleOpenSettings = useCallback((tab: SettingsTab = 'appearance') => {
    setSettingsTab(tab)
    setSettingsOpen(true)
  }, [])

  const handleCheckForUpdates = useCallback(async () => {
    const next = await window.desktop.checkForUpdates()
    setUpdateState(next)
  }, [])

  const handleDownloadUpdate = useCallback(async () => {
    const next = await window.desktop.downloadUpdate()
    setUpdateState(next)
  }, [])

  const handleInstallUpdate = useCallback(async () => {
    await window.desktop.installUpdate()
  }, [])

  const handleOpenUpdateModal = useCallback(() => {
    setUpdateModalOpen(true)
    if (
      updateState.status === 'idle' ||
      updateState.status === 'not-available' ||
      updateState.status === 'error'
    ) {
      void handleCheckForUpdates()
    }
  }, [handleCheckForUpdates, updateState.status])

  // 在线升级：订阅主进程状态；发现新版本时提示用户（用户确认后才下载/安装）
  useEffect(() => {
    void window.desktop.getUpdateState().then(setUpdateState).catch(() => undefined)
    return window.desktop.onUpdateState((state) => {
      setUpdateState(state)
      if (state.status === 'available' || state.status === 'downloaded') {
        setUpdateBannerDismissed(false)
      }
    })
  }, [])

  const toggleSidebar = useCallback(() => {
    setSidebarOpen((current) => !current)
  }, [])

  const handleRunCode = useCallback((lang: string, code: string, workingDirectory?: string) => {
    setRunnerDialog({ language: lang, code, workingDirectory })
  }, [])

  const insertLink = useCallback(() => {
    if (mode !== 'wysiwyg') return
    setLinkPromptUrl('https://')
    setLinkPromptOpen(true)
  }, [mode])

  const insertImagePrompt = useCallback(() => {
    if (mode !== 'wysiwyg') return
    setImagePromptUrl('')
    setImagePromptAlt('')
    setImagePromptOpen(true)
  }, [mode])

  const toggleWideEditor = useCallback(() => {
    setWideEditor((current) => {
      const next = !current
      try { localStorage.setItem('markdown-desk-wide-editor', next ? 'on' : 'off') } catch { /* ignore */ }
      return next
    })
  }, [])

  const [isPanning, setIsPanning] = useState(false)
  const [downloadMenuOpen, setDownloadMenuOpen] = useState(false)
  const previewStageRef = useRef<HTMLDivElement>(null)
  const panStartRef = useRef<{ x: number; y: number; scrollLeft: number; scrollTop: number } | null>(null)

  const handleOpenPreview = useCallback((nextPreview: EditorPreview) => {
    setDownloadMenuOpen(false)
    setPreviewZoom(1)
    setPreview(nextPreview)
  }, [])

  const changePreviewZoom = useCallback((delta: number) => {
    setPreviewZoom((current) => Math.round(Math.min(4, Math.max(0.3, current + delta)) * 100) / 100)
  }, [])

  const openSearch = useCallback((showReplace: boolean) => {
    setSearchOpen(true)
    setReplaceOpen(showReplace)
    setSearchPosition(null)
  }, [])

  const openWorkspaceSearch = useCallback(() => {
    setSidebarTab('search')
    setSidebarOpen(true)
    window.requestAnimationFrame(() => workspaceSearchInputRef.current?.focus())
  }, [])

  const handleFind = useCallback((backwards = false) => {
    if (!searchQuery) return
    setSearchPosition(editorRef.current?.findText(searchQuery, searchOptions, backwards) ?? null)
    window.requestAnimationFrame(() => searchInputRef.current?.focus())
  }, [searchOptions, searchQuery])

  const handleReplaceCurrent = useCallback(() => {
    if (!searchQuery) return
    const replaced = editorRef.current?.replaceCurrentSearchMatch(searchQuery, replacementQuery, searchOptions) ?? false
    if (!replaced) {
      showNotice(searchPatternError ? `查找表达式无效：${searchPatternError}` : '没有可替换的匹配项')
      return
    }
    setSearchPosition(null)
    window.requestAnimationFrame(() => {
      setSearchPosition(editorRef.current?.findText(searchQuery, searchOptions) ?? null)
      searchInputRef.current?.focus()
    })
  }, [replacementQuery, searchOptions, searchPatternError, searchQuery, showNotice])

  const handleReplaceAll = useCallback(() => {
    if (!searchQuery) return
    if (searchPatternError) {
      showNotice(`查找表达式无效：${searchPatternError}`)
      return
    }
    const replacedCount = editorRef.current?.replaceAllSearchMatches(searchQuery, replacementQuery, searchOptions) ?? 0
    setSearchPosition(null)
    searchInputRef.current?.focus()
    showNotice(replacedCount ? `已替换 ${replacedCount} 处` : '没有匹配项')
  }, [replacementQuery, searchOptions, searchPatternError, searchQuery, showNotice])

  const handleDownload = useCallback(async (format: ExportFormat) => {
    if (!preview) return
    try {
      setDownloadMenuOpen(false)
      if (preview.kind === 'svg') {
        await downloadDiagram(preview.markup, format, preview.title)
      } else {
        await downloadImage(preview.src, format === 'svg' ? 'png' : format, preview.alt)
      }
      showNotice(`已下载为 ${format.toUpperCase()} 格式`)
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '下载失败')
    }
  }, [preview, showNotice])

  const handleStageMouseDown = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const stage = previewStageRef.current
    if (!stage) return
    setIsPanning(true)
    panStartRef.current = {
      x: event.clientX,
      y: event.clientY,
      scrollLeft: stage.scrollLeft,
      scrollTop: stage.scrollTop,
    }
  }, [])

  const handleStageMouseMove = useCallback((event: React.MouseEvent<HTMLDivElement>) => {
    if (!panStartRef.current || !previewStageRef.current) return
    event.preventDefault()
    const deltaX = event.clientX - panStartRef.current.x
    const deltaY = event.clientY - panStartRef.current.y
    const stage = previewStageRef.current
    const targetLeft = panStartRef.current.scrollLeft - deltaX
    const targetTop = panStartRef.current.scrollTop - deltaY
    window.requestAnimationFrame(() => {
      if (stage) {
        stage.scrollLeft = targetLeft
        stage.scrollTop = targetTop
      }
    })
  }, [])

  const handleStageMouseUp = useCallback(() => {
    setIsPanning(false)
    panStartRef.current = null
  }, [])

  const zoomPreviewAtPoint = useCallback((event: WheelEvent<HTMLDivElement>) => {
    if (!event.ctrlKey && !event.metaKey) return
    event.preventDefault()
    const stage = event.currentTarget
    const rect = stage.getBoundingClientRect()
    const pointerX = event.clientX - rect.left
    const pointerY = event.clientY - rect.top
    setPreviewZoom((current) => {
      const next = Math.round(Math.min(4, Math.max(0.5, current + (event.deltaY < 0 ? 0.1 : -0.1))) * 100) / 100
      if (next === current) return current
      window.requestAnimationFrame(() => {
        const scale = next / current
        stage.scrollLeft = (stage.scrollLeft + pointerX) * scale - pointerX
        stage.scrollTop = (stage.scrollTop + pointerY) * scale - pointerY
      })
      return next
    })
  }, [])

  const refreshTree = useCallback(async (root: string) => {
    const nextTree = await window.desktop.listWorkspace(root)
    setFileTree(nextTree)
  }, [])

  const persistActiveTab = useCallback(async () => {
    if (!activePath || !dirty || externalChangeBanner) return
    const currentContent = mode === 'wysiwyg' ? markdown : markdownFromEditor(markdown, getDocumentBaseDirectory(activePath, workspaceRoot), workspaceRoot)
    await enqueueDocumentWrite(() => window.desktop.writeMarkdown(activePath, currentContent, 'auto'))
    setDocumentTabs((current) => current.map((tab) => tab.path === activePath
      ? { ...tab, markdown: currentContent, savedMarkdown: currentContent }
      : tab))
    if (activePathRef.current === activePath) {
      setSavedMarkdown(currentContent)
      setAutoSaveStatus('saved')
    }
    if (markdownRef.current === currentContent) await window.desktop.clearRecovery(activePath)
  }, [activePath, dirty, enqueueDocumentWrite, externalChangeBanner, markdown, mode, workspaceRoot])

  const activateDocumentTab = useCallback(async (tabId: string) => {
    const tab = documentTabs.find((item) => item.id === tabId)
    if (!tab || tabId === activeTabId) return
    try {
      await persistActiveTab()
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '自动保存失败')
    }
    setActiveTabId(tab.id)
    setActivePath(tab.path)
    setMarkdown(tab.markdown)
    setSavedMarkdown(tab.savedMarkdown)
    setWorkspaceRoot(tab.workspaceRoot)
    setMode(tab.mode)
    setAutoSaveStatus(tab.path ? (tab.markdown === tab.savedMarkdown ? 'saved' : 'pending') : 'idle')
    setRunnerDialog(null)
    setRecoveryBanner(null)
    setExternalChangeBanner(null)
    setCursor({ line: 1, column: 1 })
  }, [activeTabId, documentTabs, persistActiveTab, showNotice])

  const openPreviewDrawer = useCallback(async (
    filePath: string,
    lineRange: LineRange | null = null,
    contentOverride?: string,
  ) => {
    const kind = classifyDocumentKind(filePath)
    if (kind === 'markdown') return
    const requestId = ++previewDrawerRequestIdRef.current
    const needsText = shouldReadTextContent(kind, filePath)
    if (!needsText) {
      setPreviewDrawer({
        path: filePath,
        kind,
        content: '',
        loading: false,
        error: '',
        lineRange,
      })
      return
    }
    if (contentOverride !== undefined) {
      setPreviewDrawer({
        path: filePath,
        kind,
        content: contentOverride,
        loading: false,
        error: '',
        lineRange,
      })
      return
    }
    setPreviewDrawer({
      path: filePath,
      kind,
      content: '',
      loading: true,
      error: '',
      lineRange,
    })
    try {
      const content = await window.desktop.readMarkdown(filePath)
      if (previewDrawerRequestIdRef.current !== requestId) return
      snippetCacheRef.current.set(filePath, content.replace(/\r\n/g, '\n').split('\n'))
      setPreviewDrawer({
        path: filePath,
        kind,
        content,
        loading: false,
        error: '',
        lineRange,
      })
    } catch (error) {
      if (previewDrawerRequestIdRef.current !== requestId) return
      setPreviewDrawer({
        path: filePath,
        kind,
        content: '',
        loading: false,
        error: error instanceof Error ? error.message : '读取文件失败',
        lineRange,
      })
    }
  }, [])

  const openDocument = useCallback(async (filePath: string, contentOverride?: string) => {
    try {
      if (classifyDocumentKind(filePath) !== 'markdown') {
        await openPreviewDrawer(filePath, null, contentOverride)
        return
      }
      const resolvedPath = filePath
      const normalizedPath = normalizeDocumentPath(resolvedPath)
      const existingTab = documentTabsRef.current.find((tab) => tab.path && normalizeDocumentPath(tab.path) === normalizedPath)
      if (existingTab) {
        if (existingTab.id !== activeTabId) {
          await activateDocumentTab(existingTab.id)
        } else if (contentOverride !== undefined && existingTab.markdown === existingTab.savedMarkdown) {
          setMarkdown(contentOverride)
          setSavedMarkdown(contentOverride)
          setAutoSaveStatus('saved')
        } else if (contentOverride !== undefined && contentOverride !== existingTab.savedMarkdown) {
          setExternalChangeBanner({ path: resolvedPath, newContent: contentOverride })
        }
        return
      }

      const openingDocument = openingDocumentsRef.current.get(normalizedPath)
      if (openingDocument) {
        await openingDocument
        return
      }

      const openingTask = (async () => {
        await persistActiveTab()
        setRunnerDialog(null)
        void window.desktop.logToFile?.('info', '打开文档标签', { filePath: resolvedPath }).catch(() => undefined)
        const content = contentOverride ?? (await window.desktop.readMarkdown(resolvedPath))
        const snapshot = await window.desktop.readRecovery(resolvedPath)

        // 规范化比对，避免因纯空格或换行符格式化引发误恢复
        const normalizeText = (text: string) => text.replace(/\r\n/g, '\n').trim()
        if (snapshot && normalizeText(snapshot.markdown) !== normalizeText(content)) {
          setRecoveryBanner({ path: resolvedPath, snapshot })
        } else {
          setRecoveryBanner(null)
          if (snapshot) {
            void window.desktop.clearRecovery(resolvedPath)
          }
        }
        setExternalChangeBanner(null)

        const normalizedRoot = workspaceRoot ? workspaceRoot.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase() : ''
        const nextRoot = !workspaceRoot || !normalizedPath.startsWith(`${normalizedRoot}/`)
          ? resolvedPath.replace(/[\\/][^\\/]+$/, '')
          : workspaceRoot
        const nextTab: DocumentTab = {
          id: crypto.randomUUID(),
          path: resolvedPath,
          markdown: content,
          savedMarkdown: content,
          workspaceRoot: nextRoot,
          mode: 'wysiwyg',
        }
        const replaceWelcome = documentTabs.length === 1 &&
          !documentTabs[0].path &&
          documentTabs[0].markdown === WELCOME_DOCUMENT_MARKDOWN
        setDocumentTabs((current) => replaceWelcome ? [nextTab] : [...current, nextTab])
        setActiveTabId(nextTab.id)
        setActivePath(resolvedPath)
        setWorkspaceRoot(nextRoot)
        if (nextRoot !== workspaceRoot) void refreshTree(nextRoot)
        setMarkdown(content)
        setSavedMarkdown(content)
        setMode('wysiwyg')
        setCursor({ line: 1, column: 1 })
        setAutoSaveStatus('saved')
        rememberRecent(resolvedPath)
        void window.desktop.logToFile?.('info', '切换文档完成', {
          filePath: resolvedPath,
          contentChars: content.length,
        }).catch(() => undefined)
      })()
      openingDocumentsRef.current.set(normalizedPath, openingTask)
      try {
        await openingTask
      } finally {
        if (openingDocumentsRef.current.get(normalizedPath) === openingTask) {
          openingDocumentsRef.current.delete(normalizedPath)
        }
      }
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '打开文档失败')
      void window.desktop.logToFile?.('error', '切换文档失败', {
        filePath,
        message: error instanceof Error ? error.message : String(error),
      }).catch(() => undefined)
    }
  }, [activateDocumentTab, activeTabId, documentTabs, openPreviewDrawer, persistActiveTab, refreshTree, rememberRecent, showNotice, workspaceRoot])

  const handleApplyRecovery = useCallback(async () => {
    if (!recoveryBanner) return
    const restoredText = recoveryBanner.snapshot.markdown
    setMarkdown(restoredText)
    await window.desktop.clearRecovery(recoveryBanner.path)
    setRecoveryBanner(null)
    showNotice('已恢复未保存版本内容')
  }, [recoveryBanner, showNotice])

  const handleDiscardRecovery = useCallback(async () => {
    if (!recoveryBanner) return
    await window.desktop.clearRecovery(recoveryBanner.path)
    setRecoveryBanner(null)
    showNotice('已放弃未保存恢复内容')
  }, [recoveryBanner, showNotice])

  const handleAcceptExternal = useCallback(() => {
    if (!externalChangeBanner) return
    setMarkdown(externalChangeBanner.newContent)
    setSavedMarkdown(externalChangeBanner.newContent)
    setExternalChangeBanner(null)
    showNotice('已载入外部修改版本')
  }, [externalChangeBanner, showNotice])

  const handleKeepLocal = useCallback(() => {
    setExternalChangeBanner(null)
    showNotice('已保留当前编辑版本')
  }, [showNotice])

  useEffect(() => {
    // 启动参数里的文件优先于「上次打开的文件」。
    // 缓存同一个请求，并在打开前设置守卫，避免严格模式重复执行时并发打开两次。
    let cancelled = false
    const startupDocumentPromise = startupDocumentPromiseRef.current ??= window.desktop.takeStartupDocument().catch(() => null)

    void startupDocumentPromise.then(async (document) => {
      if (cancelled) return
      if (document && !startupHandledRef.current) {
        startupHandledRef.current = true
        autoOpenedRef.current = true
        await openDocument(document.path, document.content)
      }
      if (cancelled) return
      const timer = window.setTimeout(() => {
        if (autoOpenedRef.current || activePathRef.current) return
        autoOpenedRef.current = true
        const lastFile = localStorage.getItem('markdown-desk-last-file')
        if (lastFile) {
          window.desktop.readMarkdown(lastFile).then((content) => {
            if (!activePathRef.current) {
              void openDocument(lastFile, content)
            }
          }).catch(() => {
            try { localStorage.removeItem('markdown-desk-last-file') } catch { /* ignore */ }
          })
        }
      }, 80)
      startupRestoreTimerRef.current = timer
    })

    return () => {
      cancelled = true
      if (startupRestoreTimerRef.current !== null) window.clearTimeout(startupRestoreTimerRef.current)
    }
  }, [openDocument])

  const openWorkspace = useCallback(async () => {
    try {
      const root = await window.desktop.chooseWorkspace()
      if (!root) return
      setWorkspaceRoot(root)
      await refreshTree(root)
      showNotice(`已打开工作区：${root.split(/[\\/]/).pop() ?? root}`)
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '打开工作区失败')
    }
  }, [refreshTree, showNotice])

  const newDocument = useCallback(() => {
    void persistActiveTab().catch((error) => showNotice(error instanceof Error ? error.message : '自动保存失败'))
    const nextTab: DocumentTab = {
      id: crypto.randomUUID(),
      path: '',
      markdown: '',
      savedMarkdown: '',
      workspaceRoot,
      mode: 'wysiwyg',
    }
    setDocumentTabs((current) => [...current, nextTab])
    setActiveTabId(nextTab.id)
    setActivePath('')
    setMarkdown('')
    setSavedMarkdown('')
    setWorkspaceRoot(nextTab.workspaceRoot)
    setAutoSaveStatus('idle')
    setRecoveryBanner(null)
    setExternalChangeBanner(null)
    setRunnerDialog(null)
    setMode('wysiwyg')
    setCursor({ line: 1, column: 1 })
    window.setTimeout(() => editorRef.current?.focus(), 0)
  }, [persistActiveTab, showNotice, workspaceRoot])

  const closeDocumentTabs = useCallback(async (tabIds: string[]) => {
    const closingIds = new Set(tabIds)
    const closingTabs = documentTabs.filter((tab) => closingIds.has(tab.id))
    if (closingTabs.length === 0) return

    const tabContent = (tab: DocumentTab) => ({
      content: tab.id === activeTabId ? markdown : tab.markdown,
      savedContent: tab.id === activeTabId ? savedMarkdown : tab.savedMarkdown,
    })

    const unsavedUntitledCount = closingTabs.filter((tab) => {
      const { content, savedContent } = tabContent(tab)
      return !tab.path && content !== savedContent
    }).length
    if (unsavedUntitledCount > 0) {
      const confirmation = unsavedUntitledCount === 1
        ? '此未命名文档尚未保存，确定关闭并丢弃吗？'
        : `有 ${unsavedUntitledCount} 个未命名文档尚未保存，确定关闭并丢弃吗？`
      if (!window.confirm(confirmation)) return
    }

    try {
      for (const tab of closingTabs) {
        const { content, savedContent } = tabContent(tab)
        if (tab.path && content !== savedContent) {
          const normalized = tab.mode === 'wysiwyg' ? content : markdownFromEditor(content, getDocumentBaseDirectory(tab.path, tab.workspaceRoot), tab.workspaceRoot)
          await enqueueDocumentWrite(() => window.desktop.writeMarkdown(tab.path, normalized, 'auto'))
          await window.desktop.clearRecovery(tab.path)
          setDocumentTabs((current) => current.map((currentTab) => currentTab.id === tab.id
            ? { ...currentTab, markdown: normalized, savedMarkdown: normalized }
            : currentTab))
          if (tab.id === activeTabId) setSavedMarkdown(normalized)
        }
      }
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '自动保存失败，无法关闭标签')
      return
    }

    const activeIndex = documentTabs.findIndex((tab) => tab.id === activeTabId)
    const closesActiveTab = closingIds.has(activeTabId)
    let nextActiveTab: DocumentTab | null = null
    setDocumentTabs((current) => {
      const remaining = current.filter((tab) => !closingIds.has(tab.id))
      if (remaining.length === 0) {
        const fallback: DocumentTab = {
          id: crypto.randomUUID(),
          path: '',
          markdown: WELCOME_DOCUMENT_MARKDOWN,
          savedMarkdown: WELCOME_DOCUMENT_MARKDOWN,
          workspaceRoot: '',
          mode: 'wysiwyg',
        }
        nextActiveTab = fallback
        return [fallback]
      }
      if (closesActiveTab) {
        const nextIndex = Math.min(Math.max(activeIndex - 1, 0), remaining.length - 1)
        nextActiveTab = remaining[nextIndex]
      }
      return remaining
    })

    if (closesActiveTab && nextActiveTab) {
      const nextTab: DocumentTab = nextActiveTab
      setActiveTabId(nextTab.id)
      setActivePath(nextTab.path)
      setMarkdown(nextTab.markdown)
      setSavedMarkdown(nextTab.savedMarkdown)
      setWorkspaceRoot(nextTab.workspaceRoot)
      setMode(nextTab.mode)
      setAutoSaveStatus(nextTab.path ? (nextTab.markdown === nextTab.savedMarkdown ? 'saved' : 'pending') : 'idle')
      setRecoveryBanner(null)
      setExternalChangeBanner(null)
      setRunnerDialog(null)
      setCursor({ line: 1, column: 1 })
    }
  }, [activeTabId, documentTabs, enqueueDocumentWrite, markdown, savedMarkdown, showNotice])

  const closeDocumentTab = useCallback((tabId: string) => {
    void closeDocumentTabs([tabId])
  }, [closeDocumentTabs])

  const tabContextMenuItems = useMemo<ContextMenuItem[]>(() => {
    if (!tabContextMenu) return []
    const index = documentTabs.findIndex((tab) => tab.id === tabContextMenu.tabId)
    if (index < 0) return []
    return [
      {
        id: 'close-tabs-left',
        label: '关闭左侧标签',
        disabled: index === 0,
        onClick: () => void closeDocumentTabs(documentTabs.slice(0, index).map((tab) => tab.id)),
      },
      {
        id: 'close-tabs-right',
        label: '关闭右侧标签',
        disabled: index === documentTabs.length - 1,
        onClick: () => void closeDocumentTabs(documentTabs.slice(index + 1).map((tab) => tab.id)),
      },
      { type: 'separator' },
      { id: 'close-all-tabs', label: '关闭所有标签', onClick: () => void closeDocumentTabs(documentTabs.map((tab) => tab.id)) },
    ]
  }, [closeDocumentTabs, documentTabs, tabContextMenu])

  const saveDocument = useCallback(async () => {
    try {
      const content = mode === 'wysiwyg' ? markdown : markdownFromEditor(markdown, getDocumentBaseDirectory(activePath, workspaceRoot), workspaceRoot)
      if (!activePath) {
        const saved = await enqueueDocumentWrite(() => window.desktop.saveMarkdownAs('未命名.md', content))
        if (!saved) return
        const normalizedSaved = normalizeDocumentPath(saved.path)
        const normalizedRoot = workspaceRoot ? workspaceRoot.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase() : ''
        const insideWorkspace = Boolean(normalizedRoot && normalizedSaved.startsWith(`${normalizedRoot}/`))
        const nextRoot = insideWorkspace ? workspaceRoot : saved.path.replace(/[\\/][^\\/]+$/, '')

        setRecoveryBanner(null)
        setExternalChangeBanner(null)
        setActivePath(saved.path)
        setWorkspaceRoot(nextRoot)
        setMarkdown(saved.content)
        setSavedMarkdown(saved.content)
        setAutoSaveStatus('saved')
        setDocumentTabs((current) => current.filter((tab) => tab.id === activeTabId || !tab.path || normalizeDocumentPath(tab.path) !== normalizedSaved))
        await window.desktop.clearRecovery(saved.path)
        if (insideWorkspace && nextRoot) await refreshTree(nextRoot)
        showNotice('文档已保存')
        return
      }

      await enqueueDocumentWrite(() => window.desktop.writeMarkdown(activePath, content, 'manual'))
      setRecoveryBanner(null)
      setExternalChangeBanner(null)
      setMarkdown(content)
      setSavedMarkdown(content)
      setAutoSaveStatus('saved')
      await window.desktop.clearRecovery(activePath)
      if (workspaceRoot) await refreshTree(workspaceRoot)
      showNotice('文档已保存')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '保存失败')
    }
  }, [activePath, activeTabId, enqueueDocumentWrite, markdown, mode, refreshTree, showNotice, workspaceRoot])

  const saveAs = useCallback(async () => {
    try {
      const content = mode === 'wysiwyg' ? markdown : markdownFromEditor(markdown, getDocumentBaseDirectory(activePath, workspaceRoot), workspaceRoot)
      const saved = await enqueueDocumentWrite(() => window.desktop.saveMarkdownAs(activePath || '未命名.md', content))
      if (!saved) return
      const normalizedSaved = normalizeDocumentPath(saved.path)
      const normalizedRoot = workspaceRoot ? workspaceRoot.replace(/\\/g, '/').replace(/\/$/, '').toLowerCase() : ''
      const insideWorkspace = Boolean(normalizedRoot && normalizedSaved.startsWith(`${normalizedRoot}/`))
      const nextRoot = insideWorkspace ? workspaceRoot : saved.path.replace(/[\\/][^\\/]+$/, '')

      setRecoveryBanner(null)
      setExternalChangeBanner(null)
      setActivePath(saved.path)
      setWorkspaceRoot(nextRoot)
      setMarkdown(saved.content)
      setSavedMarkdown(saved.content)
      setAutoSaveStatus('saved')
      setDocumentTabs((current) => current.filter((tab) => tab.id === activeTabId || !tab.path || normalizeDocumentPath(tab.path) !== normalizedSaved))
      await window.desktop.clearRecovery(saved.path)
      if (insideWorkspace && nextRoot) await refreshTree(nextRoot)
      showNotice('文档已另存为')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '另存为失败')
    }
  }, [activePath, activeTabId, enqueueDocumentWrite, markdown, mode, refreshTree, showNotice, workspaceRoot])

  const handleRestoreVersion = useCallback(async (versionMarkdown: string) => {
    if (!activePath) return
    try {
      const currentContent = mode === 'wysiwyg' ? markdown : markdownFromEditor(markdown, getDocumentBaseDirectory(activePath, workspaceRoot), workspaceRoot)
      await enqueueDocumentWrite(() => window.desktop.writeMarkdown(activePath, currentContent, 'restore'))
      await enqueueDocumentWrite(() => window.desktop.writeMarkdown(activePath, versionMarkdown, 'manual'))
      setMarkdown(versionMarkdown)
      setSavedMarkdown(versionMarkdown)
      setAutoSaveStatus('saved')
      setRecoveryBanner(null)
      setExternalChangeBanner(null)
      await window.desktop.clearRecovery(activePath)
      if (workspaceRoot) await refreshTree(workspaceRoot)
      showNotice('已恢复所选版本')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '恢复版本失败')
      throw error
    }
  }, [activePath, enqueueDocumentWrite, markdown, mode, refreshTree, showNotice, workspaceRoot])

  const toggleMode = useCallback(() => {
    if (mode === 'source') {
      editorRef.current?.loadMarkdown(markdown)
      setMode('wysiwyg')
    } else {
      setMode('source')
    }
    window.setTimeout(() => editorRef.current?.focus(), 0)
  }, [markdown, mode])

  const exportDocument = useCallback(async (kind: 'html' | 'unstyled-html' | 'pdf' | 'docx' | 'png') => {
    try {
      if (mode === 'source') {
        editorRef.current?.loadMarkdown(markdown)
      }

      if (kind === 'png') {
        const dataUrl = await editorRef.current?.getPngForExport() ?? ''
        if (!dataUrl) throw new Error('无法生成 PNG 图像')
        const exported = await window.desktop.exportPng(activePath || '未命名.md', dataUrl)
        if (exported) showNotice('已导出为 PNG 图片')
        return
      }

      const body = kind === 'docx'
        ? await editorRef.current?.getHtmlForDocx() ?? ''
        : await editorRef.current?.getHtmlForExport() ?? ''

      if (kind === 'docx') {
        const base64 = await buildDocxBase64FromHtml(documentTitle, body)
        const exported = await window.desktop.exportDocx(activePath || '未命名.md', `docx-b64:${base64}`)
        if (exported) showNotice('已导出为 Word 文档')
        return
      }

      const html = kind === 'unstyled-html'
        ? buildUnstyledExportHtml(documentTitle, body)
        : buildExportHtml(documentTitle, body, documentThemeCss)
      if (kind === 'pdf') {
        const iframe = document.createElement('iframe')
        iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;'
        document.body.append(iframe)
        const doc = iframe.contentDocument
        if (!doc || !iframe.contentWindow) {
          iframe.remove()
          await window.desktop.exportPdf(activePath || '未命名.md', html)
          return
        }
        doc.open()
        doc.write(html)
        doc.close()
        await new Promise((resolve) => window.setTimeout(resolve, 180))
        iframe.contentWindow.focus()
        iframe.contentWindow.print()
        window.setTimeout(() => iframe.remove(), 3000)
        return
      }

      const exported = await window.desktop.exportHtml(activePath || '未命名.md', html)
      if (exported) showNotice(kind === 'unstyled-html' ? '已导出为无样式 HTML' : '已导出为 HTML')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '导出失败')
    }
  }, [activePath, documentThemeCss, documentTitle, markdown, mode, showNotice])

  const handleDropImage = useCallback(async (sourcePath: string) => {
    if (!workspaceRoot) {
      showNotice('请先打开一个工作区，再插入图片')
      return
    }

    try {
      const relativePath = await window.desktop.copyAsset(sourcePath, workspaceRoot)
      const source = toLocalAssetUrl(`${workspaceRoot.replace(/[\\/]$/, '')}/${relativePath}`)
      editorRef.current?.insertImage(source, sourcePath.split(/[\\/]/).pop() ?? '图片')
      showNotice('图片已复制到工作区 assets 目录')
    } catch (error) {
      showNotice(error instanceof Error ? error.message : '插入图片失败')
    }
  }, [showNotice, workspaceRoot])

  const handleOutlineSelect = useCallback((item: OutlineItem) => {
    const headingIndex = outline.findIndex((candidate) => candidate.id === item.id)
    if (headingIndex >= 0) editorRef.current?.selectHeading(headingIndex, item.line)
  }, [outline])

  const handleOutlineMove = useCallback((item: OutlineItem, target: OutlineItem, position: OutlineMovePosition) => {
    // 用当前内容而不是延迟大纲计算标题序号，避免快速编辑后拖动到错误章节
    const liveOutline = extractOutline(markdown)
    const headingIndex = liveOutline.findIndex((candidate) => candidate.id === item.id)
    const targetHeadingIndex = liveOutline.findIndex((candidate) => candidate.id === target.id)
    if (headingIndex < 0 || targetHeadingIndex < 0) return
    if (editorRef.current?.moveSection(headingIndex, targetHeadingIndex, position)) {
      showNotice(position === 'after' ? `已将「${item.text}」移到「${target.text}」之后` : `已将「${item.text}」移到「${target.text}」之前`)
    }
  }, [markdown, showNotice])

  const handleNavigateLink = useCallback(async (href: string) => {
    if (!href) return

    // 1. 外部超链接
    if (/^(?:https?|mailto):/i.test(href)) {
      try {
        await window.desktop.openExternal(href)
      } catch {
        window.open(href, '_blank')
      }
      return
    }

    // 2. 内部锚点跳转（当前文档内标题）
    if (href.startsWith('#')) {
      const anchor = decodeURIComponent(href.slice(1)).trim().toLowerCase()
      if (!anchor) return
      const targetItem = outline.find((item) =>
        item.text.toLowerCase() === anchor ||
        item.id.toLowerCase() === anchor ||
        item.id.toLowerCase().replace(/^heading-\d+-/, '') === anchor
      )
      if (targetItem) {
        handleOutlineSelect(targetItem)
        showNotice(`已跳转到「${targetItem.text}」`)
        return
      }
      const editorDom = document.querySelector('.tiptap-editor')
      const headings = editorDom?.querySelectorAll('h1, h2, h3, h4, h5, h6')
      if (headings) {
        for (const heading of headings) {
          if (heading.textContent?.trim().toLowerCase() === anchor || heading.id.toLowerCase() === anchor) {
            heading.scrollIntoView({ behavior: 'smooth', block: 'start' })
            showNotice(`已跳转到「${heading.textContent}」`)
            return
          }
        }
      }
      showNotice(`未找到锚点：${anchor}`)
      return
    }

    // 3. 关联文档或外部可预览文件跳转（支持 #L10-L20 与 :10-20 行号）
    setLinkHoverPreview(null)
    const { targetPath: targetRelativePath, anchorPart, lineRange } = splitFileReferenceTarget(href)
    if (!targetRelativePath) return

    const currentDir = activePath ? activePath.replace(/[\\/][^\\/]+$/, '') : (workspaceRoot || '')
    const fullPath = await window.desktop.resolvePath(currentDir, targetRelativePath)
    if (!fullPath) {
      showNotice(`无法定位关联文档：${targetRelativePath}`)
      return
    }

    const targetKind = classifyDocumentKind(fullPath)
    if (targetKind !== 'markdown') {
      await openPreviewDrawer(fullPath, lineRange)
      const fileName = fullPath.split(/[\\/]/).pop() || targetRelativePath
      showNotice(lineRange ? `已在右侧定位：${fileName} (${formatLineRangeLabel(lineRange)})` : `已在右侧只读预览：${fileName}`)
      return
    }

    try {
      await openDocument(fullPath)
      if (anchorPart) {
        const anchor = anchorPart.toLowerCase()
        window.setTimeout(() => {
          const editorDom = document.querySelector('.tiptap-editor')
          const headings = editorDom?.querySelectorAll('h1, h2, h3, h4, h5, h6')
          if (headings) {
            for (const heading of headings) {
              if (heading.textContent?.trim().toLowerCase() === anchor || heading.id.toLowerCase() === anchor) {
                heading.scrollIntoView({ behavior: 'smooth', block: 'start' })
                break
              }
            }
          }
        }, 200)
      }
      const fileName = fullPath.split(/[\\/]/).pop()
      showNotice(`已打开关联文档：${fileName}`)
    } catch (err) {
      showNotice(err instanceof Error ? err.message : '打开关联文档失败')
    }
  }, [activePath, handleOutlineSelect, openDocument, openPreviewDrawer, outline, showNotice, workspaceRoot])

  const clearHoverTimers = useCallback(() => {
    if (hoverShowTimerRef.current !== null) {
      window.clearTimeout(hoverShowTimerRef.current)
      hoverShowTimerRef.current = null
    }
    if (hoverHideTimerRef.current !== null) {
      window.clearTimeout(hoverHideTimerRef.current)
      hoverHideTimerRef.current = null
    }
  }, [])

  const scheduleHideHoverPreview = useCallback(() => {
    if (hoverShowTimerRef.current !== null) {
      window.clearTimeout(hoverShowTimerRef.current)
      hoverShowTimerRef.current = null
    }
    if (hoverHideTimerRef.current !== null) window.clearTimeout(hoverHideTimerRef.current)
    hoverHideTimerRef.current = window.setTimeout(() => {
      hoverHideTimerRef.current = null
      setLinkHoverPreview(null)
    }, 180)
  }, [])

  const handleHoverLink = useCallback((info: { href: string; x: number; y: number } | null) => {
    if (!info) {
      scheduleHideHoverPreview()
      return
    }
    const href = info.href.trim()
    if (!href || /^(?:https?:|mailto:|tel:)/i.test(href) || href.startsWith('#')) {
      scheduleHideHoverPreview()
      return
    }
    clearHoverTimers()
    const requestId = ++hoverRequestIdRef.current
    hoverShowTimerRef.current = window.setTimeout(() => {
      hoverShowTimerRef.current = null
      void (async () => {
        const { targetPath, lineRange } = splitFileReferenceTarget(href)
        if (!targetPath) return
        const currentDir = activePath ? activePath.replace(/[\\/][^\\/]+$/, '') : (workspaceRoot || '')
        const fullPath = await window.desktop.resolvePath(currentDir, targetPath)
        if (!fullPath || hoverRequestIdRef.current !== requestId) return
        const kind = classifyDocumentKind(fullPath)
        if (!shouldReadTextContent(kind, fullPath)) return

        let allLines = snippetCacheRef.current.get(fullPath)
        if (!allLines) {
          try {
            const text = await window.desktop.readMarkdown(fullPath)
            allLines = text.replace(/\r\n/g, '\n').split('\n')
            snippetCacheRef.current.set(fullPath, allLines)
          } catch {
            return
          }
        }
        if (hoverRequestIdRef.current !== requestId || allLines.length === 0) return

        const rangeStart = lineRange ? Math.max(1, Math.min(lineRange.startLine, allLines.length)) : 1
        const rangeEnd = lineRange ? Math.max(rangeStart, Math.min(lineRange.endLine, allLines.length)) : Math.min(allLines.length, 10)
        const windowStart = lineRange ? Math.max(1, rangeStart - 2) : 1
        const windowEnd = Math.min(allLines.length, Math.max(windowStart + 11, Math.min(rangeEnd + 2, windowStart + 17)))
        const snippetLines = allLines.slice(windowStart - 1, windowEnd)
        setLinkHoverPreview({
          path: fullPath,
          fileName: getFileName(fullPath),
          badge: getPreviewBadgeLabel(kind, fullPath),
          lineRange: lineRange ? { startLine: rangeStart, endLine: rangeEnd } : null,
          startNumber: windowStart,
          lines: snippetLines,
          x: Math.max(16, Math.min(window.innerWidth - 500, info.x)),
          y: Math.max(48, Math.min(window.innerHeight - 280, info.y)),
        })
      })()
    }, 160)
  }, [activePath, clearHoverTimers, scheduleHideHoverPreview, workspaceRoot])

  const handleInsertCodeReference = useCallback((label: string, href: string) => {
    editorRef.current?.insertReferenceLink(label, href)
    showNotice(`已插入引用：${label}`)
  }, [showNotice])

  const handleCiteLinesFromDrawer = useCallback((targetPath: string, range: LineRange) => {
    const baseDir = activePath ? activePath.replace(/[\\/][^\\/]+$/, '') : workspaceRoot
    const rel = toRelativeReferencePath(baseDir, targetPath)
    const tag = formatLineRangeTag(range)
    const label = `${getFileName(targetPath)}#${tag}`
    editorRef.current?.insertReferenceLink(label, `${rel}#${tag}`)
    showNotice(`已引用到文档：${label}`)
  }, [activePath, showNotice, workspaceRoot])

  const openWelcomeDocument = useCallback(() => {
    const existing = documentTabs.find((tab) => !tab.path && tab.markdown === WELCOME_DOCUMENT_MARKDOWN)
    if (existing) {
      void activateDocumentTab(existing.id)
      showNotice('已载入《功能全景指南》')
      return
    }
    void persistActiveTab().catch((error) => showNotice(error instanceof Error ? error.message : '自动保存失败'))
    const tab: DocumentTab = {
      id: crypto.randomUUID(),
      path: '',
      markdown: WELCOME_DOCUMENT_MARKDOWN,
      savedMarkdown: WELCOME_DOCUMENT_MARKDOWN,
      workspaceRoot,
      mode: 'wysiwyg',
    }
    setDocumentTabs((current) => [...current, tab])
    setActiveTabId(tab.id)
    setActivePath('')
    setMarkdown(WELCOME_DOCUMENT_MARKDOWN)
    setSavedMarkdown(WELCOME_DOCUMENT_MARKDOWN)
    setMode('wysiwyg')
    setAutoSaveStatus('idle')
    setCursor({ line: 1, column: 1 })
    editorRef.current?.loadMarkdown(WELCOME_DOCUMENT_MARKDOWN)
    showNotice('已载入《功能全景指南》')
  }, [activateDocumentTab, documentTabs, persistActiveTab, showNotice, workspaceRoot])

  const handleMenuCommand = useCallback((command: MenuCommand) => {
    if (typeof command !== 'string') {
      if (command.type === 'theme.select') setDocumentThemeId(command.themeId)
      else if (command.type === 'file.openRecent') void openDocument(command.path)
      return
    }
    switch (command) {
      case 'file.new': newDocument(); break
      case 'file.openFolder': void openWorkspace(); break
      case 'file.open': void window.desktop.openMarkdownDialog(); break
      case 'file.quickOpen': setQuickOpenQuery(''); setQuickOpenOpen(true); break
      case 'file.revealInFolder':
        if (activePath) void window.desktop.showInFolder(activePath)
        else showNotice('当前文档尚未保存到本地')
        break
      case 'file.save': void saveDocument(); break
      case 'file.saveAs': void saveAs(); break
      case 'file.exportHtml': void exportDocument('html'); break
      case 'file.exportUnstyledHtml': void exportDocument('unstyled-html'); break
      case 'file.exportPdf': void exportDocument('pdf'); break
      case 'file.exportDocx': void exportDocument('docx'); break
      case 'file.exportPng': void exportDocument('png'); break
      case 'file.print': void window.desktop.print(); break
      case 'edit.undo': editorRef.current?.undo(); break
      case 'edit.redo': editorRef.current?.redo(); break
      case 'edit.cut': document.execCommand('cut'); break
      case 'edit.copy': document.execCommand('copy'); break
      case 'edit.copyAsMarkdown':
        void editorRef.current?.copyAsMarkdown().then(() => showNotice('已复制为 Markdown')).catch(() => showNotice('复制失败'))
        break
      case 'edit.copyAsHtml':
        void editorRef.current?.copyAsHtml().then(() => showNotice('已复制为 HTML')).catch(() => showNotice('复制失败'))
        break
      case 'edit.paste':
        void navigator.clipboard.readText().then((text) => {
          if (text) editorRef.current?.replaceSelection(text)
        }).catch(() => {
          document.execCommand('paste')
        })
        break
      case 'edit.pastePlainText':
        void editorRef.current?.pasteAsPlainText().catch(() => document.execCommand('paste'))
        break
      case 'edit.selectAll': document.execCommand('selectAll'); break
      case 'edit.find': openSearch(false); break
      case 'edit.replace': openSearch(true); break
      case 'edit.searchWorkspace': openWorkspaceSearch(); break
      case 'system.openDefaultApps':
        void window.desktop.openDefaultAppsSettings()
          .then((opened) => showNotice(opened ? '在 Windows 默认应用中搜索 .md 并选择 Mojian' : '当前平台不支持此设置入口'))
          .catch((error) => showNotice(error instanceof Error ? error.message : '无法打开默认应用设置'))
        break
      case 'format.bold': editorRef.current?.toggleBold(); break
      case 'format.italic': editorRef.current?.toggleItalic(); break
      case 'format.underline': editorRef.current?.toggleUnderline(); break
      case 'format.strike': editorRef.current?.toggleStrike(); break
      case 'format.highlight': editorRef.current?.toggleHighlight(); break
      case 'format.superscript': editorRef.current?.toggleSuperscript(); break
      case 'format.subscript': editorRef.current?.toggleSubscript(); break
      case 'format.inlineCode': editorRef.current?.toggleInlineCode(); break
      case 'format.link': insertLink(); break
      case 'format.image': insertImagePrompt(); break
      case 'format.clearFormat': editorRef.current?.clearFormatting(); break
      case 'paragraph.heading1': editorRef.current?.setHeading(1); break
      case 'paragraph.heading2': editorRef.current?.setHeading(2); break
      case 'paragraph.heading3': editorRef.current?.setHeading(3); break
      case 'paragraph.heading4': editorRef.current?.setHeading(4); break
      case 'paragraph.heading5': editorRef.current?.setHeading(5); break
      case 'paragraph.heading6': editorRef.current?.setHeading(6); break
      case 'paragraph.paragraph': editorRef.current?.setParagraph(); break
      case 'paragraph.increaseHeading': editorRef.current?.increaseHeadingLevel(); break
      case 'paragraph.decreaseHeading': editorRef.current?.decreaseHeadingLevel(); break
      case 'paragraph.table': editorRef.current?.insertTable(); break
      case 'paragraph.bulletList': editorRef.current?.toggleBulletList(); break
      case 'paragraph.orderedList': editorRef.current?.toggleOrderedList(); break
      case 'paragraph.taskList': editorRef.current?.toggleTaskList(); break
      case 'paragraph.blockquote': editorRef.current?.toggleBlockquote(); break
      case 'paragraph.codeBlock': editorRef.current?.toggleCodeBlock(); break
      case 'paragraph.mathBlock': editorRef.current?.insertMathBlock(); break
      case 'paragraph.toc': editorRef.current?.insertToc(); break
      case 'paragraph.yamlFrontMatter': editorRef.current?.insertYamlFrontMatter(); break
      case 'paragraph.horizontalRule': editorRef.current?.insertHorizontalRule(); break
      case 'view.toggleSidebar': toggleSidebar(); break
      case 'view.toggleOutline': setSidebarTab('outline'); setSidebarOpen(true); break
      case 'view.toggleFiles': setSidebarTab('files'); setSidebarOpen(true); break
      case 'view.toggleSearch': openWorkspaceSearch(); break
      case 'view.toggleAssets': setSidebarTab('assets'); setSidebarOpen(true); break
      case 'view.toggleSource': toggleMode(); break
      case 'view.toggleFocus': setFocusMode((current) => !current); break
      case 'view.toggleTypewriter': setTypewriterMode((current) => !current); break
      case 'view.zoomIn': setZoom((current) => Math.min(1.25, current + 0.05)); break
      case 'view.zoomOut': setZoom((current) => Math.max(0.8, current - 0.05)); break
      case 'view.resetZoom': setZoom(1); break
      case 'help.shortcuts': setShortcutsOpen(true); break
      case 'help.welcomeDocument': openWelcomeDocument(); break
      case 'settings.open': handleOpenSettings('appearance'); break
      case 'settings.openTheme': handleOpenSettings('theme'); break
    }
  }, [activePath, exportDocument, handleOpenSettings, insertImagePrompt, insertLink, newDocument, openDocument, openSearch, openWelcomeDocument, openWorkspace, openWorkspaceSearch, saveAs, saveDocument, showNotice, toggleMode, toggleSidebar])

  useEffect(() => {
    localStorage.setItem('markdown-desk-theme', theme)
    // 同步到桌面运行时，使系统标题栏等原生 UI 跟随应用主题
    void window.desktop.setTheme(theme)
  }, [theme])

  useEffect(() => {
    localStorage.setItem('markdown-desk-document-theme', documentThemeId)
    void window.desktop.setActiveDocumentTheme(documentThemeId)
    const builtInTheme = getBuiltInDocumentTheme(documentThemeId)
    if (builtInTheme) {
      setTheme(documentThemeId === 'night' ? 'dark' : 'light')
      setDocumentThemeCss(builtInTheme.css)
      return
    }

    let cancelled = false
    void window.desktop.readDocumentTheme(documentThemeId).then((css) => {
      if (cancelled) return
      if (css) setDocumentThemeCss(css)
      else setDocumentThemeId(DEFAULT_DOCUMENT_THEME_ID)
    }).catch(() => {
      if (!cancelled) setDocumentThemeId(DEFAULT_DOCUMENT_THEME_ID)
    })
    return () => { cancelled = true }
  }, [documentThemeId])

  useEffect(() => {
    localStorage.setItem('markdown-desk-sidebar', sidebarOpen ? 'open' : 'closed')
  }, [sidebarOpen])

  useEffect(() => {
    localStorage.setItem('markdown-desk-typewriter', typewriterMode ? 'on' : 'off')
  }, [typewriterMode])

  useEffect(() => {
    if (!preview) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPreview(null)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [preview])

  useEffect(() => window.desktop.onMenuCommand(handleMenuCommand), [handleMenuCommand])

  useEffect(() => window.desktop.onWorkspaceSelected((selection: WorkspaceSelection) => {
    setWorkspaceRoot(selection.root)
    setFileTree(selection.tree)
  }), [])

  useEffect(() => window.desktop.onDocumentOpened((document: OpenedDocument) => {
    autoOpenedRef.current = true
    void openDocument(document.path, document.content)
  }), [openDocument])

  useEffect(() => {
    if (!('__TAURI_INTERNALS__' in window)) return
    let unlistenClose: (() => void) | undefined
    let unlistenDrop: (() => void) | undefined
    let allowingClose = false

    void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => {
      return getCurrentWindow().onCloseRequested(async (event) => {
        if (allowingClose) return
        event.preventDefault()

        const currentTabs = documentTabs.map((tab) =>
          tab.id === activeTabId
            ? { ...tab, path: activePath, markdown, savedMarkdown, workspaceRoot, mode }
            : tab,
        )
        const dirtyUntitled = currentTabs.filter((tab) => !tab.path && tab.markdown !== tab.savedMarkdown)
        if (dirtyUntitled.length > 0) {
          const msg = dirtyUntitled.length === 1
            ? '有 1 个未命名文档尚未保存，确定退出并丢弃吗？'
            : `有 ${dirtyUntitled.length} 个未命名文档尚未保存，确定退出并丢弃吗？`
          if (!window.confirm(msg)) return
        }

        for (const tab of currentTabs) {
          if (tab.path && tab.markdown !== tab.savedMarkdown) {
            const normalized = tab.mode === 'wysiwyg' ? tab.markdown : markdownFromEditor(tab.markdown, getDocumentBaseDirectory(tab.path, tab.workspaceRoot), tab.workspaceRoot)
            try {
              await window.desktop.writeMarkdown(tab.path, normalized, 'auto')
              await window.desktop.clearRecovery(tab.path)
            } catch {
              // Best-effort flush on exit
            }
          }
        }

        allowingClose = true
        try {
          await getCurrentWindow().close()
        } catch {
          await getCurrentWindow().destroy().catch(() => undefined)
        }
      })
    }).then((fn) => { unlistenClose = fn }).catch(() => undefined)

    void import('@tauri-apps/api/webview').then(({ getCurrentWebview }) => {
      return getCurrentWebview().onDragDropEvent((event) => {
        if (event.payload.type !== 'drop') return
        const paths = event.payload.paths ?? []
        const mdPath = paths.find((p) => classifyDocumentKind(p) === 'markdown')
        if (mdPath) {
          void openDocument(mdPath)
          return
        }
        const imgPath = paths.find((p) => /\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(p))
        if (imgPath) {
          void handleDropImage(imgPath)
          return
        }
        const previewPath = paths.find((p) => classifyDocumentKind(p) !== 'markdown')
        if (previewPath) {
          void openPreviewDrawer(previewPath)
        }
      })
    }).then((fn) => { unlistenDrop = fn }).catch(() => undefined)

    return () => {
      unlistenClose?.()
      unlistenDrop?.()
    }
  }, [activePath, activeTabId, documentTabs, handleDropImage, markdown, mode, openDocument, openPreviewDrawer, savedMarkdown, workspaceRoot])

  useEffect(() => window.desktop.onFileChanged((filePath) => {
    if (filePath !== activePath) return
    void window.desktop.readMarkdown(filePath).then((nextContent) => {
      const normalize = (text: string) => text.replace(/\r\n/g, '\n').trim()
      if (normalize(nextContent) === normalize(markdown)) return

      if (!dirty) {
        setMarkdown(nextContent)
        setSavedMarkdown(nextContent)
        showNotice('文档已从外部更新')
      } else {
        setExternalChangeBanner({ path: filePath, newContent: nextContent })
      }
    }).catch(() => undefined)
  }), [activePath, dirty, markdown, showNotice])

  useEffect(() => {
    if (!activePath || !dirty) return
    const timer = window.setTimeout(() => {
      void window.desktop.writeRecovery({ path: activePath, markdown, createdAt: Date.now() })
    }, 900)
    return () => window.clearTimeout(timer)
  }, [activePath, dirty, markdown])

  useEffect(() => {
    if (!activePath) {
      setAutoSaveStatus('idle')
      return
    }
    if (!dirty) {
      setAutoSaveStatus('saved')
      return
    }
    if (externalChangeBanner || recoveryBanner) {
      setAutoSaveStatus('idle')
      return
    }

    setAutoSaveStatus('pending')
    const savePath = activePath
    const content = mode === 'wysiwyg' ? markdown : markdownFromEditor(markdown, getDocumentBaseDirectory(activePath, workspaceRoot), workspaceRoot)
    const timer = window.setTimeout(() => {
      setAutoSaveStatus('saving')
      void enqueueDocumentWrite(() => window.desktop.writeMarkdown(savePath, content, 'auto'))
        .then(async () => {
          setDocumentTabs((current) => current.map((tab) => tab.path === savePath
            ? { ...tab, markdown: content, savedMarkdown: content }
            : tab))
          if (activePathRef.current === savePath) {
            if (mode === 'source' && markdownRef.current !== content) {
              setMarkdown(content)
            }
            setSavedMarkdown(content)
            if (markdownRef.current === content || mode === 'source') {
              setRecoveryBanner(null)
              await window.desktop.clearRecovery(savePath)
            }
            setAutoSaveStatus(markdownRef.current === content || mode === 'source' ? 'saved' : 'pending')
          } else if (markdownRef.current === content) {
            await window.desktop.clearRecovery(savePath)
          }
        })
        .catch((error) => {
          if (activePathRef.current !== savePath) return
          setAutoSaveStatus('error')
          showNotice(`自动保存失败：${error instanceof Error ? error.message : String(error)}`)
        })
    }, 1_000)
    return () => window.clearTimeout(timer)
  }, [activePath, dirty, enqueueDocumentWrite, externalChangeBanner, markdown, mode, recoveryBanner, showNotice, workspaceRoot])

  const startPanelResize = useCallback((_panel: 'sidebar', event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault()
    const startX = event.clientX
    const startWidth = sidebarWidth
    setResizingPanel('sidebar')

    const onMouseMove = (moveEvent: MouseEvent) => {
      const delta = moveEvent.clientX - startX
      const nextWidth = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(startWidth + delta)))
      setSidebarWidth(nextWidth)
    }

    const onMouseUp = () => {
      setResizingPanel(null)
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
  }, [sidebarWidth])

  useEffect(() => {
    try { localStorage.setItem('markdown-desk-sidebar-width', String(sidebarWidth)) } catch { /* ignore */ }
  }, [sidebarWidth])

  useEffect(() => {
    const onModeToggle = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.shiftKey || event.key.toLowerCase() !== '/') return
      event.preventDefault()
      event.stopImmediatePropagation()
      toggleMode()
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key === 'Escape' &&
        previewDrawer &&
        !codeRefModalOpen &&
        !settingsOpen &&
        !updateModalOpen &&
        !versionHistoryOpen &&
        !runnerDialog &&
        !searchOpen &&
        !shortcutsOpen &&
        !quickOpenOpen &&
        !linkPromptOpen &&
        !imagePromptOpen &&
        !document.querySelector('.slash-menu, .slash-command-menu, .math-editor-popover, .context-menu')
      ) {
        event.preventDefault()
        setPreviewDrawer(null)
        return
      }
      if (event.defaultPrevented) return
      const key = event.key.toLowerCase()
      const isTextField = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement

      if (event.key === 'Escape' && shortcutsOpen) { event.preventDefault(); setShortcutsOpen(false); return }
      if (event.key === 'Escape' && quickOpenOpen) { event.preventDefault(); setQuickOpenOpen(false); return }
      if (event.key === 'Escape' && linkPromptOpen) { event.preventDefault(); setLinkPromptOpen(false); return }
      if (event.key === 'Escape' && imagePromptOpen) { event.preventDefault(); setImagePromptOpen(false); return }
      if (event.key === 'F8') { event.preventDefault(); setFocusMode((current) => !current); return }
      if (event.key === 'F9') { event.preventDefault(); setTypewriterMode((current) => !current); return }
      if (event.key === 'F3' && searchQuery) { event.preventDefault(); handleFind(event.shiftKey); return }

      if (event.altKey && event.shiftKey && event.code === 'Digit5' && mode === 'wysiwyg' && !isTextField) {
        event.preventDefault()
        editorRef.current?.toggleStrike()
        return
      }

      const modifier = event.ctrlKey || event.metaKey
      if (!modifier) return
      if (key === 's') { event.preventDefault(); void (event.shiftKey ? saveAs() : saveDocument()); return }
      if (key === 'n' && !event.shiftKey) { event.preventDefault(); newDocument(); return }
      if (key === 'o' && event.shiftKey) { event.preventDefault(); void openWorkspace(); return }
      if (key === 'f' && !event.shiftKey) { event.preventDefault(); openSearch(false); return }
      if (key === 'h' && !event.shiftKey) { event.preventDefault(); openSearch(true); return }
      if (key === 'f' && event.shiftKey) { event.preventDefault(); openWorkspaceSearch(); return }
      if (key === 'l' && event.shiftKey) { event.preventDefault(); toggleSidebar(); return }
      if (key === 'p' && event.shiftKey) { event.preventDefault(); setQuickOpenQuery(''); setQuickOpenOpen(true); return }
      if (key === 'p' && !event.shiftKey) { event.preventDefault(); void window.desktop.print(); return }
      if (key === ',' && !event.shiftKey) { event.preventDefault(); handleOpenSettings('appearance'); return }
      if (key === '=' || key === '+') { event.preventDefault(); setZoom((current) => Math.min(1.25, current + 0.05)); return }
      if (key === '-') { event.preventDefault(); setZoom((current) => Math.max(0.8, current - 0.05)); return }
      if (event.shiftKey && event.code === 'Digit0') { event.preventDefault(); setZoom(1); return }
      if (event.shiftKey && event.code === 'Digit1') { event.preventDefault(); setSidebarTab('outline'); setSidebarOpen(true); return }
      if (event.shiftKey && event.code === 'Digit2') { event.preventDefault(); setSidebarTab('files'); setSidebarOpen(true); return }
      if (event.shiftKey && event.code === 'Digit3') { event.preventDefault(); openWorkspaceSearch(); return }
      if (event.shiftKey && event.code === 'Digit4') { event.preventDefault(); setSidebarTab('assets'); setSidebarOpen(true); return }
      if (key === 'v' && event.shiftKey && !isTextField) {
        event.preventDefault()
        void editorRef.current?.pasteAsPlainText()
        return
      }

      if (key === 'k' && event.altKey && !event.shiftKey) { event.preventDefault(); setCodeRefModalOpen(true); return }
      if (mode !== 'wysiwyg' || isTextField) return
      if (key === '0' && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        editorRef.current?.setParagraph()
        return
      }
      if (/^[1-6]$/.test(key) && !event.shiftKey && !event.altKey) {
        event.preventDefault()
        editorRef.current?.setHeading(Number(key) as 1 | 2 | 3 | 4 | 5 | 6)
        return
      }
      if (key === ']' && !event.shiftKey) { event.preventDefault(); editorRef.current?.increaseHeadingLevel(); return }
      if (key === '[' && !event.shiftKey) { event.preventDefault(); editorRef.current?.decreaseHeadingLevel(); return }
      if (key === 'b' && !event.shiftKey) { event.preventDefault(); editorRef.current?.toggleBold(); return }
      if (key === 'i' && !event.shiftKey) { event.preventDefault(); editorRef.current?.toggleItalic(); return }
      if (key === 'i' && event.shiftKey) { event.preventDefault(); insertImagePrompt(); return }
      if (key === 'u' && !event.shiftKey) { event.preventDefault(); editorRef.current?.toggleUnderline(); return }
      if (key === '\\' && !event.shiftKey) { event.preventDefault(); editorRef.current?.clearFormatting(); return }
      if (key === 't' && !event.shiftKey) { event.preventDefault(); editorRef.current?.insertTable(); return }
      if (key === 'm' && event.shiftKey) { event.preventDefault(); editorRef.current?.insertMathBlock(); return }
      if (key === 'k' && !event.shiftKey) { event.preventDefault(); insertLink(); return }
      if (key === 'x' && event.shiftKey) { event.preventDefault(); editorRef.current?.toggleStrike(); return }
      if (key === 'k' && event.shiftKey) { event.preventDefault(); editorRef.current?.toggleCodeBlock(); return }
      if (key === 'q' && event.shiftKey) { event.preventDefault(); editorRef.current?.toggleBlockquote(); return }
      if (key === '7' && event.shiftKey) { event.preventDefault(); editorRef.current?.toggleOrderedList(); return }
      if (key === '8' && event.shiftKey) { event.preventDefault(); editorRef.current?.toggleBulletList(); return }
      if (key === '9' && event.shiftKey) { event.preventDefault(); editorRef.current?.toggleTaskList(); return }
      if (event.shiftKey && event.code === 'Backquote') { event.preventDefault(); editorRef.current?.toggleInlineCode() }
    }

    window.addEventListener('keydown', onModeToggle, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onModeToggle, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [codeRefModalOpen, handleFind, handleOpenSettings, imagePromptOpen, insertImagePrompt, insertLink, linkPromptOpen, mode, newDocument, openSearch, openWorkspace, openWorkspaceSearch, previewDrawer, quickOpenOpen, runnerDialog, saveAs, saveDocument, searchOpen, searchQuery, settingsOpen, shortcutsOpen, toggleMode, toggleSidebar, updateModalOpen, versionHistoryOpen])

  const readingMinutes = Math.max(1, Math.ceil(stats.words / 300))
  const lineCount = useMemo(() => (deferredMarkdown ? deferredMarkdown.split(/\r?\n/).length : 0), [deferredMarkdown])
  const paragraphCount = useMemo(
    () => deferredMarkdown.split(/\r?\n\s*\r?\n/).filter((block) => block.trim().length > 0).length,
    [deferredMarkdown],
  )

  const quickOpenItems = useMemo(() => {
    const items: Array<{ key: string; label: string; sub: string; action: () => void }> = []
    const seenPaths = new Set<string>()
    for (const tab of documentTabs) {
      if (tab.path) seenPaths.add(normalizeDocumentPath(tab.path))
      const label = tab.path ? tab.path.split(/[\\/]/).pop() ?? tab.path : (tab.markdown === WELCOME_DOCUMENT_MARKDOWN ? '功能介绍' : '未命名文档')
      items.push({
        key: `tab:${tab.id}`,
        label,
        sub: tab.path || '已打开标签页',
        action: () => void activateDocumentTab(tab.id),
      })
    }
    for (const recentPath of recentFiles) {
      const norm = normalizeDocumentPath(recentPath)
      if (seenPaths.has(norm)) continue
      seenPaths.add(norm)
      items.push({
        key: `recent:${recentPath}`,
        label: recentPath.split(/[\\/]/).pop() ?? recentPath,
        sub: `最近打开 · ${recentPath}`,
        action: () => void openDocument(recentPath),
      })
    }
    const walk = (nodes: FileNode[]) => {
      for (const node of nodes) {
        if (node.kind === 'directory' && node.children) walk(node.children)
        else if (node.kind === 'file' && !seenPaths.has(normalizeDocumentPath(node.path))) {
          seenPaths.add(normalizeDocumentPath(node.path))
          const rel = workspaceRoot ? node.path.replace(workspaceRoot, '').replace(/^[\\/]+/, '') : node.path
          items.push({
            key: `file:${node.path}`,
            label: node.name,
            sub: rel,
            action: () => void openDocument(node.path),
          })
        }
      }
    }
    walk(fileTree)
    const q = quickOpenQuery.trim().toLowerCase()
    if (!q) return items.slice(0, 20)
    return items.filter((item) => item.label.toLowerCase().includes(q) || item.sub.toLowerCase().includes(q)).slice(0, 20)
  }, [activateDocumentTab, documentTabs, fileTree, openDocument, quickOpenQuery, recentFiles, workspaceRoot])

  return (
    <div
      className={`app-shell theme-${theme}${focusMode ? ' is-focus-mode' : ''}${sidebarOpen ? '' : ' is-sidebar-closed'}${wideEditor ? ' is-wide-editor' : ''}${preferences.showCodeLineNumbers ? '' : ' hide-code-line-numbers'}${preferences.autoHideSingleTab && documentTabs.length <= 1 ? ' is-single-tab-hidden' : ''}`}
      data-document-theme={documentThemeId}
      style={{
        '--editor-zoom': zoom,
        '--editor-font-size': `${preferences.fontSize}px`,
        '--editor-width': `${wideEditor ? 1260 : preferences.editorMaxWidth}px`,
        '--sidebar-width': `${sidebarWidth}px`,
      } as CSSProperties}
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault()
      }}
      onDrop={(event) => {
        const files = Array.from(event.dataTransfer.files)
        const mdFile = files.find((f) => /\.(md|markdown|mdown|mkdn|mkd)$/i.test(f.name))
        if (!mdFile) return
        const filePath = (mdFile as File & { path?: string }).path
        if (filePath) {
          event.preventDefault()
          void openDocument(filePath)
        }
      }}
    >
      <style data-document-theme="active">{scopeDocumentThemeCss(documentThemeCss)}</style>
      <div className={`workspace-layout${resizingPanel ? ' is-resizing' : ''}`}>
        {sidebarOpen && (
          <aside className="sidebar" aria-label="文档导航">
            <div className="sidebar-tabs" role="tablist" aria-label="文档导航模式">
              <button type="button" role="tab" aria-selected={sidebarTab === 'files'} className={sidebarTab === 'files' ? 'is-active' : ''} onClick={() => setSidebarTab('files')}>
                <FolderTree size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>文件</span>
              </button>
              <button type="button" role="tab" aria-selected={sidebarTab === 'outline'} className={sidebarTab === 'outline' ? 'is-active' : ''} onClick={() => setSidebarTab('outline')}>
                <ListTree size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>大纲</span>
              </button>
              <button type="button" role="tab" aria-selected={sidebarTab === 'search'} className={sidebarTab === 'search' ? 'is-active' : ''} onClick={() => { setSidebarTab('search'); window.requestAnimationFrame(() => workspaceSearchInputRef.current?.focus()) }}>
                <Search size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>搜索</span>
              </button>
              <button type="button" role="tab" aria-selected={sidebarTab === 'assets'} className={sidebarTab === 'assets' ? 'is-active' : ''} onClick={() => setSidebarTab('assets')}>
                <ImageIcon size={14} strokeWidth={1.8} aria-hidden="true" />
                <span>图片</span>
              </button>
            </div>
            <div className="sidebar-scroll">
              {sidebarTab === 'files' ? (
                <div className="files-sidebar">
                  {fileTree.length > 0 ? (
                    <FileTree
                      nodes={fileTree}
                      workspaceRoot={workspaceRoot}
                      activePath={activePath}
                      expandedPaths={expandedPaths}
                      onToggle={(path) => setExpandedPaths((current) => {
                        const next = new Set(current)
                        if (next.has(path)) next.delete(path)
                        else next.add(path)
                        return next
                      })}
                      onSelect={(path) => void openDocument(path)}
                      onRefresh={() => { if (workspaceRoot) void refreshTree(workspaceRoot) }}
                      onChangeWorkspace={() => void openWorkspace()}
                      onNotice={showNotice}
                      onOpenFile={(newPath) => void openDocument(newPath)}
                      onRenameFile={(oldPath, newPath) => {
                        const normOld = oldPath.replace(/\\/g, '/').toLowerCase()
                        const remapPath = (value: string) => {
                          const normVal = value.replace(/\\/g, '/').toLowerCase()
                          if (normVal === normOld) return newPath
                          if (normVal.startsWith(`${normOld}/`)) return newPath + value.slice(oldPath.length)
                          return value
                        }
                        setDocumentTabs((current) => current.map((tab) => ({
                          ...tab,
                          path: tab.path ? remapPath(tab.path) : '',
                          workspaceRoot: tab.workspaceRoot ? remapPath(tab.workspaceRoot) : '',
                        })))
                        setExpandedPaths((current) => new Set(Array.from(current, remapPath)))
                        const renamedActivePath = activePath ? remapPath(activePath) : ''
                        if (renamedActivePath !== activePath) {
                          setActivePath(renamedActivePath)
                        }
                        if (workspaceRoot) {
                          const nextWorkspaceRoot = remapPath(workspaceRoot)
                          setWorkspaceRoot(nextWorkspaceRoot)
                          void refreshTree(nextWorkspaceRoot)
                        }
                      }}
                      onDeleteFile={(deletedPath) => {
                        const isWithinDeletedPath = (value: string) => value === deletedPath || value.startsWith(deletedPath + '/') || value.startsWith(deletedPath + '\\')
                        setDocumentTabs((current) => current.map((tab) => tab.path && isWithinDeletedPath(tab.path)
                          ? { ...tab, path: '', savedMarkdown: '' }
                          : tab))
                        if (activePath && isWithinDeletedPath(activePath)) {
                          setActivePath('')
                          setSavedMarkdown('')
                          setAutoSaveStatus('idle')
                        }
                        if (workspaceRoot) void refreshTree(workspaceRoot)
                      }}
                    />
                  ) : workspaceRoot ? (
                    <div className="sidebar-empty">
                      <FolderOpen size={20} strokeWidth={1.6} aria-hidden="true" />
                      <p>当前工作区没有 Markdown 文件。</p>
                      <button type="button" className="text-button" onClick={() => void openWorkspace()}>重新选择工作区</button>
                    </div>
                  ) : null}

                  {!workspaceRoot ? (
                    <div className="sidebar-empty">
                      <FolderOpen size={20} strokeWidth={1.6} aria-hidden="true" />
                      <p>未打开文件夹工作区</p>
                      <button type="button" className="text-button" onClick={() => void openWorkspace()}>打开工作区</button>
                      <button type="button" className="text-button" style={{ marginTop: '6px' }} onClick={openWelcomeDocument}>查看功能全景指南</button>
                    </div>
                  ) : null}
                </div>
              ) : sidebarTab === 'outline' ? (
                <Outline items={outline} activeLine={cursor.line} documentKey={activeTabId} onSelect={handleOutlineSelect} onMove={handleOutlineMove} />
              ) : sidebarTab === 'assets' ? (
                <WorkspaceAssets
                  workspaceRoot={workspaceRoot}
                  assets={workspaceAssetInventory}
                  loading={workspaceAssetsLoading}
                  error={workspaceAssetsError}
                  onRefresh={() => { if (workspaceRoot) void refreshTree(workspaceRoot) }}
                  onOpenWorkspace={() => void openWorkspace()}
                  onOpenDocument={(path) => void openDocument(path)}
                />
              ) : (
                <div className="workspace-search">
                  <label className="workspace-search-field">
                    <Search size={15} strokeWidth={1.8} aria-hidden="true" />
                    <input
                      ref={workspaceSearchInputRef}
                      type="search"
                      value={workspaceSearchQuery}
                      aria-label="搜索工作区文档"
                      placeholder="搜索工作区文档…"
                      onChange={(event) => setWorkspaceSearchQuery(event.target.value)}
                    />
                    {workspaceSearchQuery && <button type="button" aria-label="清除搜索" onClick={() => { setWorkspaceSearchQuery(''); workspaceSearchInputRef.current?.focus() }}>×</button>}
                  </label>
                  <div className="workspace-search-options" aria-label="搜索选项">
                    <button type="button" className={searchOptions.caseSensitive ? 'is-active' : ''} aria-pressed={searchOptions.caseSensitive} onClick={() => setSearchOptions((current) => ({ ...current, caseSensitive: !current.caseSensitive }))}>Aa</button>
                    <button type="button" className={searchOptions.wholeWord ? 'is-active' : ''} aria-pressed={searchOptions.wholeWord} onClick={() => setSearchOptions((current) => ({ ...current, wholeWord: !current.wholeWord }))}>全词</button>
                    <button type="button" className={searchOptions.useRegex ? 'is-active' : ''} aria-pressed={searchOptions.useRegex} onClick={() => setSearchOptions((current) => ({ ...current, useRegex: !current.useRegex }))}>.* 正则</button>
                  </div>
                  {!workspaceRoot ? (
                    <div className="sidebar-empty">
                      <FolderOpen size={20} strokeWidth={1.6} aria-hidden="true" />
                      <p>先打开一个文件夹，再搜索其中的 Markdown 文档。</p>
                      <button type="button" className="text-button" onClick={() => void openWorkspace()}>打开工作区</button>
                    </div>
                  ) : (
                    <>
                      <div className="workspace-search-status" role="status">
                        {workspaceSearchLoading ? '搜索中…' : workspaceSearchError ? `搜索失败：${workspaceSearchError}` : workspaceSearchQuery.trim() ? workspaceSearchResponse.truncated ? '显示前 300 条匹配' : `${workspaceSearchResponse.total} 条匹配` : '输入关键词搜索文件名内容'}
                      </div>
                      <div className="workspace-search-results">
                        {workspaceSearchResponse.results.map((result, index) => (
                          <button
                            type="button"
                            className="workspace-search-result"
                            key={`${result.path}:${result.line}:${result.column}:${index}`}
                            title={`${result.relativePath}:${result.line}:${result.column}`}
                            onClick={() => {
                              void openDocument(result.path).then(() => {
                                window.requestAnimationFrame(() => window.requestAnimationFrame(() => editorRef.current?.selectLine(result.line)))
                              })
                            }}
                          >
                            <span className="workspace-search-location"><strong>{result.relativePath}</strong><span>第 {result.line} 行</span></span>
                            <span className="workspace-search-excerpt">
                              {result.excerpt.slice(0, result.matchStart)}
                              <mark>{result.matchText}</mark>
                              {result.excerpt.slice(result.matchStart + result.matchText.length)}
                            </span>
                          </button>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>
          </aside>
        )}
        {sidebarOpen && (
          <div
            className={`panel-resizer is-sidebar-resizer${resizingPanel === 'sidebar' ? ' is-dragging' : ''}`}
            role="separator"
            aria-orientation="vertical"
            aria-label="调整侧栏宽度"
            title="拖拽调整侧栏宽度（双击恢复默认）"
            onMouseDown={(event) => startPanelResize('sidebar', event)}
            onDoubleClick={() => setSidebarWidth(DEFAULT_SIDEBAR_WIDTH)}
          />
        )}

        <section className="editor-pane" aria-label="Markdown 编辑器">
          {recoveryBanner && (
            <div className="editor-banner is-warning" role="alert">
              <span className="banner-icon"><AlertTriangle size={15} /></span>
              <span className="banner-text">
                检测到此文档有未保存的恢复版本（时间：{new Date(recoveryBanner.snapshot.createdAt).toLocaleTimeString()}）
              </span>
              <div className="banner-actions">
                <button type="button" className="banner-btn is-primary" onClick={handleApplyRecovery}>恢复未保存内容</button>
                <button type="button" className="banner-btn" onClick={handleDiscardRecovery}>丢弃恢复</button>
              </div>
            </div>
          )}
          {externalChangeBanner && (
            <div className="editor-banner is-info" role="alert">
              <span className="banner-icon"><AlertTriangle size={15} /></span>
              <span className="banner-text">
                当前文件已被外部程序更新，是否载入外部最新修改？
              </span>
              <div className="banner-actions">
                <button type="button" className="banner-btn is-primary" onClick={handleAcceptExternal}>载入外部修改</button>
                <button type="button" className="banner-btn" onClick={handleKeepLocal}>保留当前编辑</button>
              </div>
            </div>
          )}
          <div className="document-tabs-bar">
            <div
              className="document-tabs"
              role="tablist"
              aria-label="打开的文档"
              onDoubleClick={(event) => {
                if (event.target === event.currentTarget) newDocument()
              }}
            >
              {documentTabs.map((tab, index) => {
                const unnamedIndex = documentTabs.slice(0, index + 1).filter((item) => !item.path && item.markdown !== WELCOME_DOCUMENT_MARKDOWN).length
                const title = tab.path
                  ? tab.path.split(/[\\/]/).pop() ?? tab.path
                  : tab.markdown === WELCOME_DOCUMENT_MARKDOWN
                    ? '功能介绍'
                    : `未命名文档${unnamedIndex > 1 ? ` ${unnamedIndex}` : ''}`
                const tabDirty = tab.id === activeTabId ? dirty : tab.markdown !== tab.savedMarkdown
                return (
                  <div
                    className={`document-tab${tab.id === activeTabId ? ' is-active' : ''}`}
                    key={tab.id}
                    onAuxClick={(event) => {
                      if (event.button === 1) {
                        event.preventDefault()
                        void closeDocumentTab(tab.id)
                      }
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault()
                      setTabContextMenu({ x: event.clientX, y: event.clientY, tabId: tab.id })
                    }}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab.id === activeTabId}
                      className="document-tab-select"
                      title={tab.path || title}
                      onClick={() => void activateDocumentTab(tab.id)}
                    >
                      {tabDirty && <span className="document-tab-dirty" aria-label="有未保存的更改" />}
                      <span>{title}</span>
                    </button>
                    <button
                      type="button"
                      className="document-tab-close"
                      aria-label={`关闭 ${title}`}
                      title={`关闭 ${title}`}
                      onClick={() => void closeDocumentTab(tab.id)}
                    >
                      <X size={13} strokeWidth={1.8} aria-hidden="true" />
                    </button>
                  </div>
                )
              })}
              <button type="button" className="document-tab-new" aria-label="新建标签页" title="新建文档标签" onClick={newDocument}>
                <span aria-hidden="true">+</span>
              </button>
            </div>
          </div>
          {tabContextMenu && tabContextMenuItems.length > 0 && (
            <ContextMenu
              x={tabContextMenu.x}
              y={tabContextMenu.y}
              items={tabContextMenuItems}
              ariaLabel="标签页操作"
              onClose={() => setTabContextMenu(null)}
            />
          )}
          <div className="editor-scroll">
            <article className={`editor-frame${mode === 'wysiwyg' ? ' mojian-document' : ''}`}>
              <MarkdownEditor
                ref={editorRef}
                markdown={markdown}
                mode={mode}
                workspaceRoot={workspaceRoot}
                documentPath={activePath}
                scrollPositionKey={activePath || null}
                enableTypewriter={typewriterMode}
                focusMode={focusMode}
                preferences={preferences}
                onMarkdownChange={setMarkdown}
                onSourceChange={setMarkdown}
                onCursorChange={setCursor}
                onSelectionChange={setSelectedText}
                onDropImage={handleDropImage}
                onOpenPreview={handleOpenPreview}
                onNavigateLink={handleNavigateLink}
                onHoverLink={handleHoverLink}
                onOpenCodeReference={() => setCodeRefModalOpen(true)}
                onRunCode={handleRunCode}
              />
            </article>
          </div>

          {preferences.showStatusBar && (
            <footer className="status-bar">
              <div className="status-controls">
                <IconButton icon={sidebarOpen ? ChevronLeft : PanelLeft} label={sidebarOpen ? '隐藏侧栏' : '显示侧栏'} onClick={toggleSidebar} active={sidebarOpen} />
                <IconButton icon={Code2} label={mode === 'source' ? '切换到所见即所得' : '切换到源码'} onClick={toggleMode} active={mode === 'source'} />
                <IconButton icon={Focus} label={focusMode ? '退出专注模式 (F8)' : '专注模式 (F8)'} onClick={() => setFocusMode((current) => !current)} active={focusMode} />
                <IconButton icon={AlignCenter} label={typewriterMode ? '关闭打字机模式 (F9)' : '打字机模式 (F9)'} onClick={() => setTypewriterMode((current) => !current)} active={typewriterMode} />
                <IconButton icon={Columns2} label={wideEditor ? '切换标准阅读宽度' : '切换宽屏阅读'} onClick={toggleWideEditor} active={wideEditor} />
                <IconButton icon={History} label="文档版本" onClick={() => setVersionHistoryOpen(true)} disabled={!activePath} />
                <IconButton icon={Settings} label="首选项与设置 (Ctrl+,)" onClick={() => handleOpenSettings('appearance')} />
                <IconButton
                  icon={ArrowUpCircle}
                  label={
                    updateState.status === 'downloaded'
                      ? `新版本 v${updateState.version} 已就绪，点击安装`
                      : updateState.status === 'available'
                        ? `发现新版本 v${updateState.version}，点击查看更新`
                        : updateState.status === 'downloading'
                          ? `正在下载新版本 v${updateState.version} (${updateState.percent ?? 0}%)`
                          : '检查更新'
                  }
                  badge={
                    updateState.status === 'available' ||
                    updateState.status === 'downloading' ||
                    updateState.status === 'downloaded'
                  }
                  active={updateModalOpen}
                  onClick={handleOpenUpdateModal}
                />
              </div>
              <span className="status-spacer" />
              <div className="status-info">
                <div className="word-count-wrap">
                  <button
                    type="button"
                    className={`status-pill-btn${wordCountOpen ? ' is-accent' : ''}`}
                    aria-expanded={wordCountOpen}
                    title="点击查看详细字数统计"
                    onClick={() => setWordCountOpen((current) => !current)}
                  >
                    {selectionStats
                      ? `已选 ${selectionStats.words.toLocaleString()} 词 / 共 ${stats.words.toLocaleString()} 词`
                      : `${stats.words.toLocaleString()} 词`}
                  </button>
                  {wordCountOpen && (
                    <div className="word-count-popover" role="dialog" aria-label="文档统计">
                      {selectionStats && (
                        <div className="word-count-row"><span>已选</span><strong>{selectionStats.words.toLocaleString()} 词 · {selectionStats.characters.toLocaleString()} 字符</strong></div>
                      )}
                      <div className="word-count-row"><span>词数</span><strong>{stats.words.toLocaleString()}</strong></div>
                      <div className="word-count-row"><span>字符数</span><strong>{stats.characters.toLocaleString()}</strong></div>
                      <div className="word-count-row"><span>行数</span><strong>{lineCount.toLocaleString()}</strong></div>
                      <div className="word-count-row"><span>段落数</span><strong>{paragraphCount.toLocaleString()}</strong></div>
                      <div className="word-count-row"><span>预计阅读</span><strong>约 {readingMinutes} 分钟</strong></div>
                    </div>
                  )}
                </div>
                <span>第 {cursor.line} 行，第 {cursor.column} 列</span>
                {Math.round(zoom * 100) !== 100 && (
                  <button
                    type="button"
                    className="status-pill-btn is-accent"
                    title="点击恢复 100% 缩放"
                    onClick={() => setZoom(1)}
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                )}
                {activePath && <span className={`autosave-status is-${autoSaveStatus}`} role="status">{autoSaveStatus === 'pending' ? '等待自动保存' : autoSaveStatus === 'saving' ? '正在保存…' : autoSaveStatus === 'error' ? '自动保存失败' : '已保存'}</span>}
              </div>
            </footer>
          )}
        </section>

        {previewDrawer && (
          <FilePreviewDrawer
            document={previewDrawer}
            onClose={() => setPreviewDrawer(null)}
            onNotice={showNotice}
            onCiteLines={handleCiteLinesFromDrawer}
          />
        )}
      </div>

      {searchOpen && (
        <div className={`search-panel${replaceOpen ? ' is-replace-open' : ''}`} role="search" aria-label="查找与替换">
          <div className="search-find-row">
            <Search size={16} strokeWidth={1.8} aria-hidden="true" />
            <input
              ref={searchInputRef}
              autoFocus
              value={searchQuery}
              aria-label="查找文本"
              placeholder="查找当前文档…"
              onChange={(event) => {
                setSearchQuery(event.target.value)
                setSearchPosition(null)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  setSearchOpen(false)
                  return
                }
                if (event.key === 'Enter') {
                  event.preventDefault()
                  handleFind(event.shiftKey)
                }
              }}
            />
            <span className="search-count" role="status">
              {searchQuery ? searchPatternError ? '表达式无效' : searchPosition ? `${searchPosition.index}/${searchPosition.total}` : `${searchMatchCount} 处` : ''}
            </span>
            <button type="button" className="search-panel-control" aria-label="上一个匹配" title="上一个匹配（Shift+Enter）" onClick={() => handleFind(true)}>↑</button>
            <button type="button" className="search-panel-control" aria-label="下一个匹配" title="下一个匹配（Enter）" onClick={() => handleFind(false)}>↓</button>
            <button type="button" className={`search-panel-control${replaceOpen ? ' is-active' : ''}`} aria-expanded={replaceOpen} onClick={() => setReplaceOpen((current) => !current)}>替换</button>
            <button type="button" className="search-panel-control" aria-label="关闭查找" title="关闭" onClick={() => setSearchOpen(false)}>×</button>
          </div>
          <div className="search-options-row" aria-label="查找选项">
            <button type="button" className={`search-option${searchOptions.caseSensitive ? ' is-active' : ''}`} aria-pressed={searchOptions.caseSensitive} onClick={() => { setSearchOptions((current) => ({ ...current, caseSensitive: !current.caseSensitive })); setSearchPosition(null) }}>Aa 区分大小写</button>
            <button type="button" className={`search-option${searchOptions.wholeWord ? ' is-active' : ''}`} aria-pressed={searchOptions.wholeWord} onClick={() => { setSearchOptions((current) => ({ ...current, wholeWord: !current.wholeWord })); setSearchPosition(null) }}>全词</button>
            <button type="button" className={`search-option${searchOptions.useRegex ? ' is-active' : ''}`} aria-pressed={searchOptions.useRegex} onClick={() => { setSearchOptions((current) => ({ ...current, useRegex: !current.useRegex })); setSearchPosition(null) }}>.* 正则</button>
          </div>
          {replaceOpen && (
            <div className="search-replace-row">
              <span aria-hidden="true">替换</span>
              <input
                value={replacementQuery}
                aria-label="替换为"
                placeholder="替换为…"
                onChange={(event) => setReplacementQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    handleReplaceCurrent()
                  }
                }}
              />
              <button type="button" className="search-panel-control" disabled={!searchQuery} onClick={handleReplaceCurrent}>替换</button>
              <button type="button" className="search-panel-control" disabled={!searchQuery} onClick={handleReplaceAll}>全部替换</button>
            </div>
          )}
          {searchPatternError && <div className="search-pattern-error" role="alert">正则表达式无效：{searchPatternError}</div>}
        </div>
      )}

      {shortcutsOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setShortcutsOpen(false)}>
          <section className="shortcuts-dialog" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title" onMouseDown={(event) => event.stopPropagation()}>
            <div className="dialog-heading">
              <div>
                <span className="eyebrow">QUICK REFERENCE</span>
                <h2 id="shortcuts-title">快捷键</h2>
              </div>
              <button type="button" className="dialog-close" aria-label="关闭快捷键" onClick={() => setShortcutsOpen(false)}>×</button>
            </div>
            <div className="shortcut-list">
              {[
                ['保存 / 另存为', 'Ctrl + S / Ctrl + Shift + S'],
                ['快速打开', 'Ctrl + Shift + P'],
                ['偏好设置', 'Ctrl + ,'],
                ['查找 / 替换', 'Ctrl + F / Ctrl + H'],
                ['粘贴为纯文本', 'Ctrl + Shift + V'],
                ['一级至六级标题', 'Ctrl + 1 … 6'],
                ['正文段落', 'Ctrl + 0'],
                ['提升 / 降低标题级别', 'Ctrl + ] / Ctrl + ['],
                ['加粗 / 斜体 / 下划线', 'Ctrl + B / I / U'],
                ['删除线', 'Ctrl + Shift + X / Alt + Shift + 5'],
                ['行内代码', 'Ctrl + Shift + `'],
                ['清除样式', 'Ctrl + \\'],
                ['插入链接 / 图片', 'Ctrl + K / Ctrl + Shift + I'],
                ['插入表格 / 公式块', 'Ctrl + T / Ctrl + Shift + M'],
                ['有序 / 无序 / 任务列表', 'Ctrl + Shift + 7 / 8 / 9'],
                ['引用 / 代码块', 'Ctrl + Shift + Q / K'],
                ['切换源码模式', 'Ctrl + /'],
                ['显示/隐藏侧栏', 'Ctrl + Shift + L'],
                ['大纲 / 文件 / 搜索 / 图片', 'Ctrl + Shift + 1 / 2 / 3 / 4'],
                ['专注模式 / 打字机模式', 'F8 / F9'],
                ['缩放 / 实际大小', 'Ctrl + + / − / Ctrl + Shift + 0'],
                ['打印', 'Ctrl + P'],
              ].map(([label, keys]) => <div className="shortcut-row" key={label}><span>{label}</span><kbd>{keys}</kbd></div>)}
            </div>
          </section>
        </div>
      )}

      {preview && (
        <div
          className="preview-backdrop"
          role="presentation"
          onMouseDown={() => {
            setDownloadMenuOpen(false)
            setPreview(null)
          }}
        >
          <section
            className="preview-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={preview.kind === 'svg' ? preview.title : preview.alt}
            onMouseDown={(event) => {
              event.stopPropagation()
              if (downloadMenuOpen) setDownloadMenuOpen(false)
            }}
          >
            <div className="preview-dialog-header">
              <div className="preview-header-left">
                <span className="preview-title">{preview.kind === 'svg' ? preview.title : preview.alt}</span>
                <span className="preview-type-badge">{preview.kind === 'svg' ? (preview.diagramType ?? '流程图') : '图片'}</span>
              </div>
              <div className="preview-actions">
                <span className="preview-zoom-label" aria-live="polite">{Math.round(previewZoom * 100)}% · Ctrl + 滚轮缩放 / 拖拽平移</span>
                <button type="button" className="preview-zoom-button" aria-label="缩小预览" title="缩小预览 (Ctrl + -)" onClick={() => changePreviewZoom(-0.1)}>−</button>
                <button type="button" className="preview-zoom-button preview-zoom-reset" aria-label="重置预览缩放" title="重置 100%" onClick={() => setPreviewZoom(1)}>100%</button>
                <button type="button" className="preview-zoom-button" aria-label="放大预览" title="放大预览 (Ctrl + +)" onClick={() => changePreviewZoom(0.1)}>＋</button>
                <div className="preview-download-wrapper" onMouseDown={(e) => e.stopPropagation()}>
                  <button
                    type="button"
                    className={`preview-download-button${downloadMenuOpen ? ' is-active' : ''}`}
                    aria-haspopup="true"
                    aria-expanded={downloadMenuOpen}
                    onClick={() => setDownloadMenuOpen((current) => !current)}
                  >
                    下载 ▾
                  </button>
                  {downloadMenuOpen && (
                    <div className="preview-download-dropdown" role="menu">
                      <button
                        type="button"
                        className="preview-download-item"
                        role="menuitem"
                        onClick={() => void handleDownload('png')}
                      >
                        <ImageIcon size={14} aria-hidden="true" /> 下载为 PNG 图片
                      </button>
                      {preview.kind === 'svg' && (
                        <button
                          type="button"
                          className="preview-download-item"
                          role="menuitem"
                          onClick={() => void handleDownload('svg')}
                        >
                          <FileCode2 size={14} aria-hidden="true" /> 下载为 SVG 矢量图
                        </button>
                      )}
                      <button
                        type="button"
                        className="preview-download-item"
                        role="menuitem"
                        onClick={() => void handleDownload('jpeg')}
                      >
                        <Camera size={14} aria-hidden="true" /> 下载为 JPEG 图片
                      </button>
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  className="preview-close"
                  autoFocus
                  aria-label="关闭"
                  onClick={() => {
                    setDownloadMenuOpen(false)
                    setPreview(null)
                  }}
                >
                  关闭
                </button>
              </div>
            </div>
            <div
              ref={previewStageRef}
              className={`preview-stage${preview.kind === 'svg' ? ' is-diagram' : ''}${isPanning ? ' is-panning' : ''}`}
              data-preview-zoom={previewZoom}
              onWheel={zoomPreviewAtPoint}
              onMouseDown={handleStageMouseDown}
              onMouseMove={handleStageMouseMove}
              onMouseUp={handleStageMouseUp}
              onMouseLeave={handleStageMouseUp}
            >
              <div className="preview-zoom-surface" style={{ '--preview-zoom': previewZoom } as CSSProperties}>
                <div
                  className="preview-zoom-content"
                  style={preview.kind === 'svg' ? { zoom: previewZoom } : undefined}
                >
                  {preview.kind === 'image' ? (
                    <img
                      src={preview.src}
                      alt={preview.alt}
                      draggable={false}
                      className="preview-normal-image"
                    />
                  ) : (
                    <div
                      className="preview-diagram-svg"
                      style={
                        preview.width && preview.height
                          ? { width: preview.width, height: preview.height }
                          : undefined
                      }
                      dangerouslySetInnerHTML={{ __html: preview.markup }}
                    />
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      )}

      <SettingsModal
        open={settingsOpen}
        initialTab={settingsTab}
        documentThemeId={documentThemeId}
        onDocumentThemeChange={setDocumentThemeId}
        preferences={preferences}
        onPreferencesChange={handlePreferencesChange}
        onClose={() => setSettingsOpen(false)}
        onSettingsSaved={() => showNotice('设置已保存并生效')}
      />

      <VersionHistoryModal
        open={versionHistoryOpen}
        documentPath={activePath}
        onClose={() => setVersionHistoryOpen(false)}
        onRestore={handleRestoreVersion}
      />

      <UpdateModal
        open={updateModalOpen}
        updateState={updateState}
        onCheckForUpdates={handleCheckForUpdates}
        onDownloadUpdate={handleDownloadUpdate}
        onInstallUpdate={handleInstallUpdate}
        onClose={() => setUpdateModalOpen(false)}
      />

      {(updateState.status === 'available' ||
        updateState.status === 'downloading' ||
        updateState.status === 'downloaded') &&
        !updateBannerDismissed && !updateModalOpen && (
          <div className="update-banner" role="status">
            <span className="update-banner-text">
              {updateState.status === 'available' && `发现新版本 v${updateState.version}`}
              {updateState.status === 'downloading' &&
                `正在下载新版本 v${updateState.version}… ${updateState.percent ?? 0}%`}
              {updateState.status === 'downloaded' && `新版本 v${updateState.version} 已就绪`}
            </span>
            {updateState.status === 'downloaded' ? (
              <button
                type="button"
                className="update-banner-btn is-primary"
                onClick={() => void handleInstallUpdate()}
              >
                立即重启安装
              </button>
            ) : (
              <button
                type="button"
                className="update-banner-btn is-primary"
                onClick={() => setUpdateModalOpen(true)}
              >
                {updateState.status === 'available' ? '查看更新说明' : '查看进度'}
              </button>
            )}
            <button
              type="button"
              className="update-banner-btn"
              aria-label="关闭更新提示"
              onClick={() => setUpdateBannerDismissed(true)}
            >
              稍后
            </button>
          </div>
        )}

      {runnerDialog && (
        <CodeRunnerDialog
          language={runnerDialog.language}
          initialCode={runnerDialog.code}
          workingDirectory={runnerDialog.workingDirectory}
          onClose={() => setRunnerDialog(null)}
          onNotice={showNotice}
        />
      )}

      {quickOpenOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setQuickOpenOpen(false)}>
          <section className="quick-open-dialog" role="dialog" aria-modal="true" aria-label="快速跳转文档" onMouseDown={(e) => e.stopPropagation()}>
            <div className="quick-open-input-row">
              <Search size={15} aria-hidden="true" />
              <input
                autoFocus
                type="search"
                value={quickOpenQuery}
                placeholder="输入文件名或路径快速打开… (Ctrl+Shift+P)"
                onChange={(e) => setQuickOpenQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && quickOpenItems.length > 0) {
                    e.preventDefault()
                    quickOpenItems[0].action()
                    setQuickOpenOpen(false)
                  }
                }}
              />
            </div>
            <div className="quick-open-list">
              {quickOpenItems.length > 0 ? quickOpenItems.map((item) => (
                <button
                  type="button"
                  key={item.key}
                  className="quick-open-item"
                  onClick={() => {
                    item.action()
                    setQuickOpenOpen(false)
                  }}
                >
                  <FileText size={14} aria-hidden="true" />
                  <strong>{item.label}</strong>
                  <span>{item.sub}</span>
                </button>
              )) : (
                <div className="quick-open-empty">未找到匹配的文档</div>
              )}
            </div>
          </section>
        </div>
      )}

      <CodeReferenceModal
        open={codeRefModalOpen}
        workspaceRoot={workspaceRoot}
        activeDocumentPath={activePath}
        onInsertReference={handleInsertCodeReference}
        onClose={() => setCodeRefModalOpen(false)}
      />

      {linkHoverPreview && (
        <div
          className="link-code-preview-popover"
          role="tooltip"
          style={{ left: `${linkHoverPreview.x}px`, top: `${linkHoverPreview.y}px` }}
          onMouseEnter={clearHoverTimers}
          onMouseLeave={scheduleHideHoverPreview}
        >
          <div className="link-code-preview-header">
            <div className="link-code-preview-title">
              <strong>{linkHoverPreview.fileName}</strong>
              <span className="file-preview-badge">{linkHoverPreview.badge}</span>
              <span className="link-code-preview-range">
                {linkHoverPreview.lineRange ? formatLineRangeLabel(linkHoverPreview.lineRange) : '文件开头'}
              </span>
            </div>
            <button
              type="button"
              className="link-code-preview-open"
              onClick={() => {
                const target = linkHoverPreview
                setLinkHoverPreview(null)
                void openPreviewDrawer(target.path, target.lineRange)
              }}
            >
              在右侧打开
            </button>
          </div>
          <div className="link-code-preview-lines">
            {linkHoverPreview.lines.map((lineText, idx) => {
              const lineNo = linkHoverPreview.startNumber + idx
              const isHighlighted = Boolean(
                linkHoverPreview.lineRange &&
                lineNo >= linkHoverPreview.lineRange.startLine &&
                lineNo <= linkHoverPreview.lineRange.endLine,
              )
              return (
                <div
                  key={lineNo}
                  className={`link-code-preview-line${isHighlighted ? ' is-highlighted' : ''}`}
                >
                  <span className="link-code-preview-ln">{lineNo}</span>
                  <span className="link-code-preview-code">{lineText || ' '}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {linkPromptOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setLinkPromptOpen(false)}>
          <form
            className="link-prompt-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="插入链接"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault()
              const trimmed = linkPromptUrl.trim()
              if (trimmed) editorRef.current?.setLink(trimmed)
              setLinkPromptOpen(false)
            }}
          >
            <h3>插入链接</h3>
            <input
              autoFocus
              type="text"
              value={linkPromptUrl}
              placeholder="https://example.com 或相对文件路径（如 src/order.py#L42）"
              onChange={(e) => setLinkPromptUrl(e.target.value)}
            />
            <div className="link-prompt-actions">
              <button type="button" className="settings-modal-btn" onClick={() => setLinkPromptOpen(false)}>取消</button>
              <button type="submit" className="settings-modal-btn is-primary">确定</button>
            </div>
          </form>
        </div>
      )}

      {imagePromptOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setImagePromptOpen(false)}>
          <form
            className="link-prompt-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="插入图片"
            onMouseDown={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault()
              const trimmed = imagePromptUrl.trim()
              if (trimmed) editorRef.current?.insertImage(trimmed, imagePromptAlt.trim() || '图片')
              setImagePromptOpen(false)
            }}
          >
            <h3>插入图片</h3>
            <input
              autoFocus
              type="text"
              value={imagePromptUrl}
              placeholder="图片链接或相对路径（如 https://... 或 ./assets/pic.png）"
              onChange={(e) => setImagePromptUrl(e.target.value)}
            />
            <input
              type="text"
              value={imagePromptAlt}
              placeholder="图片说明文字（可选）"
              onChange={(e) => setImagePromptAlt(e.target.value)}
              style={{ marginTop: '8px' }}
            />
            <div className="link-prompt-actions">
              <button type="button" className="settings-modal-btn" onClick={() => setImagePromptOpen(false)}>取消</button>
              <button type="submit" className="settings-modal-btn is-primary">确定</button>
            </div>
          </form>
        </div>
      )}

      {notice && <div className="notice" role="status" aria-live="polite">{notice}</div>}
    </div>
  )
}
