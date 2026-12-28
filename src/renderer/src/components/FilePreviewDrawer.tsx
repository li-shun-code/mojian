import { useEffect, useRef, useState } from 'react'
import { Code2, Copy, ExternalLink, Eye, FileQuestion, FolderOpen, Link2, MapPin, X } from 'lucide-react'
import {
  formatLineRangeLabel,
  getFileName,
  getPreviewBadgeLabel,
  isSvgPath,
  type DocumentKind,
  type LineRange,
} from '@shared/document-kind'
import { SourceCodeEditor, type SourceEditorHandle } from '@renderer/components/SourceCodeEditor'
import { toLocalAssetUrl } from '@renderer/utils/markdown'

export type PreviewDrawerDocument = {
  path: string
  kind: Exclude<DocumentKind, 'markdown'>
  content: string
  loading: boolean
  error: string
  lineRange?: LineRange | null
}

type FilePreviewDrawerProps = {
  document: PreviewDrawerDocument
  onClose: () => void
  onNotice: (message: string) => void
  onCiteLines?: (filePath: string, range: LineRange) => void
}

const NOOP = () => undefined

function buildHtmlPreviewSrcDoc(html: string, filePath: string): string {
  if (!html || /<base[\s>]/i.test(html)) return html
  const dir = filePath.replace(/[\\/][^\\/]+$/, '')
  if (!dir || dir === filePath) return html
  const rawBaseUrl = toLocalAssetUrl(`${dir.replace(/[\\/]+$/, '')}/`)
  const baseUrl = rawBaseUrl.endsWith('/') ? rawBaseUrl : `${rawBaseUrl}/`
  const baseTag = `<base href="${baseUrl.replace(/"/g, '&quot;')}">`
  if (/<head[\s>]/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>${baseTag}`)
  }
  return `${baseTag}${html}`
}

export function FilePreviewDrawer({ document: doc, onClose, onNotice, onCiteLines }: FilePreviewDrawerProps) {
  const codeEditorRef = useRef<SourceEditorHandle>(null)
  const [viewMode, setViewMode] = useState<'preview' | 'source'>('preview')
  const [imageZoom, setImageZoom] = useState(1)
  const [selectedRange, setSelectedRange] = useState<LineRange | null>(null)

  const fileName = getFileName(doc.path)
  const badgeLabel = getPreviewBadgeLabel(doc.kind, doc.path)
  const isSvg = doc.kind === 'image' && isSvgPath(doc.path)
  const canToggleSource = doc.kind === 'html' || isSvg
  const showingSource = doc.kind === 'code' || (canToggleSource && viewMode === 'source')
  const activeCiteRange = selectedRange ?? doc.lineRange ?? { startLine: 1, endLine: 1 }

  useEffect(() => {
    setViewMode('preview')
    setImageZoom(1)
    setSelectedRange(null)
  }, [doc.path])

  useEffect(() => {
    if (doc.loading || !doc.lineRange || !showingSource) return
    const range = doc.lineRange
    const frame = window.requestAnimationFrame(() => {
      codeEditorRef.current?.scrollToLineRange(range)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [doc.loading, doc.path, doc.lineRange, showingSource])

  const handleCopyContent = () => {
    void navigator.clipboard.writeText(doc.content)
      .then(() => onNotice('已复制文件内容'))
      .catch(() => onNotice('复制失败'))
  }

  const handleOpenExternal = () => {
    void window.desktop.openExternal(doc.path).catch(() => onNotice('无法用外部程序打开该文件'))
  }

  const handleRevealInFolder = () => {
    void window.desktop.showInFolder(doc.path)
  }

  const changeImageZoom = (delta: number) => {
    setImageZoom((current) => Math.round(Math.min(4, Math.max(0.25, current + delta)) * 100) / 100)
  }

  return (
    <aside className="file-preview-drawer" aria-label="文件预览抽屉">
      <header className="file-preview-header">
        <div className="file-preview-title-group">
          <strong className="file-preview-name" title={doc.path}>{fileName}</strong>
          <span className="file-preview-badge">{badgeLabel}</span>
          {doc.lineRange && showingSource && (
            <button
              type="button"
              className="file-preview-line-pill"
              title="定位到引用行"
              onClick={() => codeEditorRef.current?.scrollToLineRange(doc.lineRange!)}
            >
              <MapPin size={11} aria-hidden="true" />
              <span>{formatLineRangeLabel(doc.lineRange)}</span>
            </button>
          )}
          <span className="file-preview-readonly">只读</span>
        </div>
        <div className="file-preview-actions">
          {showingSource && onCiteLines && !doc.loading && !doc.error && (
            <button
              type="button"
              className="file-preview-btn"
              onClick={() => onCiteLines(doc.path, activeCiteRange)}
              title={`将 ${formatLineRangeLabel(activeCiteRange)} 插入当前文档`}
            >
              <Link2 size={14} aria-hidden="true" />
              <span>引用行</span>
            </button>
          )}
          {canToggleSource && !doc.loading && !doc.error && (
            <button
              type="button"
              className="file-preview-btn"
              onClick={() => setViewMode((current) => (current === 'preview' ? 'source' : 'preview'))}
              title={viewMode === 'preview' ? '查看源码' : '切换预览'}
            >
              {viewMode === 'preview' ? <Code2 size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
              <span>{viewMode === 'preview' ? '源码' : '预览'}</span>
            </button>
          )}
          {showingSource && !doc.loading && !doc.error && (
            <button
              type="button"
              className="file-preview-btn"
              onClick={handleCopyContent}
              title="复制全文"
            >
              <Copy size={14} aria-hidden="true" />
              <span>复制</span>
            </button>
          )}
          {doc.kind === 'image' && viewMode === 'preview' && !doc.loading && !doc.error && (
            <div className="file-preview-zoom-group">
              <button type="button" className="file-preview-btn" aria-label="缩小" onClick={() => changeImageZoom(-0.2)}>−</button>
              <button type="button" className="file-preview-btn" aria-label="重置缩放" onClick={() => setImageZoom(1)}>{Math.round(imageZoom * 100)}%</button>
              <button type="button" className="file-preview-btn" aria-label="放大" onClick={() => changeImageZoom(0.2)}>+</button>
            </div>
          )}
          <button
            type="button"
            className="file-preview-btn"
            onClick={handleOpenExternal}
            title="用系统默认程序打开"
            aria-label="用系统默认程序打开"
          >
            <ExternalLink size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="file-preview-btn"
            onClick={handleRevealInFolder}
            title="在文件夹中显示"
            aria-label="在文件夹中显示"
          >
            <FolderOpen size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="file-preview-btn is-close"
            onClick={onClose}
            title="关闭预览 (Esc)"
            aria-label="关闭文件预览"
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="file-preview-body">
        {doc.loading ? (
          <div className="file-preview-state">正在加载文件预览…</div>
        ) : doc.error ? (
          <div className="file-preview-fallback">
            <FileQuestion size={28} strokeWidth={1.6} aria-hidden="true" />
            <h3>无法读取该文件</h3>
            <p>{doc.error}</p>
            <div className="file-preview-fallback-actions">
              <button type="button" className="text-button" onClick={handleOpenExternal}>用系统默认程序打开</button>
              <button type="button" className="text-button" onClick={handleRevealInFolder}>在文件夹中显示</button>
            </div>
          </div>
        ) : doc.kind === 'html' && viewMode === 'preview' ? (
          <iframe
            key={doc.path}
            className="file-preview-iframe"
            title={fileName}
            sandbox="allow-scripts"
            srcDoc={buildHtmlPreviewSrcDoc(doc.content, doc.path)}
          />
        ) : showingSource ? (
          <div className="file-preview-code-scroll">
            <SourceCodeEditor
              key={doc.path}
              ref={codeEditorRef}
              value={doc.content}
              filePath={doc.path}
              readOnly
              highlightLines={doc.lineRange ?? null}
              ariaLabel={`只读预览：${fileName}`}
              onChange={NOOP}
              onCursorChange={NOOP}
              onSelectionLineRangeChange={setSelectedRange}
            />
          </div>
        ) : doc.kind === 'image' ? (
          <div className="file-preview-image-stage">
            <img
              className="file-preview-image"
              src={isSvg && typeof window !== 'undefined' && !('__TAURI_INTERNALS__' in window) && doc.content ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(doc.content)}` : toLocalAssetUrl(doc.path)}
              alt={fileName}
              style={{ transform: `scale(${imageZoom})` }}
            />
          </div>
        ) : doc.kind === 'pdf' ? (
          <iframe
            key={doc.path}
            className="file-preview-iframe"
            title={fileName}
            src={toLocalAssetUrl(doc.path)}
          />
        ) : (
          <div className="file-preview-fallback">
            <FileQuestion size={28} strokeWidth={1.6} aria-hidden="true" />
            <h3>暂不支持直接预览此格式</h3>
            <p title={doc.path}>{fileName}</p>
            <div className="file-preview-fallback-actions">
              <button type="button" className="text-button" onClick={handleOpenExternal}>用系统默认程序打开</button>
              <button type="button" className="text-button" onClick={handleRevealInFolder}>在文件夹中显示</button>
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
