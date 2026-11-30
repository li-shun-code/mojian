import { memo, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ListTree } from 'lucide-react'
import type { OutlineItem } from '@renderer/utils/markdown'

type OutlineProps = {
  items: OutlineItem[]
  activeLine: number
  onSelect: (item: OutlineItem) => void
}

type OutlineNode = {
  item: OutlineItem
  children: OutlineNode[]
}

function buildTree(items: OutlineItem[]): OutlineNode[] {
  const roots: OutlineNode[] = []
  const stack: OutlineNode[] = []

  for (const item of items) {
    const node: OutlineNode = { item, children: [] }
    while (stack.length > 0 && stack[stack.length - 1].item.level >= item.level) stack.pop()
    if (stack.length === 0) roots.push(node)
    else stack[stack.length - 1].children.push(node)
    stack.push(node)
  }

  return roots
}

function collectExpandableIds(nodes: OutlineNode[], ids: string[] = []): string[] {
  for (const node of nodes) {
    if (node.children.length > 0) {
      ids.push(node.item.id)
      collectExpandableIds(node.children, ids)
    }
  }
  return ids
}

function findActiveHeadingId(items: OutlineItem[], activeLine: number): string | null {
  let activeId: string | null = null
  for (const item of items) {
    if (item.line <= activeLine) activeId = item.id
    else break
  }
  return activeId
}

function findAncestorIds(nodes: OutlineNode[], targetId: string, path: string[] = []): string[] | null {
  for (const node of nodes) {
    if (node.item.id === targetId) return path
    if (node.children.length > 0) {
      const found = findAncestorIds(node.children, targetId, [...path, node.item.id])
      if (found) return found
    }
  }
  return null
}

type OutlineNodeRowProps = {
  node: OutlineNode
  depth: number
  activeHeadingId: string | null
  expandedIds: Set<string>
  onToggle: (id: string) => void
  onSelect: (item: OutlineItem) => void
}

function OutlineNodeRow({ node, depth, activeHeadingId, expandedIds, onToggle, onSelect }: OutlineNodeRowProps) {
  const { item, children } = node
  const hasChildren = children.length > 0
  const expanded = hasChildren && expandedIds.has(item.id)
  const isActive = activeHeadingId === item.id

  return (
    <div role="treeitem" aria-expanded={hasChildren ? expanded : undefined}>
      <div className="outline-row-wrap" style={{ paddingLeft: `${8 + depth * 14}px` }}>
        {hasChildren ? (
          <button
            type="button"
            className="outline-chevron"
            aria-label={expanded ? '收起' : '展开'}
            onClick={() => onToggle(item.id)}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        ) : (
          <span className="outline-chevron spacer" aria-hidden="true" />
        )}
        <button
          type="button"
          className={`outline-row${item.level === 1 ? ' is-level-1' : ''}${isActive ? ' is-active' : ''}`}
          aria-current={isActive ? 'location' : undefined}
          onClick={() => onSelect(item)}
          title={`跳转到第 ${item.line} 行`}
        >
          <span>{item.text}</span>
        </button>
      </div>
      {expanded && children.length > 0 && (
        <div role="group">
          {children.map((child) => (
            <OutlineNodeRow
              key={child.item.id}
              node={child}
              depth={depth + 1}
              activeHeadingId={activeHeadingId}
              expandedIds={expandedIds}
              onToggle={onToggle}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  )
}

function OutlineImpl({ items, activeLine, onSelect }: OutlineProps) {
  const tree = useMemo(() => buildTree(items), [items])
  const expandableIds = useMemo(() => collectExpandableIds(tree), [tree])
  const activeHeadingId = useMemo(() => findActiveHeadingId(items, activeLine), [items, activeLine])
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => new Set<string>())

  useEffect(() => {
    if (!activeHeadingId) return
    const ancestors = findAncestorIds(tree, activeHeadingId)
    if (!ancestors || ancestors.length === 0) return
    setExpandedIds((prev) => {
      if (ancestors.every((id) => prev.has(id))) return prev
      const next = new Set(prev)
      for (const id of ancestors) next.add(id)
      return next
    })
  }, [activeHeadingId, tree])

  const allExpanded = expandableIds.length > 0 && expandableIds.every((id) => expandedIds.has(id))

  const toggle = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    setExpandedIds(allExpanded ? new Set<string>() : new Set<string>(expandableIds))
  }

  if (items.length === 0) {
    return (
      <div className="outline-empty">
        <ListTree size={18} strokeWidth={1.6} aria-hidden="true" />
        <span>输入标题后，这里会显示文档大纲</span>
      </div>
    )
  }

  return (
    <>
      {expandableIds.length > 0 && (
        <div className="outline-toolbar">
          <button
            type="button"
            className="outline-toolbar-btn"
            onClick={toggleAll}
            title={allExpanded ? '收起全部大纲' : '展开全部大纲'}
          >
            {allExpanded ? <ChevronsDownUp size={13} aria-hidden="true" /> : <ChevronsUpDown size={13} aria-hidden="true" />}
            <span>{allExpanded ? '收起全部' : '展开全部'}</span>
          </button>
        </div>
      )}
      <div className="outline-list" role="tree" aria-label="文档大纲">
        {tree.map((node) => (
          <OutlineNodeRow
            key={node.item.id}
            node={node}
            depth={0}
            activeHeadingId={activeHeadingId}
            expandedIds={expandedIds}
            onToggle={toggle}
            onSelect={onSelect}
          />
        ))}
      </div>
    </>
  )
}

export const Outline = memo(OutlineImpl)
