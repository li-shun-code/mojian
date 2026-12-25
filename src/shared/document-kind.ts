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

/**
 * 解析形如 `L42`、`L10-L20`、`42` 的行号锚点，返回起始行号（1-based）。
 */
export function parseLineAnchor(anchor: string | undefined): number | null {
  if (!anchor) return null
  const match = /^L?(\d+)(?:-L?\d+)?$/i.exec(anchor.trim())
  if (!match) return null
  const line = Number.parseInt(match[1], 10)
  return Number.isFinite(line) && line >= 1 ? line : null
}
