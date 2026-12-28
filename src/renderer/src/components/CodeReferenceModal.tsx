import { useEffect, useMemo, useState } from 'react'
import { FileCode2, Search, X } from 'lucide-react'
import {
  classifyDocumentKind,
  formatLineRangeLabel,
  formatLineRangeTag,
  getFileName,
  getPreviewBadgeLabel,
  shouldReadTextContent,
  toRelativeReferencePath,
  type LineRange,
} from '@shared/document-kind'
import type { WorkspaceFileEntry } from '@shared/types'
import { SourceCodeEditor } from '@renderer/components/SourceCodeEditor'

type CodeReferenceModalProps = {
  open: boolean
  workspaceRoot: string
  activeDocumentPath: string
  onInsertReference: (label: string, href: string) => void
  onClose: () => void
}

const NOOP = () => undefined

export function CodeReferenceModal({
  open,
  workspaceRoot,
  activeDocumentPath,
  onInsertReference,
  onClose,
}: CodeReferenceModalProps) {
  const [files, setFiles] = useState<WorkspaceFileEntry[]>([])
  const [filesLoading, setFilesLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [selectedPath, setSelectedPath] = useState('')
  const [fileContent, setFileContent] = useState('')
  const [contentLoading, setContentLoading] = useState(false)
  const [contentError, setContentError] = useState('')
  const [startLine, setStartLine] = useState(1)
  const [endLine, setEndLine] = useState(1)
  const [customLabel, setCustomLabel] = useState('')

  const effectiveRoot = workspaceRoot || (activeDocumentPath ? activeDocumentPath.replace(/[\\/][^\\/]+$/, '') : '')
  const activeBaseDir = activeDocumentPath ? activeDocumentPath.replace(/[\\/][^\\/]+$/, '') : effectiveRoot

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setCustomLabel('')
    setStartLine(1)
    setEndLine(1)
    if (!effectiveRoot) {
      setFiles([])
      setSelectedPath('')
      return
    }
    let cancelled = false
    setFilesLoading(true)
    void window.desktop.listWorkspaceFiles(effectiveRoot)
      .then((entries) => {
        if (cancelled) return
        const readable = entries.filter((entry) => {
          const kind = classifyDocumentKind(entry.path)
          return shouldReadTextContent(kind, entry.path) && entry.path !== activeDocumentPath
        })
        readable.sort((a, b) => {
          const aCode = classifyDocumentKind(a.path) === 'code' ? 0 : 1
          const bCode = classifyDocumentKind(b.path) === 'code' ? 0 : 1
          if (aCode !== bCode) return aCode - bCode
          return a.relativePath.localeCompare(b.relativePath)
        })
        setFiles(readable)
        setSelectedPath((prev) => (prev && readable.some((item) => item.path === prev) ? prev : (readable[0]?.path ?? '')))
      })
      .catch(() => {
        if (!cancelled) setFiles([])
      })
      .finally(() => {
        if (!cancelled) setFilesLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, effectiveRoot, activeDocumentPath])

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return files
    return files.filter(
      (file) => file.relativePath.toLowerCase().includes(q) || file.name.toLowerCase().includes(q),
    )
  }, [files, query])

  useEffect(() => {
    if (!open) return
    if (filteredFiles.length > 0 && !filteredFiles.some((item) => item.path === selectedPath)) {
      setSelectedPath(filteredFiles[0].path)
    }
  }, [filteredFiles, open, selectedPath])

  useEffect(() => {
    if (!open || !selectedPath) {
      setFileContent('')
      setContentError('')
      return
    }
    let cancelled = false
    setContentLoading(true)
    setContentError('')
    setStartLine(1)
    setEndLine(1)
    void window.desktop.readMarkdown(selectedPath)
      .then((text) => {
        if (cancelled) return
        setFileContent(text)
      })
      .catch((error) => {
        if (cancelled) return
        setFileContent('')
        setContentError(error instanceof Error ? error.message : '读取文件失败')
      })
      .finally(() => {
        if (!cancelled) setContentLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, selectedPath])

  if (!open) return null

  const totalLines = fileContent ? fileContent.split(/\r?\n/).length : 1
  const safeStart = Math.max(1, Math.min(startLine, totalLines))
  const safeEnd = Math.max(safeStart, Math.min(endLine, totalLines))
  const selectedRange: LineRange = { startLine: safeStart, endLine: safeEnd }
  const lineTag = formatLineRangeTag(selectedRange)
  const fileName = selectedPath ? getFileName(selectedPath) : ''
  const relPath = selectedPath ? toRelativeReferencePath(activeBaseDir, selectedPath) : ''
  const hrefPreview = relPath ? `${relPath}#${lineTag}` : ''
  const defaultLabel = fileName ? `${fileName}#${lineTag}` : ''

  const handleConfirm = () => {
    if (!hrefPreview) return
    onInsertReference(customLabel.trim() || defaultLabel, hrefPreview)
    onClose()
  }

  return (
    <div className="settings-modal-overlay" role="presentation" onClick={onClose}>
      <div
        className="settings-modal-card code-ref-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="引用文件与代码行"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="settings-modal-header">
          <div className="settings-modal-title">
            <FileCode2 size={18} strokeWidth={2} />
            <span>引用文件与代码行</span>
          </div>
          <button type="button" className="settings-modal-close" onClick={onClose} aria-label="关闭代码引用弹窗">
            <X size={18} />
          </button>
        </div>

        <div className="code-ref-workspace">
          <aside className="code-ref-sidebar">
            <div className="code-ref-search-wrap">
              <Search size={14} aria-hidden="true" />
              <input
                autoFocus
                type="text"
                value={query}
                placeholder="筛选文件（如 order.py、src/...）"
                aria-label="筛选工作区文件"
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <div className="code-ref-file-list" role="listbox" aria-label="工作区文件列表">
              {filesLoading ? (
                <div className="code-ref-empty">正在扫描工作区文件…</div>
              ) : filteredFiles.length === 0 ? (
                <div className="code-ref-empty">
                  {effectiveRoot ? '未找到匹配的文本或代码文件' : '请先打开一个文档或工作区文件夹'}
                </div>
              ) : (
                filteredFiles.map((file) => {
                  const kind = classifyDocumentKind(file.path)
                  const badge = getPreviewBadgeLabel(kind, file.path)
                  const active = file.path === selectedPath
                  return (
                    <button
                      key={file.path}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`code-ref-file-item${active ? ' is-active' : ''}`}
                      onClick={() => setSelectedPath(file.path)}
                      title={file.relativePath}
                    >
                      <span className="code-ref-file-name">{file.name}</span>
                      <span className="code-ref-file-meta">
                        <span className="code-ref-file-path">{file.relativePath}</span>
                        <span className="code-ref-file-badge">{badge}</span>
                      </span>
                    </button>
                  )
                })
              )}
            </div>
          </aside>

          <section className="code-ref-preview-pane">
            <div className="code-ref-range-bar">
              <label className="code-ref-line-field">
                <span>起始行</span>
                <input
                  type="number"
                  min={1}
                  max={totalLines}
                  value={safeStart}
                  aria-label="起始行"
                  onChange={(event) => {
                    const next = Math.max(1, Number.parseInt(event.target.value || '1', 10) || 1)
                    setStartLine(next)
                    if (endLine < next) setEndLine(next)
                  }}
                />
              </label>
              <label className="code-ref-line-field">
                <span>结束行</span>
                <input
                  type="number"
                  min={safeStart}
                  max={totalLines}
                  value={safeEnd}
                  aria-label="结束行"
                  onChange={(event) => {
                    const next = Math.max(safeStart, Number.parseInt(event.target.value || String(safeStart), 10) || safeStart)
                    setEndLine(next)
                  }}
                />
              </label>
              <span className="code-ref-line-summary">共 {totalLines} 行 · {formatLineRangeLabel(selectedRange)}（可直接在下方点选或拖选行）</span>
            </div>

            <div className="code-ref-preview-editor">
              {!selectedPath ? (
                <div className="code-ref-empty">请在左侧选择要引用的文件</div>
              ) : contentLoading ? (
                <div className="code-ref-empty">正在读取文件内容…</div>
              ) : contentError ? (
                <div className="code-ref-empty">{contentError}</div>
              ) : (
                <SourceCodeEditor
                  key={selectedPath}
                  value={fileContent}
                  filePath={selectedPath}
                  readOnly
                  highlightLines={selectedRange}
                  ariaLabel={`选择引用行：${fileName}`}
                  onChange={NOOP}
                  onCursorChange={NOOP}
                  onSelectionLineRangeChange={(range) => {
                    setStartLine(range.startLine)
                    setEndLine(range.endLine)
                  }}
                />
              )}
            </div>

            <div className="code-ref-link-config">
              <label className="code-ref-label-field">
                <span>显示文本</span>
                <input
                  type="text"
                  value={customLabel}
                  placeholder={defaultLabel || '默认使用 文件名#L行号'}
                  aria-label="引用显示文本"
                  onChange={(event) => setCustomLabel(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && hrefPreview) {
                      event.preventDefault()
                      handleConfirm()
                    }
                  }}
                />
              </label>
              {hrefPreview && (
                <div className="code-ref-href-preview" title={hrefPreview}>
                  引用路径：<code>{hrefPreview}</code>
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="settings-modal-footer">
          <div className="settings-modal-status">
            <span className="settings-save-status">在文档中悬停可预览片段，点击即可在右侧抽屉高亮定位。</span>
          </div>
          <div className="settings-modal-footer-actions">
            <button type="button" className="settings-modal-btn" onClick={onClose}>
              取消
            </button>
            <button
              type="button"
              className="settings-modal-btn is-primary"
              disabled={!hrefPreview || contentLoading || Boolean(contentError)}
              onClick={handleConfirm}
            >
              插入引用
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
