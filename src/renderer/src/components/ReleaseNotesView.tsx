import type { ReactNode } from 'react'

type ReleaseNotesViewProps = {
  notes?: string
  releaseUrl?: string
}

const INLINE_TOKEN_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\)|https?:\/\/[^\s)]+)/g

function renderInlineText(text: string): ReactNode[] {
  const parts = text.split(INLINE_TOKEN_RE)
  return parts.map((part, idx) => {
    if (!part) return null
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return <code key={idx}>{part.slice(1, -1)}</code>
    }
    const mdLink = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(part)
    if (mdLink) {
      const [, label, href] = mdLink
      return (
        <a
          key={idx}
          href={href}
          onClick={(event) => {
            event.preventDefault()
            void window.desktop.openExternal(href)
          }}
        >
          {label}
        </a>
      )
    }
    if (/^https?:\/\//.test(part)) {
      const shortLabel = part.replace(/^https:\/\/github\.com\/[^/]+\/[^/]+\/(pull|commit|compare)\//, '#')
      return (
        <a
          key={idx}
          href={part}
          title={part}
          onClick={(event) => {
            event.preventDefault()
            void window.desktop.openExternal(part)
          }}
        >
          {shortLabel}
        </a>
      )
    }
    return part
  })
}

/**
 * 将 GitHub Releases 的 Markdown 更新说明安全渲染为结构化节点（无 innerHTML 注入风险）。
 */
export function ReleaseNotesView({ notes, releaseUrl }: ReleaseNotesViewProps) {
  const trimmed = notes?.trim()
  if (!trimmed) {
    return (
      <div className="update-notes-empty">
        <span>本次发布暂无文字更新说明。</span>
        {releaseUrl && (
          <button
            type="button"
            className="settings-text-btn"
            onClick={() => void window.desktop.openExternal(releaseUrl)}
          >
            前往 GitHub 查看完整变更记录
          </button>
        )}
      </div>
    )
  }

  const lines = trimmed.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let listItems: string[] = []

  const flushList = (keySuffix: number) => {
    if (listItems.length === 0) return
    const items = listItems
    listItems = []
    blocks.push(
      <ul key={`ul-${keySuffix}`}>
        {items.map((item, idx) => (
          <li key={idx}>{renderInlineText(item)}</li>
        ))}
      </ul>,
    )
  }

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim()
    if (!line) {
      flushList(index)
      return
    }
    const bulletMatch = /^(?:[-*+]|\d+\.)\s+(.+)$/.exec(line)
    if (bulletMatch) {
      listItems.push(bulletMatch[1])
      return
    }
    flushList(index)
    const headingMatch = /^#{1,4}\s+(.+)$/.exec(line)
    if (headingMatch) {
      blocks.push(<h4 key={`h-${index}`}>{renderInlineText(headingMatch[1])}</h4>)
      return
    }
    blocks.push(<p key={`p-${index}`}>{renderInlineText(line)}</p>)
  })
  flushList(lines.length)

  return <div className="update-notes-body">{blocks}</div>
}
