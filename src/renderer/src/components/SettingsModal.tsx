import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Eye,
  FileCode2,
  Info,
  Loader2,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Sliders,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import type { AppSettings, ExecutionRequest, RunnerDefinition, UpdateState } from '@shared/types'
import { DocumentThemesTab } from '@renderer/components/DocumentThemesTab'
import { ReleaseNotesView } from '@renderer/components/ReleaseNotesView'
import { DEFAULT_EDITOR_PREFERENCES, type EditorPreferences } from '@renderer/utils/editor-preferences'

export type SettingsTab = 'appearance' | 'editor' | 'markdown' | 'theme' | 'runners' | 'about'

const UPDATE_STATUS_TEXT: Record<UpdateState['status'], string> = {
  idle: '',
  checking: '正在检查更新…',
  available: '',
  'not-available': '当前已是最新版本',
  downloading: '',
  downloaded: '',
  error: '',
  unsupported: '当前环境不支持在线升级（需 Windows / macOS 安装版）',
}

export type SettingsModalProps = {
  open: boolean
  initialTab?: SettingsTab
  documentThemeId: string
  onDocumentThemeChange: (themeId: string) => void
  preferences?: EditorPreferences
  onPreferencesChange?: (next: EditorPreferences) => void
  onClose: () => void
  onSettingsSaved?: (settings: AppSettings) => void
}

const DEFAULT_RUNNER_KEYS = [
  'python',
  'javascript',
  'typescript',
  'powershell',
  'bash',
  'go',
  'rust',
  'java',
]

const DEFAULT_TEST_SNIPPETS: Record<string, string> = {
  python: 'print("Hello from Python")',
  javascript: 'console.log("Hello from JS")',
  typescript: 'console.log("Hello from TypeScript")',
  powershell: 'Write-Output "Hello from PowerShell"',
  bash: 'echo "Hello from Bash"',
  go: 'package main\nimport "fmt"\nfunc main() {\n\tfmt.Println("Hello from Go")\n}',
  rust: 'fn main() {\n    println!("Hello from Rust");\n}',
  java: 'public class Main {\n    public static void main(String[] args) {\n        System.out.println("Hello from Java");\n    }\n}',
}

const RUNNER_TO_COMMAND: Record<string, string> = {
  python: 'python',
  javascript: 'node',
  typescript: 'tsx',
  powershell: 'powershell',
  bash: 'bash',
  go: 'go',
  rust: 'rustc',
  java: 'java',
}

function getDetectedStatus(
  runner: RunnerDefinition,
  envs: Record<string, { available: boolean; path?: string; version?: string }>
) {
  const idKey = runner.id.toLowerCase()
  const langKey = runner.language.toLowerCase()
  const cmd = RUNNER_TO_COMMAND[idKey] || RUNNER_TO_COMMAND[langKey] || idKey
  const env = envs[idKey] || envs[langKey] || envs[cmd]

  if (env?.available) {
    const versionPart = env.version ? ` (${env.version})` : ''
    const pathPart = env.path || cmd
    return {
      available: true,
      label: `✅ 已就绪: ${pathPart}${versionPart}`,
      title: env.path,
    }
  }

  if (runner.detectedPath) {
    const versionPart = runner.detectedVersion ? ` (${runner.detectedVersion})` : ''
    return {
      available: true,
      label: `✅ 已就绪: ${runner.detectedPath}${versionPart}`,
      title: runner.detectedPath,
    }
  }

  return {
    available: false,
    label: '⚠️ 未检测到执行器',
    title: '未在系统 PATH 中检测到对应的执行命令，请确保已安装该环境。',
  }
}

export function SettingsModal({
  open,
  initialTab = 'appearance',
  documentThemeId,
  onDocumentThemeChange,
  preferences = DEFAULT_EDITOR_PREFERENCES,
  onPreferencesChange,
  onClose,
  onSettingsSaved,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>(initialTab)
  const updatePref = <K extends keyof EditorPreferences>(key: K, value: EditorPreferences[K]) => {
    onPreferencesChange?.({ ...preferences, [key]: value })
  }

  // Runner states
  const [runners, setRunners] = useState<Record<string, RunnerDefinition>>({})
  const [detectedEnvs, setDetectedEnvs] = useState<
    Record<string, { available: boolean; path?: string; version?: string }>
  >({})
  const [isDetecting, setIsDetecting] = useState(false)
  const [testingRunners, setTestingRunners] = useState<Record<string, boolean>>({})
  const [runnerTestResults, setRunnerTestResults] = useState<
    Record<string, { success: boolean; output: string; durationMs: number }>
  >({})

  // Add custom runner states
  const [showAddForm, setShowAddForm] = useState(false)
  const [newLangId, setNewLangId] = useState('')
  const [newName, setNewName] = useState('')
  const [newExt, setNewExt] = useState('')
  const [newTemplate, setNewTemplate] = useState('')
  const [addError, setAddError] = useState('')

  // Save / General modal states
  const [isSaving, setIsSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState('')
  const saveTimerRef = useRef<number | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  const handleDetectEnvironments = useCallback(async (force = false) => {
    setIsDetecting(true)
    try {
      const envs = await window.desktop.detectEnvironments(force)
      setDetectedEnvs(envs)
    } catch (err) {
      console.error('Failed to detect environments:', err)
    } finally {
      setIsDetecting(false)
    }
  }, [])

  // 在线升级：进入设置弹窗时同步一次状态，并持续订阅后续变化
  const [updateState, setUpdateState] = useState<UpdateState>({ status: 'idle' })
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false)

  useEffect(() => {
    if (!open) return
    void window.desktop.getUpdateState().then(setUpdateState).catch(() => undefined)
    return window.desktop.onUpdateState(setUpdateState)
  }, [open])

  const handleCheckUpdate = useCallback(async () => {
    setIsCheckingUpdate(true)
    try {
      setUpdateState(await window.desktop.checkForUpdates())
    } finally {
      setIsCheckingUpdate(false)
    }
  }, [])

  const handleDownloadUpdate = useCallback(() => {
    void window.desktop.downloadUpdate().then(setUpdateState).catch(() => undefined)
  }, [])

  const handleInstallUpdate = useCallback(() => {
    void window.desktop.installUpdate()
  }, [])

  useEffect(() => {
    if (!open) return

    setActiveTab(initialTab)
    setSaveStatus('')
    setShowAddForm(false)

    void (async () => {
      try {
        const settings = await window.desktop.getSettings()
        if (settings?.runners) {
          setRunners(settings.runners)
        }
      } catch (err) {
        console.error('Failed to load settings:', err)
      }

      // 异步在后台复用缓存或无阻塞检测，确保弹窗立即秒开
      void handleDetectEnvironments(false)
    })()
  }, [open, initialTab, handleDetectEnvironments])

  useEffect(() => {
    if (!open) return

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
    }
  }, [])

  if (!open) return null

  const handleToggleRunner = (runnerKey: string, enabled: boolean) => {
    setRunners((prev) => ({
      ...prev,
      [runnerKey]: {
        ...prev[runnerKey],
        enabled,
      },
    }))
  }

  const handleUpdateTemplate = (runnerKey: string, commandTemplate: string) => {
    setRunners((prev) => ({
      ...prev,
      [runnerKey]: {
        ...prev[runnerKey],
        commandTemplate,
      },
    }))
  }

  const handleDeleteRunner = (runnerKey: string) => {
    setRunners((prev) => {
      const next = { ...prev }
      delete next[runnerKey]
      return next
    })
    setRunnerTestResults((prev) => {
      const next = { ...prev }
      delete next[runnerKey]
      return next
    })
  }

  const handleTestRunner = async (runnerKey: string) => {
    const runner = runners[runnerKey]
    if (!runner) return

    setTestingRunners((prev) => ({ ...prev, [runnerKey]: true }))

    const snippet =
      DEFAULT_TEST_SNIPPETS[runner.id.toLowerCase()] ||
      DEFAULT_TEST_SNIPPETS[runner.language.toLowerCase()] ||
      (runner.extension === '.sh' || runner.language.includes('sh')
        ? 'echo "Hello from runner"'
        : 'print("Hello from runner")')

    const request: ExecutionRequest = {
      executionId: `test-${runnerKey}-${Date.now()}`,
      language: runner.language || runner.id,
      code: snippet,
    }

    try {
      const result = await window.desktop.executeCode(request)
      const success = result.exitCode === 0 && !result.error && !result.timedOut
      const output = success
        ? result.stdout.trim() || '执行成功 (无标准输出)'
        : result.stderr.trim() ||
          result.error ||
          (result.timedOut ? '执行超时 (15s)' : `异常退出 (code: ${result.exitCode})`)

      setRunnerTestResults((prev) => ({
        ...prev,
        [runnerKey]: {
          success,
          output,
          durationMs: result.durationMs,
        },
      }))
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setRunnerTestResults((prev) => ({
        ...prev,
        [runnerKey]: {
          success: false,
          output: `调用失败: ${msg}`,
          durationMs: 0,
        },
      }))
    } finally {
      setTestingRunners((prev) => ({ ...prev, [runnerKey]: false }))
    }
  }

  const handleAddCustomRunner = (e: React.FormEvent) => {
    e.preventDefault()
    const id = newLangId.trim().toLowerCase()
    const name = newName.trim()
    const template = newTemplate.trim()
    let ext = newExt.trim()

    if (!id) {
      setAddError('请输入语言标识符（如 ruby, php, kotlin）')
      return
    }
    if (!name) {
      setAddError('请输入显示名称')
      return
    }
    if (!template) {
      setAddError('请输入执行命令模板（如 ruby "{file}"）')
      return
    }

    if (ext && !ext.startsWith('.')) {
      ext = `.${ext}`
    }

    setRunners((prev) => ({
      ...prev,
      [id]: {
        id,
        name,
        language: id,
        extension: ext,
        commandTemplate: template,
        enabled: true,
      },
    }))

    setNewLangId('')
    setNewName('')
    setNewExt('')
    setNewTemplate('')
    setAddError('')
    setShowAddForm(false)
  }

  const handleSaveSettings = async () => {
    setIsSaving(true)
    setSaveStatus('')
    try {
      const updated = await window.desktop.updateSettings({
        runners,
      })

      setSaveStatus('设置已成功保存！')
      onSettingsSaved?.(updated)
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null
        onClose()
      }, 400)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setSaveStatus(`保存失败: ${msg}`)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div
      className="settings-modal-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        ref={cardRef}
        className="settings-modal-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        tabIndex={-1}
        onKeyDown={(e) => {
          if (e.key !== 'Tab' || !cardRef.current) return
          const focusables = cardRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
          if (focusables.length === 0) return
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault()
            last.focus()
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault()
            first.focus()
          }
        }}
      >
        <div className="settings-modal-header">
          <div className="settings-modal-title" id="settings-modal-title">
            <Settings size={18} strokeWidth={2} aria-hidden="true" />
            <span>设置</span>
          </div>
          <button
            type="button"
            className="settings-modal-close"
            onClick={onClose}
            aria-label="关闭设置"
          >
            <X size={18} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>

        <div className="settings-modal-workspace">
          <div className="settings-modal-tabs" role="tablist" aria-orientation="vertical">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'appearance'}
              className={`settings-modal-tab${activeTab === 'appearance' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('appearance')}
            >
              <Eye size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>外观</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'editor'}
              className={`settings-modal-tab${activeTab === 'editor' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('editor')}
            >
              <Sliders size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>编辑器</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'markdown'}
              className={`settings-modal-tab${activeTab === 'markdown' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('markdown')}
            >
              <FileCode2 size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>Markdown</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'theme'}
              className={`settings-modal-tab${activeTab === 'theme' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('theme')}
            >
              <Palette size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>主题</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'runners'}
              className={`settings-modal-tab${activeTab === 'runners' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('runners')}
            >
              <Terminal size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>代码执行器</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'about'}
              className={`settings-modal-tab${activeTab === 'about' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('about')}
            >
              <Info size={16} strokeWidth={1.8} aria-hidden="true" />
              <span>关于与更新</span>
            </button>
          </div>

          <div className="settings-modal-body">
          {activeTab === 'appearance' && (
            <div className="settings-pref-tab">
              <p className="settings-section-desc">自定义阅读排版、字号、画布宽度与界面元素的显示方式。</p>
              <div className="settings-pref-group">
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>正文字号</strong>
                    <span>调整编辑器默认字体大小（12px – 24px）</span>
                  </div>
                  <div className="settings-pref-range">
                    <input
                      type="range"
                      min={12}
                      max={24}
                      step={1}
                      value={preferences.fontSize}
                      onChange={(e) => updatePref('fontSize', Number(e.target.value))}
                    />
                    <span className="settings-pref-value">{preferences.fontSize}px</span>
                  </div>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>写作区最大宽度</strong>
                    <span>标准模式下正文栏的最大显示宽度（640px – 1400px）</span>
                  </div>
                  <div className="settings-pref-range">
                    <input
                      type="range"
                      min={640}
                      max={1400}
                      step={20}
                      value={preferences.editorMaxWidth}
                      onChange={(e) => updatePref('editorMaxWidth', Number(e.target.value))}
                    />
                    <span className="settings-pref-value">{preferences.editorMaxWidth}px</span>
                  </div>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>显示底部状态栏</strong>
                    <span>展示字数统计、光标位置与快捷模式开关</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.showStatusBar}
                      onChange={(e) => updatePref('showStatusBar', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>仅单个文档时自动隐藏标签栏</strong>
                    <span>保持极简单窗口视觉，打开多文档时自动显示</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.autoHideSingleTab}
                      onChange={(e) => updatePref('autoHideSingleTab', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>代码块显示行号</strong>
                    <span>在所见即所得模式的代码块左侧显示行号</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.showCodeLineNumbers}
                      onChange={(e) => updatePref('showCodeLineNumbers', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'editor' && (
            <div className="settings-pref-tab">
              <p className="settings-section-desc">配置源码模式缩进、配对补全以及辅助编辑工具栏。</p>
              <div className="settings-pref-group">
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>默认缩进空格数</strong>
                    <span>控制源码模式和列表缩进的空格宽度</span>
                  </div>
                  <div className="settings-pref-segmented">
                    <button
                      type="button"
                      className={preferences.indentSize === 2 ? 'is-active' : ''}
                      onClick={() => updatePref('indentSize', 2)}
                    >
                      2 空格
                    </button>
                    <button
                      type="button"
                      className={preferences.indentSize === 4 ? 'is-active' : ''}
                      onClick={() => updatePref('indentSize', 4)}
                    >
                      4 空格
                    </button>
                  </div>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>自动配对括号与引号</strong>
                    <span>源码模式下输入括号或引号时自动补全闭合字符</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.autoPair}
                      onChange={(e) => updatePref('autoPair', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>智能标点转换</strong>
                    <span>自动优化破折号、省略号与弯引号排版</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.smartPunctuation}
                      onChange={(e) => updatePref('smartPunctuation', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>选中文本浮动格式菜单</strong>
                    <span>划选文字时显示快捷加粗、斜体、下划线、高亮与链接栏</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.showBubbleMenu}
                      onChange={(e) => updatePref('showBubbleMenu', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>斜杠命令菜单（/）</strong>
                    <span>行首输入 / 快速插入标题、表格、公式、流程图与目录</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.showSlashMenu}
                      onChange={(e) => updatePref('showSlashMenu', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'markdown' && (
            <div className="settings-pref-tab">
              <p className="settings-section-desc">启用或关闭 Markdown 扩展语法特性。</p>
              <div className="settings-pref-group">
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>行内数学公式（$...$）与块级公式（$$...$$）</strong>
                    <span>使用 KaTeX 实时渲染数学公式，点击即可弹出源码编辑器</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.enableInlineMath}
                      onChange={(e) => updatePref('enableInlineMath', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>上下标语法（^上标^ / ~下标~）</strong>
                    <span>支持化学式（H~2~O）与幂次（X^2^）的扩展语法</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.enableSubSup}
                      onChange={(e) => updatePref('enableSubSup', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>高亮标记（==高亮==）</strong>
                    <span>支持使用双等号对关键内容进行荧光高亮</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.enableHighlight}
                      onChange={(e) => updatePref('enableHighlight', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
                <div className="settings-pref-row">
                  <div className="settings-pref-info">
                    <strong>GitHub 提示块（[!NOTE] / [!TIP] / [!WARNING]）</strong>
                    <span>自动将特定语法的引用块渲染为带图标和语义色条的提示卡片</span>
                  </div>
                  <label className="settings-switch">
                    <input
                      type="checkbox"
                      checked={preferences.enableAlerts}
                      onChange={(e) => updatePref('enableAlerts', e.target.checked)}
                    />
                    <span className="settings-switch-slider" />
                  </label>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'runners' && (
            <div className="settings-runners-tab">
              <div className="settings-runners-toolbar">
                <p className="settings-section-desc">
                  支持直接在 Markdown 编辑器中运行代码块。系统会自动检测已安装的语言运行环境。
                </p>
                <div className="settings-runners-toolbar-actions">
                  <button
                    type="button"
                    className="settings-modal-btn settings-detect-btn"
                    onClick={() => void handleDetectEnvironments(true)}
                    disabled={isDetecting}
                  >
                    <RefreshCw
                      size={14}
                      className={isDetecting ? 'settings-spin' : ''}
                      aria-hidden="true"
                    />
                    <span>{isDetecting ? '正在检测环境…' : '从系统 PATH 自动检测'}</span>
                  </button>
                  <button
                    type="button"
                    className="settings-modal-btn settings-add-btn"
                    onClick={() => setShowAddForm((v) => !v)}
                  >
                    <Plus size={14} aria-hidden="true" />
                    <span>添加自定义执行器</span>
                  </button>
                </div>
              </div>

              {showAddForm && (
                <form className="settings-add-runner-form" onSubmit={handleAddCustomRunner}>
                  <div className="settings-add-runner-title">添加自定义执行器</div>
                  {addError && <div className="settings-form-error">{addError}</div>}
                  <div className="settings-form-grid">
                    <label>
                      <span>语言标识 (ID) *</span>
                      <input
                        type="text"
                        placeholder="例如 ruby, php, kotlin"
                        value={newLangId}
                        onChange={(e) => setNewLangId(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      <span>显示名称 *</span>
                      <input
                        type="text"
                        placeholder="例如 Ruby, Kotlin"
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        required
                      />
                    </label>
                    <label>
                      <span>文件扩展名</span>
                      <input
                        type="text"
                        placeholder=".rb, .php (可选)"
                        value={newExt}
                        onChange={(e) => setNewExt(e.target.value)}
                      />
                    </label>
                    <label>
                      <span>执行命令模板 *</span>
                      <input
                        type="text"
                        placeholder='例如 ruby "{file}"'
                        value={newTemplate}
                        onChange={(e) => setNewTemplate(e.target.value)}
                        required
                      />
                    </label>
                  </div>
                  <p className="settings-hint">
                    可用变量：<code>&#123;file&#125;</code> 源码文件路径，<code>&#123;dir&#125;</code>{' '}
                    工作目录，<code>&#123;bin&#125;</code> 编译产物路径
                  </p>
                  <div className="settings-form-actions">
                    <button type="submit" className="settings-modal-btn is-primary">
                      添加
                    </button>
                    <button
                      type="button"
                      className="settings-modal-btn"
                      onClick={() => setShowAddForm(false)}
                    >
                      取消
                    </button>
                  </div>
                </form>
              )}

              <div className="settings-runners-list">
                {Object.entries(runners).map(([runnerKey, runner]) => {
                  const status = getDetectedStatus(runner, detectedEnvs)
                  const isTesting = Boolean(testingRunners[runnerKey])
                  const testResult = runnerTestResults[runnerKey]
                  const isDefaultRunner = DEFAULT_RUNNER_KEYS.includes(runnerKey)

                  return (
                    <div
                      key={runnerKey}
                      className={`settings-runner-card${!runner.enabled ? ' is-disabled' : ''}`}
                    >
                      <div className="settings-runner-header">
                        <div className="settings-runner-info">
                          <div className="settings-runner-title-line">
                            <strong className="settings-runner-name">{runner.name}</strong>
                            <span className="settings-runner-lang-tag">
                              {runner.language} {runner.extension ? `(${runner.extension})` : ''}
                            </span>
                          </div>
                          <span
                            className={`settings-runner-badge ${status.available ? 'is-ready' : 'is-missing'}`}
                            title={status.title}
                          >
                            {status.label}
                          </span>
                        </div>
                        <div className="settings-runner-controls">
                          <label
                            className="settings-switch"
                            title={runner.enabled ? '已启用执行器' : '已停用执行器'}
                          >
                            <input
                              type="checkbox"
                              checked={runner.enabled}
                              onChange={(e) => handleToggleRunner(runnerKey, e.target.checked)}
                            />
                            <span className="settings-switch-slider" />
                          </label>
                        </div>
                      </div>

                      <div className="settings-runner-template-row">
                        <label className="settings-template-label">
                          <span>命令模板:</span>
                          <input
                            type="text"
                            className="settings-template-input"
                            value={runner.commandTemplate}
                            onChange={(e) => handleUpdateTemplate(runnerKey, e.target.value)}
                            placeholder='例如 python -u "{file}"'
                            spellCheck={false}
                          />
                        </label>
                      </div>

                      <div className="settings-runner-actions">
                        <div className="settings-runner-action-buttons">
                          <button
                            type="button"
                            className="settings-test-run-btn"
                            onClick={() => void handleTestRunner(runnerKey)}
                            disabled={isTesting}
                            title="使用内置示例测试执行器配置"
                          >
                            {isTesting ? (
                              <Loader2 size={13} className="settings-spin" aria-hidden="true" />
                            ) : (
                              <Play size={13} aria-hidden="true" />
                            )}
                            <span>{isTesting ? '正在测试…' : '测试运行'}</span>
                          </button>
                          {!isDefaultRunner && (
                            <button
                              type="button"
                              className="settings-delete-runner-btn"
                              onClick={() => handleDeleteRunner(runnerKey)}
                              title="删除此自定义执行器"
                            >
                              <Trash2 size={13} aria-hidden="true" />
                              <span>删除</span>
                            </button>
                          )}
                        </div>

                        {testResult && (
                          <div
                            className={`settings-runner-test-output ${testResult.success ? 'is-success' : 'is-error'}`}
                          >
                            <span className="settings-test-indicator">
                              {testResult.success ? (
                                <Check size={13} strokeWidth={2.5} aria-hidden="true" />
                              ) : (
                                <AlertTriangle size={13} strokeWidth={2.5} aria-hidden="true" />
                              )}
                            </span>
                            <span className="settings-test-meta">
                              {testResult.success
                                ? `执行成功 (${testResult.durationMs}ms): `
                                : `执行失败 (${testResult.durationMs}ms): `}
                            </span>
                            <span className="settings-test-text" title={testResult.output}>
                              {testResult.output}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {activeTab === 'theme' && (
            <DocumentThemesTab
              selectedThemeId={documentThemeId}
              onSelectTheme={onDocumentThemeChange}
            />
          )}

          {activeTab === 'about' && (
            <div className="settings-about-tab">
              <p className="settings-section-desc">
                应用启动时会自动检查新版本。新版本会从 GitHub Releases 下载，下载完成后由你确认重启安装，不会打断当前编辑。
              </p>
              <div className="settings-runners-toolbar-actions">
                <button
                  type="button"
                  className="settings-modal-btn settings-detect-btn"
                  onClick={() => void handleCheckUpdate()}
                  disabled={isCheckingUpdate || updateState.status === 'downloading'}
                >
                  <RefreshCw
                    size={14}
                    className={isCheckingUpdate || updateState.status === 'checking' ? 'settings-spin' : ''}
                    aria-hidden="true"
                  />
                  <span>
                    {isCheckingUpdate || updateState.status === 'checking' ? '正在检查更新…' : '检查更新'}
                  </span>
                </button>
                {updateState.status === 'available' && (
                  <button
                    type="button"
                    className="settings-modal-btn is-primary"
                    onClick={handleDownloadUpdate}
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>立即更新 v{updateState.version}</span>
                  </button>
                )}
                {updateState.status === 'downloaded' && (
                  <button
                    type="button"
                    className="settings-modal-btn is-primary"
                    onClick={handleInstallUpdate}
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>立即重启安装 v{updateState.version}</span>
                  </button>
                )}
              </div>
              {UPDATE_STATUS_TEXT[updateState.status] && (
                <div className="settings-ai-test-result is-success">
                  <Info size={15} strokeWidth={2} aria-hidden="true" />
                  <span>{UPDATE_STATUS_TEXT[updateState.status]}</span>
                </div>
              )}
              {updateState.status === 'available' && (
                <div className="settings-ai-test-result is-success">
                  <CheckCircle2 size={15} strokeWidth={2} aria-hidden="true" />
                  <span>发现新版本 v{updateState.version}，确认后开始下载</span>
                </div>
              )}
              {updateState.status === 'downloading' && (
                <div className="settings-about-progress">
                  <div className="settings-about-progress-text">
                    正在下载新版本 v{updateState.version}… {updateState.percent ?? 0}%
                  </div>
                  <div className="settings-about-progress-bar">
                    <div
                      className="settings-about-progress-fill"
                      style={{ width: `${updateState.percent ?? 0}%` }}
                      role="progressbar"
                      aria-valuenow={updateState.percent ?? 0}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    />
                  </div>
                </div>
              )}
              {updateState.status === 'downloaded' && (
                <div className="settings-ai-test-result is-success">
                  <CheckCircle2 size={15} strokeWidth={2} aria-hidden="true" />
                  <span>新版本 v{updateState.version} 已下载完成，可重启安装</span>
                </div>
              )}
              {(updateState.status === 'available' ||
                updateState.status === 'downloading' ||
                updateState.status === 'downloaded') && (
                <section className="update-notes-box" aria-label="更新说明">
                  <div className="update-notes-header">
                    <strong>v{updateState.version} 更新说明</strong>
                  </div>
                  <ReleaseNotesView notes={updateState.notes} releaseUrl={updateState.releaseUrl} />
                </section>
              )}
              {updateState.status === 'error' && (
                <div className="settings-ai-test-result is-error">
                  <AlertTriangle size={15} strokeWidth={2} aria-hidden="true" />
                  <span>{updateState.error}</span>
                  <button
                    type="button"
                    className="settings-text-btn"
                    style={{ marginLeft: 'auto', color: 'var(--accent)', fontWeight: 600 }}
                    onClick={() => void window.desktop.openExternal('https://github.com/li-shun-code/mojian/releases/latest')}
                  >
                    前往 GitHub Releases
                  </button>
                </div>
              )}
            </div>
          )}
          </div>
        </div>

        <div className="settings-modal-footer">
          <div className="settings-modal-status">
            {activeTab === 'theme' || activeTab === 'appearance' || activeTab === 'editor' || activeTab === 'markdown'
              ? <span className="settings-save-status">修改会立即应用并自动保存。</span>
              : activeTab === 'runners' && saveStatus && <span className="settings-save-status">{saveStatus}</span>}
          </div>
          <div className="settings-modal-footer-actions">
            {activeTab !== 'runners' ? (
              <button type="button" className="settings-modal-btn is-primary" onClick={onClose}>
                完成
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="settings-modal-btn"
                  onClick={onClose}
                  disabled={isSaving}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="settings-modal-btn is-primary"
                  onClick={() => void handleSaveSettings()}
                  disabled={isSaving}
                >
                  {isSaving ? '正在保存…' : '保存设置'}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
