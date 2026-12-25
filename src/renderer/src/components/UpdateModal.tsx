import { useEffect } from 'react'
import { AlertTriangle, ArrowUpCircle, CheckCircle2, Download, ExternalLink, RefreshCw, Sparkles, X } from 'lucide-react'
import type { UpdateState } from '@shared/types'
import { ReleaseNotesView } from '@renderer/components/ReleaseNotesView'

type UpdateModalProps = {
  open: boolean
  updateState: UpdateState
  onCheckForUpdates: () => Promise<void>
  onDownloadUpdate: () => Promise<void>
  onInstallUpdate: () => Promise<void>
  onClose: () => void
}

function formatPublishedDate(iso?: string): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  const y = parsed.getFullYear()
  const m = String(parsed.getMonth() + 1).padStart(2, '0')
  const d = String(parsed.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function UpdateModal({
  open,
  updateState,
  onCheckForUpdates,
  onDownloadUpdate,
  onInstallUpdate,
  onClose,
}: UpdateModalProps) {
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

  if (!open) return null

  const currentVersion = updateState.currentVersion || '0.12.7'
  const releaseDate = formatPublishedDate(updateState.publishedAt)
  const releaseUrl = updateState.releaseUrl || 'https://github.com/li-shun-code/mojian/releases/latest'
  const showNotes =
    updateState.status === 'available' ||
    updateState.status === 'downloading' ||
    updateState.status === 'downloaded' ||
    (updateState.status === 'not-available' && Boolean(updateState.notes))

  return (
    <div className="settings-modal-overlay" role="presentation" onClick={onClose}>
      <div
        className="settings-modal-card update-modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="软件更新"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="settings-modal-header">
          <div className="settings-modal-title">
            <ArrowUpCircle size={18} strokeWidth={2} />
            <span>软件更新</span>
          </div>
          <button
            type="button"
            className="settings-modal-close"
            onClick={onClose}
            aria-label="关闭更新弹窗"
          >
            <X size={18} />
          </button>
        </div>

        <div className="update-modal-body">
          <div className="update-version-strip">
            <div className="update-version-item">
              <span className="update-version-label">当前版本</span>
              <strong className="update-version-value">v{currentVersion}</strong>
            </div>
            {updateState.version && (
              <div className="update-version-item">
                <span className="update-version-label">最新版本</span>
                <strong className="update-version-value is-latest">
                  v{updateState.version}
                  {releaseDate ? ` · ${releaseDate}` : ''}
                </strong>
              </div>
            )}
          </div>

          {updateState.status === 'checking' && (
            <div className="update-status-card">
              <RefreshCw size={16} className="settings-spin" aria-hidden="true" />
              <span>正在连接 GitHub Releases 检查最新版本与更新说明…</span>
            </div>
          )}

          {updateState.status === 'available' && (
            <div className="update-status-card is-highlight">
              <Sparkles size={16} aria-hidden="true" />
              <span>发现新版本 v{updateState.version}，是否立即下载并更新？</span>
            </div>
          )}

          {updateState.status === 'downloading' && (
            <div className="settings-about-progress">
              <div className="settings-about-progress-text">
                正在下载安装包 v{updateState.version}… {updateState.percent ?? 0}%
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
            <div className="update-status-card is-success">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>新版本 v{updateState.version} 已下载完成，是否立即关闭当前窗口并安装更新？</span>
            </div>
          )}

          {updateState.status === 'not-available' && (
            <div className="update-status-card is-success">
              <CheckCircle2 size={16} aria-hidden="true" />
              <span>当前已是最新版本（v{currentVersion}），无需更新。</span>
            </div>
          )}

          {updateState.status === 'unsupported' && (
            <div className="update-status-card">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>当前运行环境不支持应用内在线升级（仅 Windows / macOS 安装版可用）。</span>
            </div>
          )}

          {updateState.status === 'error' && (
            <div className="update-status-card is-error">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{updateState.error || '检查或下载更新失败'}</span>
            </div>
          )}

          {showNotes && (
            <section className="update-notes-box" aria-label="更新说明">
              <div className="update-notes-header">
                <strong>更新说明</strong>
                <button
                  type="button"
                  className="settings-text-btn update-release-link"
                  onClick={() => void window.desktop.openExternal(releaseUrl)}
                >
                  <span>在 GitHub 查看</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </button>
              </div>
              <ReleaseNotesView notes={updateState.notes} releaseUrl={releaseUrl} />
            </section>
          )}
        </div>

        <div className="settings-modal-footer">
          <div className="settings-modal-status">
            {updateState.status === 'available' && (
              <span className="settings-save-status">点击“立即更新”后开始下载，安装前不会关闭当前文档。</span>
            )}
          </div>
          <div className="settings-modal-footer-actions">
            {updateState.status === 'available' ? (
              <>
                <button type="button" className="settings-modal-btn" onClick={onClose}>
                  暂不更新
                </button>
                <button
                  type="button"
                  className="settings-modal-btn is-primary"
                  onClick={() => void onDownloadUpdate()}
                >
                  <Download size={14} aria-hidden="true" />
                  <span>立即更新</span>
                </button>
              </>
            ) : updateState.status === 'downloaded' ? (
              <>
                <button type="button" className="settings-modal-btn" onClick={onClose}>
                  稍后安装
                </button>
                <button
                  type="button"
                  className="settings-modal-btn is-primary"
                  onClick={() => void onInstallUpdate()}
                >
                  <CheckCircle2 size={14} aria-hidden="true" />
                  <span>立即重启安装</span>
                </button>
              </>
            ) : updateState.status === 'downloading' ? (
              <button type="button" className="settings-modal-btn" onClick={onClose}>
                后台下载
              </button>
            ) : (
              <>
                {updateState.status === 'error' && (
                  <button
                    type="button"
                    className="settings-modal-btn"
                    onClick={() => void window.desktop.openExternal(releaseUrl)}
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    <span>前往下载</span>
                  </button>
                )}
                <button
                  type="button"
                  className="settings-modal-btn"
                  disabled={updateState.status === 'checking'}
                  onClick={() => void onCheckForUpdates()}
                >
                  <RefreshCw
                    size={14}
                    className={updateState.status === 'checking' ? 'settings-spin' : ''}
                    aria-hidden="true"
                  />
                  <span>{updateState.status === 'checking' ? '检查中…' : '重新检查'}</span>
                </button>
                <button type="button" className="settings-modal-btn is-primary" onClick={onClose}>
                  关闭
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
