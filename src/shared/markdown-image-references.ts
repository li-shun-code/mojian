import type { WorkspaceImageAsset, WorkspaceImageAssetUsage, WorkspaceMarkdownContent } from './types'

function stripFencedCode(markdown: string): string {
  let fenceMarker: string | null = null

  return markdown.split(/\r?\n/).filter((line) => {
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (fenceMarker === null) fenceMarker = fence
      else if (fence[0] === fenceMarker[0] && fence.length >= fenceMarker.length) fenceMarker = null
      return false
    }
    return fenceMarker === null
  }).join('\n')
}

function getImageTarget(target: string): string {
  const trimmed = target.trim()
  if (trimmed.startsWith('<') && trimmed.endsWith('>')) return trimmed.slice(1, -1)
  return trimmed.split(/\s/, 1)[0] ?? ''
}

function isLocalImageSource(source: string): boolean {
  return Boolean(source) && !source.startsWith('//') && !/^(?:https?|data|blob):/i.test(source)
}

export function localPathFromAssetUrl(source: string): string | null {
  const isFileUrl = /^file:/i.test(source)
  const isTauriAssetUrl = /^https?:\/\/asset\.localhost\//i.test(source) || /^asset:\/\/localhost\//i.test(source)
  if (!isFileUrl && !isTauriAssetUrl) return null
  try {
    const url = new URL(source)
    let localPath = isFileUrl && url.hostname
      ? `//${url.hostname}${url.pathname}`
      : isTauriAssetUrl
        ? url.pathname.replace(/^\//, '')
        : url.pathname
    localPath = decodeURIComponent(localPath).replace(/\\/g, '/')
    if (/^\/[a-z]:\//i.test(localPath)) localPath = localPath.slice(1)
    return localPath
  } catch {
    return null
  }
}

export function extractMarkdownImageSources(markdown: string): string[] {
  const text = stripFencedCode(markdown)
    .replace(/(`+)[^\n]*?\1/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
  const sources = new Set<string>()
  const inlineImages = /!\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g
  let match: RegExpExecArray | null

  while ((match = inlineImages.exec(text))) {
    const source = getImageTarget(match[1])
    if (isLocalImageSource(source)) sources.add(source)
  }

  const references = new Map<string, string>()
  const definitions = /^[ \t]{0,3}\[([^\]]+)\]:[ \t]*(<[^>]+>|\S+)/gm
  while ((match = definitions.exec(text))) {
    references.set(match[1].trim().toLowerCase().replace(/\s+/g, ' '), getImageTarget(match[2]))
  }

  const withoutInlineImages = text.replace(inlineImages, ' ').replace(definitions, ' ')
  const referenceImages = /!\[([^\]]*)\](?:[ \t]*\[([^\]]*)\])?/g
  while ((match = referenceImages.exec(withoutInlineImages))) {
    const label = (match[2] || match[1]).trim().toLowerCase().replace(/\s+/g, ' ')
    const source = references.get(label)
    if (source && isLocalImageSource(source)) sources.add(source)
  }

  const htmlImages = /<img\b[^>]*>/gi
  while ((match = htmlImages.exec(text))) {
    const sourceAttribute = /\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[0])
    const source = sourceAttribute?.[1] ?? sourceAttribute?.[2] ?? sourceAttribute?.[3] ?? ''
    if (isLocalImageSource(source)) sources.add(source)
  }

  return [...sources]
}

function normalizePath(value: string): string {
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

function resolveImagePath(source: string, documentPath: string): string | null {
  let localPath = localPathFromAssetUrl(source)
  if (localPath === null) {
    if (/^[a-z][\w+.-]*:/i.test(source) && !/^[a-z]:[\\/]/i.test(source)) return null
    localPath = source.split(/[?#]/, 1)[0]
    try {
      localPath = decodeURIComponent(localPath)
    } catch {
      // Keep malformed percent sequences as literal filename characters.
    }
  }

  const normalized = localPath.replace(/\\/g, '/')
  if (/^(?:[a-z]:\/|\/)/i.test(normalized)) return normalizePath(normalized)

  const documentDirectory = documentPath.replace(/\\/g, '/').replace(/\/[^/]*$/, '')
  return normalizePath(`${documentDirectory}/${normalized}`)
}

export function annotateWorkspaceImageAssets(
  assets: readonly WorkspaceImageAsset[],
  documents: readonly WorkspaceMarkdownContent[],
  workspaceRoot: string,
): WorkspaceImageAssetUsage[] {
  const isWindowsPath = /^[a-z]:[\\/]/i.test(workspaceRoot) || workspaceRoot.includes('\\')
  const pathKey = (value: string) => {
    const normalized = normalizePath(value)
    return isWindowsPath ? normalized.toLowerCase() : normalized
  }
  const root = normalizePath(workspaceRoot)
  const rootKey = pathKey(root)
  const assetByPath = new Map(assets.map((asset) => [pathKey(asset.path), asset]))
  const references = new Map<string, Map<string, WorkspaceImageAssetUsage['referencedBy'][number]>>()

  for (const document of documents) {
    const documentPath = normalizePath(document.path)
    const documentKey = pathKey(documentPath)
    const rootPrefix = `${rootKey}/`
    if (!documentKey.startsWith(rootPrefix)) continue
    const relativePath = documentPath.slice(root.length + 1)
    const reference = { path: document.path, relativePath }

    for (const source of extractMarkdownImageSources(document.content)) {
      const resolvedPath = resolveImagePath(source, document.path)
      if (!resolvedPath) continue
      const asset = assetByPath.get(pathKey(resolvedPath))
      if (!asset) continue
      let assetReferences = references.get(asset.path)
      if (!assetReferences) {
        assetReferences = new Map()
        references.set(asset.path, assetReferences)
      }
      assetReferences.set(documentKey, reference)
    }
  }

  return assets.map((asset) => ({
    ...asset,
    referencedBy: [...(references.get(asset.path)?.values() ?? [])]
      .sort((left, right) => left.relativePath.localeCompare(right.relativePath, 'zh-CN', { numeric: true, sensitivity: 'base' })),
  }))
}
