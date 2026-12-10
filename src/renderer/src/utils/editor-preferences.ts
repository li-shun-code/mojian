export type EditorPreferences = {
  // 外观
  fontSize: number
  editorMaxWidth: number
  showStatusBar: boolean
  autoHideSingleTab: boolean
  showCodeLineNumbers: boolean
  // 编辑器
  indentSize: 2 | 4
  autoPair: boolean
  smartPunctuation: boolean
  showBubbleMenu: boolean
  showSlashMenu: boolean
  // Markdown 扩展语法
  enableInlineMath: boolean
  enableSubSup: boolean
  enableHighlight: boolean
  enableAlerts: boolean
}

export const DEFAULT_EDITOR_PREFERENCES: EditorPreferences = {
  fontSize: 16,
  editorMaxWidth: 860,
  showStatusBar: true,
  autoHideSingleTab: false,
  showCodeLineNumbers: true,
  indentSize: 2,
  autoPair: true,
  smartPunctuation: true,
  showBubbleMenu: true,
  showSlashMenu: true,
  enableInlineMath: true,
  enableSubSup: true,
  enableHighlight: true,
  enableAlerts: true,
}

const STORAGE_KEY = 'mojian-editor-preferences'

export function loadEditorPreferences(): EditorPreferences {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return { ...DEFAULT_EDITOR_PREFERENCES }
    const parsed = JSON.parse(raw) as Partial<EditorPreferences>
    return {
      ...DEFAULT_EDITOR_PREFERENCES,
      ...parsed,
      fontSize: clampNumber(parsed.fontSize, 12, 24, DEFAULT_EDITOR_PREFERENCES.fontSize),
      editorMaxWidth: clampNumber(parsed.editorMaxWidth, 640, 1400, DEFAULT_EDITOR_PREFERENCES.editorMaxWidth),
      indentSize: parsed.indentSize === 4 ? 4 : 2,
    }
  } catch {
    return { ...DEFAULT_EDITOR_PREFERENCES }
  }
}

export function saveEditorPreferences(preferences: EditorPreferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // ignore storage errors
  }
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return fallback
  return Math.max(min, Math.min(max, Math.round(num)))
}
