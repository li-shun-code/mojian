import { convertFileSrc } from '@tauri-apps/api/core'
import { localPathFromAssetUrl } from '../../../shared/markdown-image-references'
import { scopeDocumentThemeCss } from './document-themes'

export type OutlineItem = {
  id: string
  level: number
  text: string
  line: number
}

export type DocumentStats = {
  characters: number
  words: number
  lines: number
}

export function extractOutline(markdown: string): OutlineItem[] {
  let fenceMarker: string | null = null

  return markdown.split(/\r?\n/).flatMap((line, index) => {
    const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (fenceMarker === null) {
        fenceMarker = fence
      } else if (fence[0] === fenceMarker[0] && fence.length >= fenceMarker.length) {
        fenceMarker = null
      }
      return []
    }
    if (fenceMarker !== null) return []

    const match = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!match) return []

    const text = match[2].replace(/[*_~`]/g, '').trim()
    return [{ id: `heading-${index}-${text}`, level: match[1].length, text, line: index + 1 }]
  })
}

export type OutlineMovePosition = 'before' | 'after'

/**
 * 在 Markdown 源码中重排同级标题章节。
 * 一次移动包含被移动标题直到下一个同级或更高级标题之前的全部内容，子标题层级保持不变。
 * 目标与源级别不同、索引越界或位置未变化时返回 null。
 */
export function moveOutlineSection(
  markdown: string,
  sourceIndex: number,
  targetIndex: number,
  position: OutlineMovePosition,
): string | null {
  const items = extractOutline(markdown)
  const source = items[sourceIndex]
  const target = items[targetIndex]
  if (!source || !target || sourceIndex === targetIndex) return null
  if (source.level !== target.level) return null

  const rawLines = markdown.split(/\r?\n/)
  const documentTail: string[] = []
  while (rawLines.length > 0 && !rawLines[rawLines.length - 1].trim()) documentTail.unshift(rawLines.pop() ?? '')
  const lines = rawLines

  const startOf = (index: number) => items[index].line - 1
  // 章节止于下一个同级或更高级标题之前，因此被移动的章节自然带上全部子章节
  const endOf = (index: number) => {
    const next = items.findIndex((item, position) => position > index && item.level <= items[index].level)
    return next >= 0 ? startOf(next) : lines.length
  }

  const sourceStart = startOf(sourceIndex)
  const sourceEnd = endOf(sourceIndex)
  const targetStart = startOf(targetIndex)
  const targetEnd = endOf(targetIndex)
  // 同级章节的区间必然互不包含；若包含则说明目标位于被移动章节内部，属于非法放置
  if (targetStart > sourceStart && targetStart < sourceEnd) return null

  const block = lines.slice(sourceStart, sourceEnd)
  while (block.length > 0 && !block[block.length - 1].trim()) block.pop()

  const rest = [...lines.slice(0, sourceStart), ...lines.slice(sourceEnd)]
  const removed = sourceEnd - sourceStart
  const shift = (position_: number) => (position_ > sourceStart ? position_ - removed : position_)
  const insertAt = position === 'after' ? shift(targetEnd) : shift(targetStart)
  if (insertAt < 0 || insertAt > rest.length) return null

  // 重建时章节之间统一用一个空行分隔，避免移动后两段贴在一起
  const moved = [...rest.slice(0, insertAt), ...block, ...rest.slice(insertAt)]
  const nextLines = [...moved]
  while (nextLines.length > 0 && !nextLines[nextLines.length - 1].trim()) nextLines.pop()
  const separated: string[] = []
  nextLines.forEach((line, index) => {
    if (index > 0 && /^\s{0,3}#{1,6}\s/.test(line) && separated[separated.length - 1].trim()) separated.push('')
    separated.push(line)
  })

  const nextMarkdown = [...separated, ...documentTail].join('\n')
  return nextMarkdown === markdown ? null : nextMarkdown
}

export function countDocument(markdown: string): DocumentStats {
  const visibleText = markdown
    .replace(/```[\s\S]*?```/g, '')
    .replace(/!\[.*?\]\(.*?\)/g, '')
    .replace(/[`*_>#-]/g, ' ')
    .trim()
  const words = visibleText.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0
  const characters = Array.from(visibleText.replace(/\s/g, '')).length
  const lines = markdown ? markdown.split(/\r?\n/).length : 1
  return { characters, words, lines }
}

function isExternalImageSource(source: string): boolean {
  return /^(?:https?:|data:|file:|blob:|asset:)/i.test(source)
}

function normalizePosixPath(value: string): string {
  const slashed = value.replace(/\\/g, '/')
  const drive = /^([a-z]:)\//i.exec(slashed)?.[1]
  const isUnc = !drive && slashed.startsWith('//')
  const prefix = drive ? `${drive}/` : isUnc ? '//' : slashed.startsWith('/') ? '/' : ''
  const rest = drive ? slashed.slice(3) : isUnc ? slashed.slice(2) : slashed.replace(/^\//, '')
  const parts: string[] = []
  for (const part of rest.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (parts.length && parts[parts.length - 1] !== '..') parts.pop()
      else if (!prefix) parts.push(part)
      continue
    }
    parts.push(part)
  }
  return `${prefix}${parts.join('/')}`.replace(/\/$/, '')
}

function toRelativePosixPath(fromDir: string, toPath: string, caseInsensitive: boolean): string {
  const fromParts = normalizePosixPath(fromDir).split('/').filter(Boolean)
  const toParts = normalizePosixPath(toPath).split('/').filter(Boolean)
  const norm = (segment: string) => (caseInsensitive ? segment.toLowerCase() : segment)
  let shared = 0
  while (
    shared < fromParts.length &&
    shared < toParts.length &&
    norm(fromParts[shared]) === norm(toParts[shared])
  ) {
    shared += 1
  }
  return [...Array(fromParts.length - shared).fill('..'), ...toParts.slice(shared)].join('/')
}

export function getDocumentBaseDirectory(documentPath: string, workspaceRoot: string): string {
  if (documentPath) return documentPath.replace(/[\\/][^\\/]+$/, '')
  return workspaceRoot
}

export function toLocalAssetUrl(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/')
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    return convertFileSrc(normalized)
  }
  return `file:///${encodeURI(normalized.replace(/^\/+/, ''))}`
}

export function markdownForEditor(markdown: string, baseDir: string): string {
  if (!baseDir) return markdown

  const lines = markdown.split(/\r?\n/)
  let fenceMarker: string | null = null

  return lines
    .map((line) => {
      const fence = /^\s*(`{3,}|~{3,})/.exec(line)?.[1]
      if (fence) {
        if (fenceMarker === null) fenceMarker = fence
        else if (fence[0] === fenceMarker[0] && fence.length >= fenceMarker.length) fenceMarker = null
        return line
      }
      if (fenceMarker !== null) return line

      return line.replace(/(!\[[^\]]*\]\()([^)]*?)([)])/g, (full, prefix: string, rawSource: string, suffix: string) => {
        const trimmed = rawSource.trim()
        const titleMatch = /^(\S+)(\s+["'][^"']*["'])$/.exec(trimmed)
        const source = titleMatch ? titleMatch[1] : trimmed
        const titleSuffix = titleMatch ? titleMatch[2] : ''
        if (!source || isExternalImageSource(source)) return full
        let decoded = source
        try {
          decoded = decodeURIComponent(source)
        } catch {
          // Keep literal characters when percent sequences are malformed.
        }
        const absolute = /^(?:[a-z]:[\\/]|\/)/i.test(decoded)
          ? normalizePosixPath(decoded)
          : normalizePosixPath(`${baseDir}/${decoded}`)
        return `${prefix}${toLocalAssetUrl(absolute)}${titleSuffix}${suffix}`
      })
    })
    .join('\n')
}

export function markdownFromEditor(markdown: string, baseDir: string, boundaryRoot = baseDir): string {
  if (!baseDir || !/(?:file:\/\/\/|https?:\/\/asset\.localhost\/|asset:\/\/localhost\/)/i.test(markdown)) {
    return markdown
  }

  const normalizedBoundary = normalizePosixPath(boundaryRoot || baseDir)
  const isWindowsPath = /^[a-z]:[\\/]/i.test(baseDir) || baseDir.includes('\\') || /^[a-z]:[\\/]/i.test(normalizedBoundary)
  const compareKey = (value: string) => (isWindowsPath ? value.toLowerCase() : value)
  const boundaryPrefix = `${compareKey(normalizedBoundary)}/`

  return markdown.replace(/(!\[[^\]]*\]\()((?:file:\/\/\/|https?:\/\/asset\.localhost\/|asset:\/\/localhost\/)[^)]*?)([)])/gi, (full, prefix: string, assetUrl: string, suffix: string) => {
    const absolute = localPathFromAssetUrl(assetUrl)
    if (!absolute) return full
    const normalizedAbsolute = normalizePosixPath(absolute)
    if (!compareKey(normalizedAbsolute).startsWith(boundaryPrefix)) return full
    const relative = toRelativePosixPath(baseDir, normalizedAbsolute, isWindowsPath)
    return `${prefix}${relative}${suffix}`
  })
}

export function buildExportHtml(title: string, body: string, documentThemeCss = ''): string {
  const safeTitle = title.replace(/[<>]/g, '')
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>${safeTitle}</title>
    <style>
      :root { color-scheme: light; font-family: Inter, "Microsoft YaHei", sans-serif; color: #24272b; background: #ffffff; }
      body { max-width: 880px; margin: 0 auto; padding: 64px 48px; line-height: 1.8; font-size: 16px; }
      h1, h2, h3, h4 { line-height: 1.25; color: #17191c; }
      h1 { font-size: 2.5rem; border-bottom: 1px solid #e5e7eb; padding-bottom: 0.45em; }
      h2 { font-size: 1.75rem; border-bottom: 1px solid #eef0f2; padding-bottom: 0.35em; }
      blockquote { margin: 1.5em 0; border-left: 4px solid #4c83bd; padding: 0.65em 1em; color: #56616d; background: #f6f8fa; }
      code { padding: 0.18em 0.45em; border-radius: 4px; background: #f1f3f5; font-family: "Cascadia Code", "JetBrains Mono", Consolas, monospace; font-size: 0.92em; }
      pre { padding: 1.1em 1.25em; overflow: auto; border-radius: 8px; background: #1f2933; color: #f7fafc; font-family: "Cascadia Code", "JetBrains Mono", Consolas, monospace; font-size: 15px; line-height: 1.68; }
      pre code { padding: 0; background: transparent; font-size: inherit; }
      img { max-width: 100%; height: auto; }
      table { width: 100%; border-collapse: collapse; }
      th, td { padding: 0.5em 0.75em; border: 1px solid #dfe3e8; text-align: left; }
      .mermaid-export { margin: 1.5em 0; overflow: visible; text-align: center; }
      .mermaid-export svg { display: block; width: 100%; max-width: 100%; height: auto; margin: 0 auto; }
      ${scopeDocumentThemeCss(documentThemeCss)}
    </style>
  </head>
  <body><article class="mojian-document">${body}</article></body>
</html>`
}

export function buildUnstyledExportHtml(title: string, body: string): string {
  const safeTitle = title.replace(/[<>]/g, '')
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <title>${safeTitle}</title>
  </head>
  <body><article class="mojian-document">${body}</article></body>
</html>`
}
