export type DocumentKind = 'markdown' | 'html' | 'code' | 'image' | 'pdf' | 'unsupported'

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdown', 'mkdn', 'mkd'])
const HTML_EXTENSIONS = new Set(['html', 'htm'])
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif'])
const PDF_EXTENSIONS = new Set(['pdf'])

const CODE_LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  py: 'Python',
  pyi: 'Python',
  ts: 'TypeScript',
  tsx: 'TSX',
  mts: 'TypeScript',
  cts: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JSX',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  json: 'JSON',
  jsonc: 'JSON',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  xml: 'XML',
  xsd: 'XML',
  xsl: 'XML',
  css: 'CSS',
  scss: 'SCSS',
  sass: 'Sass',
  less: 'Less',
  sql: 'SQL',
  rs: 'Rust',
  go: 'Go',
  java: 'Java',
  kt: 'Kotlin',
  kts: 'Kotlin',
  swift: 'Swift',
  c: 'C',
  h: 'C / C++',
  cpp: 'C++',
  cc: 'C++',
  cxx: 'C++',
  hpp: 'C++',
  cs: 'C#',
  php: 'PHP',
  rb: 'Ruby',
  vue: 'Vue',
  svelte: 'Svelte',
  graphql: 'GraphQL',
  gql: 'GraphQL',
  sh: 'Shell',
  bash: 'Shell',
  zsh: 'Shell',
  ps1: 'PowerShell',
  bat: 'Batch',
  cmd: 'Batch',
  ini: 'INI',
  cfg: 'Config',
  conf: 'Config',
  env: 'Env',
  properties: 'Properties',
  csv: 'CSV',
  tsv: 'TSV',
  txt: '纯文本',
  log: '日志',
  diff: 'Diff',
  patch: 'Diff',
  dockerfile: 'Dockerfile',
  gitignore: 'Git Ignore',
  editorconfig: 'EditorConfig',
}

const EXACT_CODE_FILENAMES: Readonly<Record<string, string>> = {
  dockerfile: 'Dockerfile',
  makefile: 'Makefile',
  cmakelists: 'CMake',
  'cmakelists.txt': 'CMake',
  '.gitignore': 'Git Ignore',
  '.gitattributes': 'Git Attributes',
  '.editorconfig': 'EditorConfig',
  '.env': 'Env',
  '.npmrc': 'Config',
  '.prettierrc': 'JSON',
  '.eslintrc': 'JSON',
  license: '纯文本',
}

export function getFileName(filePath: string): string {
  return filePath.split(/[\\/]/).pop() ?? filePath
}

export function getFileExtension(filePath: string): string {
  const name = getFileName(filePath)
  const dotIndex = name.lastIndexOf('.')
  if (dotIndex <= 0 || dotIndex === name.length - 1) return ''
  return name.slice(dotIndex + 1).toLowerCase()
}

export function classifyDocumentKind(filePath: string): DocumentKind {
  const name = getFileName(filePath).toLowerCase()
  const ext = getFileExtension(filePath)

  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown'
  if (HTML_EXTENSIONS.has(ext)) return 'html'
  if (IMAGE_EXTENSIONS.has(ext)) return 'image'
  if (PDF_EXTENSIONS.has(ext)) return 'pdf'
  if (ext in CODE_LANGUAGE_LABELS || name in EXACT_CODE_FILENAMES || name.startsWith('.env.')) return 'code'
  return 'unsupported'
}

export function isSvgPath(filePath: string): boolean {
  return getFileExtension(filePath) === 'svg'
}

export function shouldReadTextContent(kind: DocumentKind, filePath: string): boolean {
  if (kind === 'markdown' || kind === 'html' || kind === 'code') return true
  if (kind === 'image' && isSvgPath(filePath)) return true
  return false
}

export function getPreviewBadgeLabel(kind: DocumentKind, filePath: string): string {
  if (kind === 'html') return 'HTML'
  if (kind === 'pdf') return 'PDF'
  if (kind === 'image') return isSvgPath(filePath) ? 'SVG 图片' : '图片'
  if (kind === 'code') {
    const ext = getFileExtension(filePath)
    const name = getFileName(filePath).toLowerCase()
    if (ext && CODE_LANGUAGE_LABELS[ext]) return CODE_LANGUAGE_LABELS[ext]
    if (EXACT_CODE_FILENAMES[name]) return EXACT_CODE_FILENAMES[name]
    if (name.startsWith('.env.')) return 'Env'
    return '文本'
  }
  if (kind === 'markdown') return 'Markdown'
  const ext = getFileExtension(filePath)
  return ext ? ext.toUpperCase() : '文件'
}

export type LineRange = {
  startLine: number
  endLine: number
}

/**
 * 解析形如 `L42`、`L10-L20`、`L10-20`、`42`、`10-20` 的行号范围（1-based）。
 */
export function parseLineRange(anchor: string | undefined): LineRange | null {
  if (!anchor) return null
  const match = /^L?(\d+)(?:-L?(\d+))?$/i.exec(anchor.trim())
  if (!match) return null
  const startLine = Number.parseInt(match[1], 10)
  if (!Number.isFinite(startLine) || startLine < 1) return null
  const parsedEnd = match[2] ? Number.parseInt(match[2], 10) : startLine
  const endLine = Number.isFinite(parsedEnd) && parsedEnd >= startLine ? parsedEnd : startLine
  return { startLine, endLine }
}

/**
 * 解析形如 `L42`、`L10-L20`、`42` 的行号锚点，返回起始行号（1-based）。
 */
export function parseLineAnchor(anchor: string | undefined): number | null {
  return parseLineRange(anchor)?.startLine ?? null
}

/**
 * 拆分链接地址与行号锚点，支持 `file.py#L10-L20`、`file.py#42` 及 `file.py:42` / `file.py:10-20`。
 */
export function splitFileReferenceTarget(rawHref: string): {
  targetPath: string
  anchorPart: string
  lineRange: LineRange | null
} {
  const hashIndex = rawHref.indexOf('#')
  if (hashIndex >= 0) {
    const rawPath = rawHref.slice(0, hashIndex)
    const rawAnchor = rawHref.slice(hashIndex + 1)
    let targetPath = rawPath.trim()
    try {
      targetPath = decodeURIComponent(rawPath).trim()
    } catch {
      // keep raw when percent-encoding is incomplete
    }
    let anchorPart = rawAnchor.trim()
    try {
      anchorPart = decodeURIComponent(rawAnchor).trim()
    } catch {
      // keep raw
    }
    return {
      targetPath,
      anchorPart,
      lineRange: parseLineRange(anchorPart),
    }
  }

  let decoded = rawHref.trim()
  try {
    decoded = decodeURIComponent(rawHref).trim()
  } catch {
    // keep raw
  }

  // Match trailing `:42` or `:10-20` or `:L10-L20`, avoiding Windows drive prefix like `C:`
  const colonMatch = /^(.+?):L?(\d+(?:-L?\d+)?)$/i.exec(decoded)
  if (colonMatch && colonMatch[1].length > 1) {
    const lineRange = parseLineRange(colonMatch[2])
    if (lineRange) {
      return {
        targetPath: colonMatch[1].trim(),
        anchorPart: `L${lineRange.startLine}${lineRange.endLine > lineRange.startLine ? `-L${lineRange.endLine}` : ''}`,
        lineRange,
      }
    }
  }

  return {
    targetPath: decoded,
    anchorPart: '',
    lineRange: null,
  }
}

export function formatLineRangeTag(range: LineRange): string {
  const start = Math.max(1, Math.trunc(range.startLine))
  const end = Math.max(start, Math.trunc(range.endLine))
  return end > start ? `L${start}-L${end}` : `L${start}`
}

export function formatLineRangeLabel(range: LineRange): string {
  const start = Math.max(1, Math.trunc(range.startLine))
  const end = Math.max(start, Math.trunc(range.endLine))
  return end > start ? `第 ${start}-${end} 行` : `第 ${start} 行`
}

/**
 * 计算从文档所在目录到目标文件的 POSIX 相对路径，便于写入可移植的 Markdown 引用链接。
 */
export function toRelativeReferencePath(baseDir: string, targetPath: string): string {
  const cleanTarget = targetPath.replace(/\\/g, '/').replace(/\/+$/, '')
  const cleanBase = baseDir.replace(/\\/g, '/').replace(/\/+$/, '')
  if (!cleanBase) return cleanTarget

  const isWinTarget = /^[a-z]:\//i.test(cleanTarget)
  const isWinBase = /^[a-z]:\//i.test(cleanBase)
  if (isWinTarget && isWinBase && cleanTarget[0].toLowerCase() !== cleanBase[0].toLowerCase()) {
    return cleanTarget
  }

  const baseParts = cleanBase.split('/').filter(Boolean)
  const targetParts = cleanTarget.split('/').filter(Boolean)
  const eq = (a: string, b: string) => (isWinTarget || isWinBase ? a.toLowerCase() === b.toLowerCase() : a === b)

  let common = 0
  while (common < baseParts.length && common < targetParts.length && eq(baseParts[common], targetParts[common])) {
    common += 1
  }

  const ups = Array.from({ length: baseParts.length - common }, () => '..')
  const rel = [...ups, ...targetParts.slice(common)].join('/')
  return rel || getFileName(cleanTarget)
}
