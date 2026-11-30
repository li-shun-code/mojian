import { memo, useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Copy,
  Edit3,
  FilePlus,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  RotateCw,
  Trash2,
} from 'lucide-react'
import type { FileNode } from '@shared/types'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'

export type FileTreeProps = {
  nodes: FileNode[]
  workspaceRoot: string | null
  activePath: string
  expandedPaths: Set<string>
  onToggle: (path: string) => void
  onSelect: (path: string) => void
  onRefresh?: () => void
  onChangeWorkspace?: () => void
  onNotice?: (message: string) => void
  onOpenFile?: (path: string) => void
  onDeleteFile?: (path: string) => void
  onRenameFile?: (oldPath: string, newPath: string) => void
}

type InlineAction =
  | { kind: 'create-file' | 'create-folder'; parentDir: string; depth: number; value: string }
  | { kind: 'rename'; targetPath: string; value: string }

function FileTreeImpl({
  nodes,
  workspaceRoot,
  activePath,
  expandedPaths,
  onToggle,
  onSelect,
  onRefresh,
  onChangeWorkspace,
  onNotice,
  onOpenFile,
  onDeleteFile,
  onRenameFile,
}: FileTreeProps) {
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null)
  const [inlineAction, setInlineAction] = useState<InlineAction | null>(null)
  const inlineInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!inlineAction) return
    const frame = window.requestAnimationFrame(() => {
      const input = inlineInputRef.current
      if (!input) return
      input.focus()
      const dotIndex = inlineAction.kind === 'rename' ? input.value.lastIndexOf('.') : -1
      if (dotIndex > 0) input.setSelectionRange(0, dotIndex)
      else input.select()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [inlineAction])

  const startCreate = useCallback((kind: 'create-file' | 'create-folder', parentDir: string, depth: number) => {
    if (parentDir !== workspaceRoot && !expandedPaths.has(parentDir)) {
      onToggle(parentDir)
    }
    setInlineAction({
      kind,
      parentDir,
      depth,
      value: kind === 'create-file' ? '新文档.md' : '新建文件夹',
    })
  }, [expandedPaths, onToggle, workspaceRoot])

  const submitInlineAction = useCallback(async () => {
    if (!inlineAction) return
    const trimmed = inlineAction.value.trim()
    const current = inlineAction
    setInlineAction(null)
    if (!trimmed) return

    try {
      if (current.kind === 'create-file') {
        const finalName = /\.(md|markdown|mdown|mkdn|mkd)$/i.test(trimmed) ? trimmed : `${trimmed}.md`
        const created = await window.desktop.createFile(current.parentDir, finalName)
        onRefresh?.()
        onOpenFile?.(created)
        onNotice?.(`已创建文档：${finalName}`)
      } else if (current.kind === 'create-folder') {
        await window.desktop.createFolder(current.parentDir, trimmed)
        onRefresh?.()
        onNotice?.(`已创建文件夹：${trimmed}`)
      } else {
        const renamed = await window.desktop.renameFile(current.targetPath, trimmed)
        onRenameFile?.(current.targetPath, renamed)
        onNotice?.(`已重命名为：${trimmed}`)
      }
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : '操作失败')
    }
  }, [inlineAction, onNotice, onOpenFile, onRefresh, onRenameFile])

  const handleInlineKeyDown = useCallback((event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      void submitInlineAction()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setInlineAction(null)
    }
  }, [submitInlineAction])

  const handleContainerContextMenu = useCallback((event: MouseEvent) => {
    if ((event.target as HTMLElement).closest('.tree-row')) return
    event.preventDefault()
    if (!workspaceRoot) return

    const items: ContextMenuItem[] = [
      {
        id: 'new-file-root',
        label: '新建 Markdown 文档',
        icon: <FilePlus size={14} />,
        onClick: () => startCreate('create-file', workspaceRoot, 0),
      },
      {
        id: 'new-folder-root',
        label: '新建文件夹',
        icon: <FolderPlus size={14} />,
        onClick: () => startCreate('create-folder', workspaceRoot, 0),
      },
      { type: 'separator' },
      {
        id: 'refresh-root',
        label: '刷新文件列表',
        icon: <RotateCw size={14} />,
        onClick: () => {
          onRefresh?.()
          onNotice?.('已刷新文件列表')
        },
      },
      {
        id: 'show-in-folder-root',
        label: '在资源管理器中打开',
        icon: <FolderSearch size={14} />,
        onClick: () => {
          void window.desktop.showInFolder(workspaceRoot)
        },
      },
    ]

    setContextMenu({ x: event.clientX, y: event.clientY, items })
  }, [onNotice, onRefresh, startCreate, workspaceRoot])

  const handleTrashNode = useCallback(async (node: FileNode) => {
    const label = node.kind === 'directory' ? '文件夹' : '文档'
    if (!window.confirm(`确定要将${label}「${node.name}」移至回收站吗？`)) return
    try {
      await window.desktop.trashFile(node.path)
      onDeleteFile?.(node.path)
      onNotice?.(`已将「${node.name}」移入回收站`)
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : '删除失败')
    }
  }, [onDeleteFile, onNotice])

  const handleNodeContextMenu = useCallback((event: MouseEvent, node: FileNode, depth: number) => {
    event.preventDefault()
    event.stopPropagation()

    const isDirectory = node.kind === 'directory'
    const items: ContextMenuItem[] = []

    if (isDirectory) {
      items.push(
        {
          id: 'new-file-dir',
          label: '在此新建文档',
          icon: <FilePlus size={14} />,
          onClick: () => startCreate('create-file', node.path, depth + 1),
        },
        {
          id: 'new-folder-dir',
          label: '在此新建文件夹',
          icon: <FolderPlus size={14} />,
          onClick: () => startCreate('create-folder', node.path, depth + 1),
        },
        { type: 'separator' },
        {
          id: 'rename-dir',
          label: '重命名',
          icon: <Edit3 size={14} />,
          onClick: () => setInlineAction({ kind: 'rename', targetPath: node.path, value: node.name }),
        },
        {
          id: 'trash-dir',
          label: '移至回收站',
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: async () => {
            if (!window.confirm(`确定要将文件夹「${node.name}」移至回收站吗？`)) return
            try {
              await window.desktop.trashFile(node.path)
              onDeleteFile?.(node.path)
              onNotice?.(`已将「${node.name}」移入回收站`)
            } catch (err) {
              onNotice?.(err instanceof Error ? err.message : '删除失败')
            }
          },
        },
        { type: 'separator' },
        {
          id: 'show-in-folder-dir',
          label: '在资源管理器中显示',
          icon: <FolderSearch size={14} />,
          onClick: () => {
            void window.desktop.showInFolder(node.path)
          },
        },
      )
    } else {
      items.push(
        {
          id: 'rename-file',
          label: '重命名',
          icon: <Edit3 size={14} />,
          onClick: () => setInlineAction({ kind: 'rename', targetPath: node.path, value: node.name }),
        },
        {
          id: 'trash-file',
          label: '移至回收站',
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: async () => {
            if (!window.confirm(`确定要将文档「${node.name}」移至回收站吗？`)) return
            try {
              await window.desktop.trashFile(node.path)
              onDeleteFile?.(node.path)
              onNotice?.(`已将「${node.name}」移入回收站`)
            } catch (err) {
              onNotice?.(err instanceof Error ? err.message : '删除失败')
            }
          },
        },
        { type: 'separator' },
        {
          id: 'copy-rel-path',
          label: '复制相对路径',
          icon: <Copy size={14} />,
          onClick: () => {
            const normalizedNode = node.path.replace(/\\/g, '/')
            const normalizedRoot = workspaceRoot ? workspaceRoot.replace(/\\/g, '/').replace(/\/$/, '') : ''
            const rel = normalizedRoot && normalizedNode.toLowerCase().startsWith(`${normalizedRoot.toLowerCase()}/`)
              ? normalizedNode.slice(normalizedRoot.length + 1)
              : node.name
            void navigator.clipboard.writeText(rel).then(() => {
              onNotice?.('已复制相对路径')
            }).catch(() => {
              onNotice?.('复制失败')
            })
          },
        },
        {
          id: 'copy-abs-path',
          label: '复制绝对路径',
          icon: <Copy size={14} />,
          onClick: () => {
            void navigator.clipboard.writeText(node.path).then(() => {
              onNotice?.('已复制绝对路径')
            }).catch(() => {
              onNotice?.('复制失败')
            })
          },
        },
        { type: 'separator' },
        {
          id: 'show-in-folder-file',
          label: '在资源管理器中显示',
          icon: <FolderSearch size={14} />,
          onClick: () => {
            void window.desktop.showInFolder(node.path)
          },
        },
      )
    }

    setContextMenu({ x: event.clientX, y: event.clientY, items })
  }, [onDeleteFile, onNotice, startCreate, workspaceRoot])

  const workspaceName = workspaceRoot ? workspaceRoot.split(/[\\/]/).filter(Boolean).pop() ?? workspaceRoot : ''

  return (
    <div
      className="file-tree"
      role="tree"
      aria-label="工作区文件"
      onContextMenu={handleContainerContextMenu}
    >
      {workspaceRoot && (
        <div className="workspace-header">
          <span className="workspace-header-title" title={workspaceRoot}>{workspaceName}</span>
          <div className="workspace-header-actions">
            <button type="button" className="workspace-header-btn" aria-label="新建文档" title="新建 Markdown 文档" onClick={() => startCreate('create-file', workspaceRoot, 0)}>
              <FilePlus size={14} />
            </button>
            <button type="button" className="workspace-header-btn" aria-label="新建文件夹" title="新建文件夹" onClick={() => startCreate('create-folder', workspaceRoot, 0)}>
              <FolderPlus size={14} />
            </button>
            <button type="button" className="workspace-header-btn" aria-label="刷新工作区" title="刷新文件列表" onClick={() => onRefresh?.()}>
              <RotateCw size={14} />
            </button>
            {onChangeWorkspace && (
              <button type="button" className="workspace-header-btn" aria-label="切换工作区" title="打开其他文件夹" onClick={onChangeWorkspace}>
                <FolderOpen size={14} />
              </button>
            )}
          </div>
        </div>
      )}

      {inlineAction && inlineAction.kind !== 'rename' && inlineAction.parentDir === workspaceRoot && (
        <div className="tree-inline-row" style={{ paddingLeft: '12px' }}>
          <span className="tree-chevron spacer" aria-hidden="true" />
          {inlineAction.kind === 'create-folder' ? <Folder size={15} className="tree-icon-folder" /> : <FileText size={15} className="tree-icon-file" />}
          <input
            ref={inlineInputRef}
            className="tree-inline-input"
            value={inlineAction.value}
            onChange={(e) => setInlineAction({ ...inlineAction, value: e.target.value })}
            onKeyDown={handleInlineKeyDown}
            onBlur={() => void submitInlineAction()}
          />
        </div>
      )}

      {nodes.map((node) => (
        <FileTreeNode
          key={node.path}
          node={node}
          depth={0}
          activePath={activePath}
          expandedPaths={expandedPaths}
          inlineAction={inlineAction}
          inlineInputRef={inlineInputRef}
          onInlineChange={(value) => setInlineAction((cur) => (cur ? { ...cur, value } : null))}
          onInlineKeyDown={handleInlineKeyDown}
          onInlineBlur={() => void submitInlineAction()}
          onToggle={onToggle}
          onSelect={onSelect}
          onStartRename={(target) => setInlineAction({ kind: 'rename', targetPath: target.path, value: target.name })}
          onTrashNode={handleTrashNode}
          onNodeContextMenu={handleNodeContextMenu}
        />
      ))}

      {contextMenu && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          items={contextMenu.items}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  )
}

export const FileTree = memo(FileTreeImpl)

type FileTreeNodeProps = {
  node: FileNode
  depth: number
  activePath: string
  expandedPaths: Set<string>
  inlineAction: InlineAction | null
  inlineInputRef: React.RefObject<HTMLInputElement | null>
  onInlineChange: (value: string) => void
  onInlineKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void
  onInlineBlur: () => void
  onToggle: (path: string) => void
  onSelect: (path: string) => void
  onStartRename: (node: FileNode) => void
  onTrashNode: (node: FileNode) => Promise<void>
  onNodeContextMenu: (event: MouseEvent, node: FileNode, depth: number) => void
}

function FileTreeNode({
  node,
  depth,
  activePath,
  expandedPaths,
  inlineAction,
  inlineInputRef,
  onInlineChange,
  onInlineKeyDown,
  onInlineBlur,
  onToggle,
  onSelect,
  onStartRename,
  onTrashNode,
  onNodeContextMenu,
}: FileTreeNodeProps) {
  const isDirectory = node.kind === 'directory'
  const expanded = expandedPaths.has(node.path)
  const isRenaming = inlineAction?.kind === 'rename' && inlineAction.targetPath === node.path

  return (
    <div role="treeitem" aria-expanded={isDirectory ? expanded : undefined}>
      {isRenaming ? (
        <div className="tree-inline-row" style={{ paddingLeft: `${12 + depth * 16}px` }}>
          <span className="tree-chevron spacer" aria-hidden="true" />
          {isDirectory ? <Folder size={15} className="tree-icon-folder" /> : <FileText size={15} className="tree-icon-file" />}
          <input
            ref={inlineInputRef}
            className="tree-inline-input"
            value={inlineAction.value}
            onChange={(e) => onInlineChange(e.target.value)}
            onKeyDown={onInlineKeyDown}
            onBlur={onInlineBlur}
          />
        </div>
      ) : (
        <button
          type="button"
          className={`tree-row${activePath === node.path ? ' is-selected' : ''}`}
          style={{ paddingLeft: `${12 + depth * 16}px` }}
          onClick={() => (isDirectory ? onToggle(node.path) : onSelect(node.path))}
          onContextMenu={(event) => onNodeContextMenu(event, node, depth)}
          onKeyDown={(event) => {
            if (event.key === 'F2') {
              event.preventDefault()
              event.stopPropagation()
              onStartRename(node)
            } else if (event.key === 'Delete') {
              event.preventDefault()
              event.stopPropagation()
              void onTrashNode(node)
            }
          }}
          title={node.path}
        >
          {isDirectory ? (
            <span className="tree-chevron" aria-hidden="true">
              {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            </span>
          ) : (
            <span className="tree-chevron spacer" aria-hidden="true" />
          )}
          {isDirectory ? (
            expanded ? <FolderOpen size={15} strokeWidth={1.7} className="tree-icon-folder" aria-hidden="true" /> : <Folder size={15} strokeWidth={1.7} className="tree-icon-folder" aria-hidden="true" />
          ) : (
            <FileText size={15} strokeWidth={1.7} className="tree-icon-file" aria-hidden="true" />
          )}
          <span className="tree-label">{node.name}</span>
        </button>
      )}
      {isDirectory && expanded && (
        <div role="group">
          {inlineAction && inlineAction.kind !== 'rename' && inlineAction.parentDir === node.path && (
            <div className="tree-inline-row" style={{ paddingLeft: `${12 + (depth + 1) * 16}px` }}>
              <span className="tree-chevron spacer" aria-hidden="true" />
              {inlineAction.kind === 'create-folder' ? <Folder size={15} className="tree-icon-folder" /> : <FileText size={15} className="tree-icon-file" />}
              <input
                ref={inlineInputRef}
                className="tree-inline-input"
                value={inlineAction.value}
                onChange={(e) => onInlineChange(e.target.value)}
                onKeyDown={onInlineKeyDown}
                onBlur={onInlineBlur}
              />
            </div>
          )}
          {node.children?.map((child) => (
            <FileTreeNode
              key={child.path}
              node={child}
              depth={depth + 1}
              activePath={activePath}
              expandedPaths={expandedPaths}
              inlineAction={inlineAction}
              inlineInputRef={inlineInputRef}
              onInlineChange={onInlineChange}
              onInlineKeyDown={onInlineKeyDown}
              onInlineBlur={onInlineBlur}
              onToggle={onToggle}
              onSelect={onSelect}
              onStartRename={onStartRename}
              onTrashNode={onTrashNode}
              onNodeContextMenu={onNodeContextMenu}
            />
          ))}
        </div>
      )}
    </div>
  )
}
