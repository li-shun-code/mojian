import { FolderOpen, Image as ImageIcon, RotateCw } from 'lucide-react'
import type { WorkspaceImageAssetUsage } from '@shared/types'

type WorkspaceAssetsProps = {
  workspaceRoot: string
  assets: WorkspaceImageAssetUsage[]
  loading: boolean
  error: string
  onRefresh: () => void
  onOpenWorkspace: () => void
  onOpenDocument: (path: string) => void
}

function toFileUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/')
  return `file:///${encodeURI(normalized.replace(/^\/+/, ''))}`
}

export function WorkspaceAssets({
  workspaceRoot,
  assets,
  loading,
  error,
  onRefresh,
  onOpenWorkspace,
  onOpenDocument,
}: WorkspaceAssetsProps) {
  const unreferencedCount = assets.filter((asset) => asset.referencedBy.length === 0).length

  return (
    <div className="workspace-assets" aria-label="工作区图片资产">
      {!workspaceRoot ? (
        <div className="sidebar-empty">
          <FolderOpen size={20} strokeWidth={1.6} aria-hidden="true" />
          <p>先打开一个文件夹，再浏览其中的图片资产。</p>
          <button type="button" className="text-button" onClick={onOpenWorkspace}>打开工作区</button>
        </div>
      ) : (
        <>
          <div className="workspace-assets-header">
            <span>{assets.length} 张图片 · {unreferencedCount} 张未引用</span>
            <button type="button" aria-label="刷新图片资产" title="刷新图片资产" onClick={onRefresh}>
              <RotateCw size={14} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
          {loading ? <div className="workspace-assets-status" role="status">正在读取工作区图片…</div> : null}
          {error ? <div className="workspace-assets-status is-error" role="alert">读取图片资产失败：{error}</div> : null}
          {!loading && !error && assets.length === 0 ? (
            <div className="workspace-assets-empty">
              <ImageIcon size={20} strokeWidth={1.6} aria-hidden="true" />
              <p>assets 文件夹中没有图片。</p>
            </div>
          ) : null}
          <div className="workspace-assets-list">
            {assets.map((asset) => (
              <article className={`workspace-asset${asset.referencedBy.length === 0 ? ' is-unreferenced' : ''}`} key={asset.path}>
                <img className="workspace-asset-preview" src={toFileUrl(asset.path)} alt={`图片预览：${asset.name}`} loading="lazy" />
                <div className="workspace-asset-details">
                  <div className="workspace-asset-heading">
                    <strong title={asset.name}>{asset.name}</strong>
                    <span className="workspace-asset-status">
                      {asset.referencedBy.length === 0 ? '未引用' : '已引用'}
                    </span>
                  </div>
                  <span className="workspace-asset-path" title={asset.relativePath}>{asset.relativePath}</span>
                  {asset.referencedBy.length > 0 ? (
                    <div className="workspace-asset-usage">
                      <span>引用文档 · {asset.referencedBy.length}</span>
                      {asset.referencedBy.map((document) => (
                        <button
                          type="button"
                          key={document.path}
                          title={`打开 ${document.relativePath}`}
                          onClick={() => onOpenDocument(document.path)}
                        >
                          {document.relativePath}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
