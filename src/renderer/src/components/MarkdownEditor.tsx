import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { EditorState } from '@tiptap/pm/state'
import type { Editor } from '@tiptap/core'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import { Table } from '@tiptap/extension-table'
import TableCell from '@tiptap/extension-table-cell'
import TableHeader from '@tiptap/extension-table-header'
import TableRow from '@tiptap/extension-table-row'
import TaskItem from '@tiptap/extension-task-item'
import TaskList from '@tiptap/extension-task-list'
import Typography from '@tiptap/extension-typography'
import Highlight from '@tiptap/extension-highlight'
import { Mathematics } from '@tiptap/extension-mathematics'
import 'katex/dist/katex.min.css'
import katex from 'katex'
import mermaid from 'mermaid'
import { toPng } from 'html-to-image'
import { common, createLowlight } from 'lowlight'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'
import { Fragment } from '@tiptap/pm/model'
import { TextSelection } from '@tiptap/pm/state'
import { TableMap } from '@tiptap/pm/tables'
import { looksLikeMarkdown, sanitizePastedContent, shouldAutoLinkTarget } from '@renderer/utils/paste-sanitize'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  CheckSquare,
  Code,
  Copy,
  ExternalLink,
  Heading1,
  Heading2,
  Heading3,
  Highlighter,
  Image as ImageIcon,
  Italic,
  Link,
  List,
  ListOrdered,
  Maximize2,
  Minus,
  Quote,
  Redo2,
  Scissors,
  Sigma,
  Strikethrough,
  Table as TableIcon,
  Trash2,
  Undo2,
  Unlink,
  Workflow,
} from 'lucide-react'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import type { AiSelection, MarkdownMode } from '@shared/types'
import { markdownForEditor, markdownFromEditor, moveOutlineSection, type OutlineMovePosition } from '@renderer/utils/markdown'
import { findTextMatches, getSearchPatternError, replaceTextMatch, type TextSearchMatch, type TextSearchOptions } from '@shared/text-search'

function isDarkUiActive(): boolean {
  return document.querySelector('.app-shell')?.classList.contains('theme-dark') ?? false
}

function initializeMermaidForTheme(isDark: boolean): void {
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: isDark ? 'dark' : 'base',
    themeVariables: isDark
      ? {
          primaryColor: '#2d3748',
          primaryTextColor: '#e5e7eb',
          primaryBorderColor: '#60a5fa',
          lineColor: '#94a3b8',
          secondaryColor: '#374151',
          tertiaryColor: '#1f2937',
          pie1: '#60a5fa',
          pie2: '#34d399',
          pie3: '#fbbf24',
          pie4: '#f472b6',
          pie5: '#a78bfa',
          pie6: '#fb7185',
          pieTitleTextColor: '#f3f4f6',
          pieSectionTextColor: '#111827',
          pieLegendTextColor: '#e5e7eb',
        }
      : {
          primaryColor: '#edf4fa',
          primaryTextColor: '#1f2937',
          primaryBorderColor: '#4b83b4',
          lineColor: '#61707e',
          secondaryColor: '#e0f2fe',
          tertiaryColor: '#f8fafc',
          pie1: '#3b82f6',
          pie2: '#10b981',
          pie3: '#f59e0b',
          pie4: '#ec4899',
          pie5: '#8b5cf6',
          pie6: '#06b6d4',
          pieTitleTextColor: '#1f2937',
          pieSectionTextColor: '#ffffff',
          pieLegendTextColor: '#374151',
        },
  })
}

initializeMermaidForTheme(false)

function getMarkdownFromClipboard(clipboardData: DataTransfer | null | undefined): string | null {
  if (!clipboardData) return null
  const plain = clipboardData.getData('text/plain')
  const html = clipboardData.getData('text/html')

  if (plain && looksLikeMarkdown(plain)) {
    return plain.replace(/\r\n?/g, '\n')
  }
  if (html && html.trim()) {
    const converted = sanitizePastedContent(html)
    if (converted && looksLikeMarkdown(converted)) {
      return converted
    }
  }
  return null
}

function prepareSvgForPreview(svg: SVGElement): { markup: string; width: number; height: number } {
  const clone = svg.cloneNode(true) as SVGElement
  clone.removeAttribute('style')

  let width = 800
  let height = 600
  const viewBox = clone.getAttribute('viewBox')
  if (viewBox) {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      width = Math.ceil(parts[2])
      height = Math.ceil(parts[3])
    }
  } else {
    const w = parseFloat(clone.getAttribute('width') ?? '')
    const h = parseFloat(clone.getAttribute('height') ?? '')
    if (w > 0 && h > 0) {
      width = Math.ceil(w)
      height = Math.ceil(h)
      clone.setAttribute('viewBox', `0 0 ${w} ${h}`)
    }
  }

  clone.setAttribute('width', `${width}`)
  clone.setAttribute('height', `${height}`)
  clone.setAttribute('style', 'width: 100%; height: 100%; max-width: none; max-height: none; display: block;')

  return { markup: clone.outerHTML, width, height }
}

export type EditorCommands = {
  focus: () => void
  loadMarkdown: (markdown: string) => void
  getHtml: () => string
  getHtmlForExport: (forceLight?: boolean) => Promise<string>
  getHtmlForDocx: () => Promise<string>
  getPngForExport: () => Promise<string>
  toggleBold: () => void
  toggleItalic: () => void
  toggleStrike: () => void
  toggleHighlight: () => void
  toggleInlineCode: () => void
  undo: () => void
  redo: () => void
  setHeading: (level: 1 | 2 | 3 | 4 | 5 | 6) => void
  setParagraph: () => void
  setLink: (url: string) => void
  insertTable: () => void
  toggleBulletList: () => void
  toggleOrderedList: () => void
  toggleTaskList: () => void
  toggleBlockquote: () => void
  toggleCodeBlock: () => void
  insertHorizontalRule: () => void
  insertImage: (source: string, alt: string) => void
  getSelection: () => AiSelection | null
  replaceSelection: (markdown: string) => void
  replaceDocument: (markdown: string) => void
  selectLine: (line: number) => void
  selectHeading: (headingIndex: number, sourceLine: number) => void
  moveSection: (headingIndex: number, targetHeadingIndex: number, position: OutlineMovePosition) => boolean
  countSearchMatches: (query: string, options: TextSearchOptions) => number
  findText: (query: string, options: TextSearchOptions, backwards?: boolean) => { index: number; total: number } | null
  getSearchPatternError: (query: string, options: TextSearchOptions) => string | null
  replaceCurrentSearchMatch: (query: string, replacement: string, options: TextSearchOptions) => boolean
  replaceAllSearchMatches: (query: string, replacement: string, options: TextSearchOptions) => number
}

export type EditorPreview =
  | { kind: 'image'; src: string; alt: string }
  | { kind: 'svg'; markup: string; title: string; width?: number; height?: number }

type MarkdownEditorProps = {
  markdown: string
  mode: MarkdownMode
  workspaceRoot: string
  /** 当前文档标识：变化时读取/记录该文档的阅读滚动位置（null 表示未打开文件） */
  scrollPositionKey?: string | null
  enableTypewriter: boolean
  focusMode?: boolean
  onMarkdownChange: (markdown: string) => void
  onSourceChange: (markdown: string) => void
  onCursorChange: (cursor: { line: number; column: number }) => void
  onDropImage: (sourcePath: string) => void
  onOpenPreview: (preview: EditorPreview) => void
  onNavigateLink?: (href: string) => void
  onRunCode?: (language: string, code: string, workingDirectory?: string) => void
}

function scrollSourceLineIntoView(source: HTMLTextAreaElement, line: number) {
  const lineHeight = Number.parseFloat(window.getComputedStyle(source).lineHeight) || 25.2
  const scroller = source.closest('.editor-scroll') as HTMLElement | null
  if (scroller) {
    const targetTop = Math.max(0, source.offsetTop + (line - 1) * lineHeight - scroller.clientHeight / 3)
    scroller.scrollTop = targetTop
  } else {
    source.scrollTop = Math.max(0, (line - 1) * lineHeight - source.clientHeight / 3)
  }
}

function selectSourceLine(source: HTMLTextAreaElement, line: number) {
  const lines = source.value.split('\n')
  const safeLine = Math.max(1, Math.min(line, lines.length))
  const start = lines.slice(0, safeLine - 1).reduce((total, item) => total + item.length + 1, 0)
  source.focus()
  source.setSelectionRange(start, start + (lines[safeLine - 1]?.length ?? 0))
  scrollSourceLineIntoView(source, safeLine)
}

type EditorSearchMatch = TextSearchMatch & { from: number; to: number }

function findEditorSearchMatches(editor: Editor, query: string, options: TextSearchOptions): EditorSearchMatch[] {
  const matches: EditorSearchMatch[] = []
  editor.state.doc.descendants((block, position) => {
    if (!block.isTextblock) return true

    let text = ''
    const segments: Array<{ start: number; end: number; from: number }> = []
    block.forEach((child, offset) => {
      const from = position + 1 + offset
      const value = child.isText
        ? child.text ?? ''
        : child.type.name === 'hardBreak'
          ? '\n'
          : child.isInline
            ? '\uFFFC'
            : ''
      if (!value) return
      const start = text.length
      text += value
      segments.push({ start, end: text.length, from })
    })

    for (const match of findTextMatches(text, query, options)) {
      if (text.slice(match.start, match.end).includes('\uFFFC')) continue
      const startSegment = segments.find((segment) => segment.start <= match.start && match.start < segment.end)
      const endSegment = segments.find((segment) => segment.start < match.end && match.end <= segment.end)
      if (!startSegment || !endSegment) continue
      matches.push({
        ...match,
        from: startSegment.from + match.start - startSegment.start,
        to: endSegment.from + match.end - endSegment.start,
      })
    }
    return false
  })
  return matches.sort((left, right) => left.from - right.from)
}

async function copyText(text: string) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }

  const temporary = document.createElement('textarea')
  temporary.value = text
  temporary.style.position = 'fixed'
  temporary.style.opacity = '0'
  document.body.appendChild(temporary)
  temporary.select()
  document.execCommand('copy')
  temporary.remove()
}

function formatLanguage(rawLang?: string): string {
  const lang = rawLang?.trim().toLowerCase()
  if (!lang) return 'Text'
  switch (lang) {
    case 'py':
    case 'python':
      return 'Python'
    case 'js':
    case 'javascript':
    case 'node':
      return 'JavaScript'
    case 'ts':
    case 'typescript':
      return 'TypeScript'
    case 'sh':
    case 'bash':
    case 'shell':
      return 'Bash'
    case 'ps1':
    case 'powershell':
      return 'PowerShell'
    case 'go':
    case 'golang':
      return 'Go'
    case 'rs':
    case 'rust':
      return 'Rust'
    case 'java':
      return 'Java'
    case 'cpp':
    case 'c++':
      return 'C++'
    case 'c':
      return 'C'
    case 'html':
      return 'HTML'
    case 'css':
      return 'CSS'
    case 'json':
      return 'JSON'
    case 'sql':
      return 'SQL'
    case 'md':
    case 'markdown':
      return 'Markdown'
    default:
      return lang.charAt(0).toUpperCase() + lang.slice(1)
  }
}

let mermaidDiagramId = 0

function toBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000))
  }
  return btoa(binary)
}

async function renderMathForExport(container: HTMLElement): Promise<void> {
  await document.fonts.ready
  const backgroundColor = getComputedStyle(container).backgroundColor
  const mathNodes = Array.from(container.querySelectorAll<HTMLElement>('[data-type="inline-math"], [data-type="block-math"]'))
  for (const node of mathNodes) {
    const latex = node.getAttribute('data-latex') ?? ''
    const displayMode = node.dataset.type === 'block-math'
    const formula = document.createElement(displayMode ? 'div' : 'span')
    formula.className = 'tiptap-mathematics-render'
    formula.style.cssText = displayMode
      ? 'display:table;max-width:100%;margin:1em auto;'
      : 'display:inline-block;vertical-align:middle;'
    katex.render(latex, formula, { throwOnError: false, displayMode })
    node.replaceWith(formula)

    const bounds = formula.getBoundingClientRect()
    if (!bounds.width || !bounds.height) {
      formula.textContent = latex
      continue
    }

    try {
      const image = document.createElement('img')
      image.src = await toPng(formula, { pixelRatio: 3, backgroundColor })
      image.alt = '数学公式'
      image.width = Math.ceil(bounds.width)
      image.height = Math.ceil(bounds.height)
      image.style.cssText = displayMode
        ? `display:block;width:${bounds.width}px;height:${bounds.height}px;max-width:100%;margin:1em auto;`
        : `display:inline-block;width:${bounds.width}px;height:${bounds.height}px;vertical-align:middle;`
      formula.replaceWith(image)
    } catch {
      formula.textContent = latex
    }
  }
}

const DOCX_INLINE_STYLE_PROPERTIES = [
  'background-color',
  'border-bottom-color',
  'border-bottom-style',
  'border-bottom-width',
  'border-collapse',
  'border-left-color',
  'border-left-style',
  'border-left-width',
  'border-right-color',
  'border-right-style',
  'border-right-width',
  'border-top-color',
  'border-top-style',
  'border-top-width',
  'color',
  'font-family',
  'font-size',
  'font-style',
  'font-weight',
  'line-height',
  'list-style-type',
  'margin-bottom',
  'margin-left',
  'margin-right',
  'margin-top',
  'max-width',
  'padding-bottom',
  'padding-left',
  'padding-right',
  'padding-top',
  'text-align',
  'text-decoration',
  'vertical-align',
  'white-space',
] as const

function inlineComputedStyles(root: HTMLElement): void {
  const elements = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))]
  for (const element of elements) {
    const computed = getComputedStyle(element)
    for (const property of DOCX_INLINE_STYLE_PROPERTIES) {
      const value = computed.getPropertyValue(property)
      if (value) element.style.setProperty(property, value)
    }
  }
}

function createMermaidNodeView(node: ProseMirrorNode, onOpenPreview?: (preview: EditorPreview) => void) {
  const dom = document.createElement('div')
  const toolbar = document.createElement('div')
  const label = document.createElement('span')
  const actionGroup = document.createElement('div')
  const viewButton = document.createElement('button')
  const editButton = document.createElement('button')
  const preview = document.createElement('div')
  const source = document.createElement('code')
  let sourceVisible = false
  let renderVersion = 0
  let renderedNode = node

  dom.className = 'mermaid-block'
  dom.setAttribute('data-diagram', 'mermaid')
  toolbar.className = 'mermaid-toolbar'
  label.className = 'mermaid-label'
  label.textContent = '流程图'
  actionGroup.className = 'mermaid-actions'

  viewButton.type = 'button'
  viewButton.className = 'mermaid-tool-button'
  viewButton.setAttribute('contenteditable', 'false')
  viewButton.setAttribute('aria-label', '全屏查看流程图')
  viewButton.textContent = '查看大图'
  viewButton.addEventListener('mousedown', (event) => event.preventDefault())
  viewButton.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    const svg = preview.querySelector('svg')
    if (svg instanceof SVGElement && onOpenPreview) {
      const { markup, width, height } = prepareSvgForPreview(svg)
      onOpenPreview({ kind: 'svg', markup, title: '流程图', width, height })
    }
  })

  editButton.type = 'button'
  editButton.className = 'mermaid-tool-button'
  editButton.setAttribute('contenteditable', 'false')
  editButton.setAttribute('aria-label', '编辑流程图源码')
  editButton.textContent = '编辑源码'
  editButton.addEventListener('mousedown', (event) => event.preventDefault())
  editButton.addEventListener('click', (event) => {
    event.preventDefault()
    event.stopPropagation()
    setSourceVisibility(!sourceVisible)
  })

  actionGroup.append(viewButton, editButton)

  preview.className = 'mermaid-preview'
  preview.setAttribute('contenteditable', 'false')
  preview.setAttribute('role', 'img')
  preview.setAttribute('aria-label', 'Mermaid 流程图')
  source.className = 'mermaid-source language-mermaid'
  source.setAttribute('spellcheck', 'false')

  const setSourceVisibility = (visible: boolean) => {
    sourceVisible = visible
    dom.classList.toggle('is-source-visible', visible)
    editButton.textContent = visible ? '隐藏源码' : '编辑源码'
  }

  const renderPreview = (currentNode: ProseMirrorNode) => {
    const definition = currentNode.textContent.trim()
    const currentVersion = ++renderVersion
    source.className = 'mermaid-source language-mermaid'

    if (!definition) {
      preview.className = 'mermaid-preview is-empty'
      preview.textContent = '切换到源码模式，输入 Mermaid 流程图代码。'
      return
    }

    preview.className = 'mermaid-preview is-loading'
    preview.textContent = '正在渲染流程图…'
    initializeMermaidForTheme(isDarkUiActive())
    void mermaid.render(`mermaid-diagram-${++mermaidDiagramId}`, definition).then(({ svg, bindFunctions }) => {
      if (currentVersion !== renderVersion) return
      preview.className = 'mermaid-preview'
      preview.innerHTML = svg
      bindFunctions?.(preview)
    }).catch(() => {
      if (currentVersion !== renderVersion) return
      preview.className = 'mermaid-preview has-error'
      preview.textContent = '流程图语法有误，请点击“编辑源码”检查。'
    })
  }

  toolbar.append(label, actionGroup)
  dom.append(toolbar, preview, source)
  renderPreview(node)

  const appShell = document.querySelector('.app-shell')
  let lastDark = isDarkUiActive()
  const themeObserver = appShell
    ? new MutationObserver(() => {
        const nextDark = isDarkUiActive()
        if (nextDark === lastDark) return
        lastDark = nextDark
        renderPreview(renderedNode)
      })
    : null
  themeObserver?.observe(appShell!, { attributes: true, attributeFilter: ['class'] })

  return {
    dom,
    contentDOM: source,
    update: (nextNode: ProseMirrorNode) => {
      if (nextNode.type !== node.type) return false
      if (nextNode.attrs.language?.trim().toLowerCase() !== 'mermaid') return false
      if (nextNode.eq(renderedNode)) return true
      renderedNode = nextNode
      renderPreview(nextNode)
      return true
    },
    destroy: () => {
      // 文档切换/节点销毁时作废进行中的 mermaid 渲染，避免在已分离 DOM 上继续写入
      themeObserver?.disconnect()
      renderVersion += 1
    },
    ignoreMutation: (mutation: MutationRecord) => {
      if (mutation.type === 'selection') return false
      return !source.contains(mutation.target)
    },
  }
}

const MarkdownEditorImpl = forwardRef<EditorCommands, MarkdownEditorProps>(function MarkdownEditor(
  { markdown, mode, workspaceRoot, scrollPositionKey, enableTypewriter = false, focusMode = false, onMarkdownChange, onSourceChange, onCursorChange, onDropImage, onOpenPreview, onNavigateLink, onRunCode },
  ref,
) {
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; items: ContextMenuItem[] } | null>(null)
  const sourceRef = useRef<HTMLTextAreaElement>(null)
  const sourceGutterRef = useRef<HTMLDivElement>(null)
  const tiptapEditorRef = useRef<Editor | null>(null)
  const cancelScrollRestoreRef = useRef<(() => void) | null>(null)
  const cursorFrameRef = useRef<number | null>(null)
  const lastEditorMarkdownRef = useRef(markdown)
  const onMarkdownChangeRef = useRef(onMarkdownChange)
  const onSourceChangeRef = useRef(onSourceChange)
  const onDropImageRef = useRef(onDropImage)
  const onOpenPreviewRef = useRef(onOpenPreview)
  const onNavigateLinkRef = useRef(onNavigateLink)
  const onRunCodeRef = useRef(onRunCode)
  const workspaceRootRef = useRef(workspaceRoot)
  onMarkdownChangeRef.current = onMarkdownChange
  onSourceChangeRef.current = onSourceChange
  onDropImageRef.current = onDropImage
  onOpenPreviewRef.current = onOpenPreview
  onNavigateLinkRef.current = onNavigateLink
  onRunCodeRef.current = onRunCode
  workspaceRootRef.current = workspaceRoot
  const scrollPositionKeyRef = useRef(scrollPositionKey)
  scrollPositionKeyRef.current = scrollPositionKey

  const lowlight = useMemo(() => createLowlight(common), [])
  const extensions = useMemo(() => [
    StarterKit.configure({
      codeBlock: false,
      link: {
        openOnClick: false,
        autolink: true,
        linkOnPaste: true,
        shouldAutoLink: (value) => shouldAutoLinkTarget(value),
      },
    }),
    CodeBlockLowlight.configure({ lowlight }).extend({
      addNodeView() {
        return ({ node, getPos, editor: tiptapEditor }) => {
          if (node.attrs.language?.trim().toLowerCase() === 'mermaid') {
            return createMermaidNodeView(node, (previewData) => onOpenPreviewRef.current(previewData))
          }

          let currentNode = node
          let renderedNode = node

          const dom = document.createElement('div')
          dom.className = 'code-block-wrapper'

          const pre = document.createElement('pre')

          const gutter = document.createElement('div')
          gutter.className = 'code-line-numbers'
          gutter.setAttribute('aria-hidden', 'true')
          gutter.setAttribute('contenteditable', 'false')

          const code = document.createElement('code')
          code.className = node.attrs.language ? `language-${node.attrs.language}` : ''
          code.setAttribute('spellcheck', 'false')

          const toolbar = document.createElement('div')
          toolbar.className = 'code-block-toolbar'
          toolbar.setAttribute('contenteditable', 'false')

          const langSelect = document.createElement('select')
          langSelect.className = 'code-lang-badge code-lang-select'
          langSelect.setAttribute('aria-label', '选择代码块语言')
          langSelect.setAttribute('contenteditable', 'false')

          const commonLangs = [
            ['', 'Text'],
            ['javascript', 'JavaScript'],
            ['typescript', 'TypeScript'],
            ['python', 'Python'],
            ['rust', 'Rust'],
            ['go', 'Go'],
            ['java', 'Java'],
            ['c', 'C'],
            ['cpp', 'C++'],
            ['html', 'HTML'],
            ['css', 'CSS'],
            ['json', 'JSON'],
            ['yaml', 'YAML'],
            ['bash', 'Bash'],
            ['powershell', 'PowerShell'],
            ['sql', 'SQL'],
            ['markdown', 'Markdown'],
            ['mermaid', 'Mermaid'],
          ]
          for (const [value, label] of commonLangs) {
            const opt = document.createElement('option')
            opt.value = value
            opt.textContent = label
            langSelect.append(opt)
          }

          const syncLangSelect = (lang?: string | null) => {
            const normalized = (lang ?? '').trim().toLowerCase()
            if (normalized && !Array.from(langSelect.options).some((o) => o.value === normalized)) {
              const customOpt = document.createElement('option')
              customOpt.value = normalized
              customOpt.textContent = formatLanguage(normalized)
              langSelect.append(customOpt)
            }
            langSelect.value = normalized
          }
          syncLangSelect(node.attrs.language)

          langSelect.addEventListener('mousedown', (event) => event.stopPropagation())
          langSelect.addEventListener('change', () => {
            const pos = typeof getPos === 'function' ? getPos() : undefined
            if (typeof pos !== 'number') return
            const nextLang = langSelect.value || null
            const tr = tiptapEditor.state.tr.setNodeMarkup(pos, undefined, {
              ...currentNode.attrs,
              language: nextLang,
            })
            tiptapEditor.view.dispatch(tr)
          })

          const runButton = document.createElement('button')
          runButton.type = 'button'
          runButton.className = 'code-action-button code-run-btn'
          runButton.setAttribute('contenteditable', 'false')
          runButton.textContent = '▶ 运行'

          const copyButton = document.createElement('button')
          copyButton.type = 'button'
          copyButton.className = 'code-action-button code-copy-button'
          copyButton.setAttribute('aria-label', '复制代码')
          copyButton.setAttribute('contenteditable', 'false')
          copyButton.textContent = '📋 复制'
          copyButton.addEventListener('mousedown', (event) => event.preventDefault())
          copyButton.addEventListener('click', (event) => {
            event.preventDefault()
            event.stopPropagation()
            void copyText(code.textContent ?? '').then(() => {
              copyButton.textContent = '已复制'
              window.setTimeout(() => { copyButton.textContent = '📋 复制' }, 1200)
            }).catch(() => {
              copyButton.textContent = '复制失败'
              window.setTimeout(() => { copyButton.textContent = '📋 复制' }, 1200)
            })
          })

          toolbar.append(langSelect, runButton, copyButton)
          pre.append(gutter, code, toolbar)
          dom.append(pre)

          const triggerRun = () => {
            const snippet = currentNode.textContent || code.textContent || ''
            if (!snippet.trim()) return
            onRunCodeRef.current?.(currentNode.attrs.language || 'text', snippet, workspaceRootRef.current || undefined)
          }

          runButton.addEventListener('mousedown', (event) => event.preventDefault())
          runButton.addEventListener('click', (event) => {
            event.preventDefault()
            event.stopPropagation()
            triggerRun()
          })
          code.addEventListener('keydown', (event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
              event.preventDefault()
              event.stopPropagation()
              triggerRun()
            }
          })

          const updateLineNumbers = (currentNode: typeof node) => {
            const lines = currentNode.textContent.split(/\r?\n/)
            const lineCount = Math.max(1, lines.at(-1) === '' ? lines.length - 1 : lines.length)
            gutter.replaceChildren(...Array.from({ length: lineCount }, (_, index) => {
              const lineNumber = document.createElement('span')
              lineNumber.textContent = String(index + 1)
              return lineNumber
            }))
            code.className = currentNode.attrs.language ? `language-${currentNode.attrs.language}` : ''
          }

          updateLineNumbers(node)

          return {
            dom,
            contentDOM: code,
            update: (nextNode: typeof node) => {
              if (nextNode.type !== node.type) return false
              if (nextNode.attrs.language?.trim().toLowerCase() === 'mermaid') return false
              currentNode = nextNode
              syncLangSelect(nextNode.attrs.language)
              if (nextNode.eq(renderedNode)) return true
              renderedNode = nextNode
              updateLineNumbers(nextNode)
              return true
            },
            ignoreMutation: (mutation: MutationRecord) => {
              if (mutation.type === 'selection') return false
              return !code.contains(mutation.target)
            },
            destroy: () => {
              // 运行已迁移至代码运行对话框；无内嵌进程需要在此取消
            },
          }
        }
      },
    }),
    Markdown,
    Image.configure({ allowBase64: true }),
    Placeholder.configure({ placeholder: '开始写作，输入 # 创建标题，或输入 / 插入模块…' }),
    Table.configure({ resizable: true }),
    TableRow,
    TableHeader,
    TableCell,
    TaskList,
    TaskItem.configure({ nested: true }),
    Typography,
    Highlight,
    Mathematics.configure({
      katex: {
        throwOnError: false,
      },
    }),
  ], [lowlight])

  const editor = useEditor({
    extensions,
    content: markdownForEditor(markdown, workspaceRoot),
    contentType: 'markdown',
    shouldRerenderOnTransaction: false,
    editorProps: {
      attributes: {
        class: 'tiptap-editor',
        spellcheck: 'true',
      },
      handleDOMEvents: {
        click: (_view, event) => {
          const target = event.target
          if (!(target instanceof Element)) return false

          const link = target.closest('a')
          if (link instanceof HTMLAnchorElement) {
            const href = link.getAttribute('href')
            if (href) {
              event.preventDefault()
              event.stopPropagation()
              onNavigateLinkRef.current?.(href)
              return true
            }
          }

          const image = target.closest('img')
          if (image instanceof HTMLImageElement) {
            event.preventDefault()
            onOpenPreviewRef.current({ kind: 'image', src: image.currentSrc || image.src, alt: image.alt || '图片' })
            return true
          }

          const diagram = target.closest('[data-diagram="mermaid"]')
          const svg = diagram?.querySelector('svg')
          if (svg instanceof SVGElement) {
            event.preventDefault()
            const { markup, width, height } = prepareSvgForPreview(svg)
            onOpenPreviewRef.current({ kind: 'svg', markup, title: '流程图', width, height })
            return true
          }

          return false
        },
        contextmenu: (view, event) => {
          event.preventDefault()
          const target = event.target
          if (!(target instanceof Element)) return false

          const { from, to, empty } = view.state.selection
          const selectedText = empty ? '' : view.state.doc.textBetween(from, to, ' ')
          const cell = target.closest('td, th')
          const link = target.closest('a')
          const img = target.closest('img')
          const diagram = target.closest('[data-diagram="mermaid"]')

          const items: ContextMenuItem[] = []

          // 1. 文本选中状态：格式化与剪贴板
          if (selectedText.trim()) {
            items.push(
              {
                id: 'cut',
                label: '剪切',
                icon: <Scissors size={14} />,
                shortcut: 'Ctrl+X',
                onClick: () => {
                  void copyText(selectedText)
                  view.dispatch(view.state.tr.deleteSelection())
                },
              },
              {
                id: 'copy',
                label: '复制',
                icon: <Copy size={14} />,
                shortcut: 'Ctrl+C',
                onClick: () => void copyText(selectedText),
              },
              { type: 'separator' },
              {
                id: 'bold',
                label: '加粗',
                icon: <Bold size={14} />,
                shortcut: 'Ctrl+B',
                onClick: () => editor?.chain().focus().toggleBold().run(),
              },
              {
                id: 'italic',
                label: '斜体',
                icon: <Italic size={14} />,
                shortcut: 'Ctrl+I',
                onClick: () => editor?.chain().focus().toggleItalic().run(),
              },
              {
                id: 'code',
                label: '行内代码',
                icon: <Code size={14} />,
                shortcut: 'Ctrl+E',
                onClick: () => editor?.chain().focus().toggleCode().run(),
              },
              {
                id: 'h1',
                label: '设为一级标题',
                icon: <Heading1 size={14} />,
                shortcut: 'Ctrl+Alt+1',
                onClick: () => editor?.chain().focus().toggleHeading({ level: 1 }).run(),
              },
              {
                id: 'h2',
                label: '设为二级标题',
                icon: <Heading2 size={14} />,
                shortcut: 'Ctrl+Alt+2',
                onClick: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(),
              },
            )
          } else if (cell instanceof HTMLElement) {
            // 2. 表格单元格上下文
            const position = Math.min(view.posAtDOM(cell, 0) + 1, view.state.doc.content.size)
            view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(position))))

            items.push(
              { type: 'header', label: '表格操作', icon: <TableIcon size={14} /> },
              {
                id: 'table-add-row-before',
                label: '上方插入行',
                onClick: () => editor?.chain().focus().addRowBefore().run(),
              },
              {
                id: 'table-add-row-after',
                label: '下方插入行',
                onClick: () => editor?.chain().focus().addRowAfter().run(),
              },
              {
                id: 'table-del-row',
                label: '删除当前行',
                onClick: () => editor?.chain().focus().deleteRow().run(),
              },
              { type: 'separator' },
              {
                id: 'table-add-col-before',
                label: '左侧插入列',
                onClick: () => editor?.chain().focus().addColumnBefore().run(),
              },
              {
                id: 'table-add-col-after',
                label: '右侧插入列',
                onClick: () => editor?.chain().focus().addColumnAfter().run(),
              },
              {
                id: 'table-del-col',
                label: '删除当前列',
                onClick: () => editor?.chain().focus().deleteColumn().run(),
              },
              { type: 'separator' },
              {
                id: 'table-merge',
                label: '合并/拆分单元格',
                onClick: () => {
                  if (editor?.can().mergeCells()) editor.chain().focus().mergeCells().run()
                  else editor?.chain().focus().splitCell().run()
                },
              },
              {
                id: 'table-header',
                label: '切换标题行',
                onClick: () => editor?.chain().focus().toggleHeaderRow().run(),
              },
              { type: 'separator' },
              {
                id: 'table-delete',
                label: '删除表格',
                icon: <Trash2 size={14} />,
                danger: true,
                onClick: () => editor?.chain().focus().deleteTable().run(),
              },
            )
          } else if (link instanceof HTMLAnchorElement) {
            // 3. 超链接上下文
            const href = link.getAttribute('href') || ''
            items.push(
              { type: 'header', label: '超链接', icon: <Link size={14} /> },
              {
                id: 'open-link',
                label: '打开链接',
                icon: <ExternalLink size={14} />,
                onClick: () => onNavigateLinkRef.current?.(href),
              },
              {
                id: 'copy-link',
                label: '复制链接地址',
                icon: <Copy size={14} />,
                onClick: () => void copyText(href),
              },
              {
                id: 'remove-link',
                label: '取消超链接',
                icon: <Unlink size={14} />,
                onClick: () => editor?.chain().focus().unsetLink().run(),
              },
            )
          } else if (img instanceof HTMLImageElement) {
            // 4. 图片上下文
            const src = img.currentSrc || img.src
            const alt = img.alt || '图片'
            items.push(
              { type: 'header', label: '图片', icon: <ImageIcon size={14} /> },
              {
                id: 'preview-image',
                label: '查看大图',
                icon: <Maximize2 size={14} />,
                onClick: () => onOpenPreviewRef.current({ kind: 'image', src, alt }),
              },
              {
                id: 'copy-image-md',
                label: '复制图片 Markdown 引用',
                icon: <Copy size={14} />,
                onClick: () => void copyText(`![${alt}](${img.getAttribute('src') || src})`),
              },
            )
          } else if (diagram instanceof HTMLElement) {
            // 5. 流程图上下文
            const svg = diagram.querySelector('svg')
            items.push(
              { type: 'header', label: '流程图', icon: <Workflow size={14} /> },
              ...(svg instanceof SVGElement ? [{
                id: 'preview-diagram',
                label: '全屏查看流程图',
                icon: <Maximize2 size={14} />,
                onClick: () => {
                  const { markup, width, height } = prepareSvgForPreview(svg)
                  onOpenPreviewRef.current({ kind: 'svg', markup, title: '流程图', width, height })
                },
              }] : []),
            )
          } else {
            // 6. 普通光标处（插入与常用工具）
            items.push(
              {
                id: 'paste',
                label: '粘贴',
                shortcut: 'Ctrl+V',
                onClick: async () => {
                  try {
                    const text = await navigator.clipboard.readText()
                    if (text) {
                      if (looksLikeMarkdown(text) && !editor?.isActive('codeBlock')) {
                        editor?.chain().focus().insertContent(text.replace(/\r\n?/g, '\n'), { contentType: 'markdown' }).run()
                      } else {
                        editor?.chain().focus().command(({ tr, dispatch }) => {
                          if (dispatch) tr.insertText(text)
                          return true
                        }).run()
                      }
                    }
                  } catch {
                    // ignore
                  }
                },
              },
              { type: 'separator' },
              { type: 'header', label: '快速插入' },
              {
                id: 'insert-table',
                label: '插入表格 (3×3)',
                icon: <TableIcon size={14} />,
                onClick: () => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
              },
              {
                id: 'insert-code',
                label: '插入代码块',
                icon: <Code size={14} />,
                onClick: () => editor?.chain().focus().toggleCodeBlock().run(),
              },
              {
                id: 'insert-mermaid',
                label: '插入流程图 (Mermaid)',
                icon: <Workflow size={14} />,
                onClick: () => editor?.chain().focus().setCodeBlock({ language: 'mermaid' }).insertContent('graph TD\n  A[开始] --> B(处理步骤)\n  B --> C{是否完成}\n  C -->|是| D[结束]\n  C -->|否| B').run(),
              },
              {
                id: 'insert-math',
                label: '插入数学公式 (KaTeX)',
                onClick: () => editor?.chain().focus().insertContent({ type: 'blockMath', attrs: { latex: 'E = mc^2' } }).run(),
              },
              {
                id: 'insert-hr',
                label: '插入分割线',
                onClick: () => editor?.chain().focus().setHorizontalRule().run(),
              },
              {
                id: 'insert-quote',
                label: '插入引用块',
                onClick: () => editor?.chain().focus().toggleBlockquote().run(),
              },
              { type: 'separator' },
              {
                id: 'undo',
                label: '撤销',
                icon: <Undo2 size={14} />,
                shortcut: 'Ctrl+Z',
                onClick: () => editor?.chain().focus().undo().run(),
              },
              {
                id: 'redo',
                label: '重做',
                icon: <Redo2 size={14} />,
                shortcut: 'Ctrl+Y',
                onClick: () => editor?.chain().focus().redo().run(),
              },
              {
                id: 'select-all',
                label: '全选',
                shortcut: 'Ctrl+A',
                onClick: () => editor?.chain().focus().selectAll().run(),
              },
            )
          }

          setContextMenu({ x: event.clientX, y: event.clientY, items })
          return true
        },
        drop: (_view, event) => {
          const file = event.dataTransfer?.files[0]
          if (!file?.path || !file.type.startsWith('image/')) return false
          event.preventDefault()
          onDropImageRef.current(file.path)
          return true
        },
        paste: (view, event) => {
          const file = Array.from(event.clipboardData?.files ?? [])[0]
          if (file && file.type.startsWith('image/')) {
            event.preventDefault()
            if (file.path) {
              onDropImageRef.current(file.path)
            } else {
              const reader = new FileReader()
              reader.onload = () => {
                const dataUrl = typeof reader.result === 'string' ? reader.result : ''
                if (dataUrl) {
                  tiptapEditorRef.current?.chain().focus().setImage({ src: dataUrl, alt: file.name || 'image' }).run()
                }
              }
              reader.readAsDataURL(file)
            }
            return true
          }

          // Inside code blocks, keep raw plain-text paste
          const { $from } = view.state.selection
          if ($from.parent.type.name === 'codeBlock') return false

          const md = getMarkdownFromClipboard(event.clipboardData)
          if (md && tiptapEditorRef.current) {
            event.preventDefault()
            tiptapEditorRef.current.chain().focus().insertContent(md, { contentType: 'markdown' }).run()
            return true
          }
          return false
        },
      },
    },
    onUpdate: ({ editor: updatedEditor }) => {
      const nextMarkdown = markdownFromEditor(updatedEditor.getMarkdown(), workspaceRootRef.current)
      lastEditorMarkdownRef.current = nextMarkdown
      onMarkdownChangeRef.current(nextMarkdown)
    },
    onSelectionUpdate: ({ editor: updatedEditor }) => {
      if (cursorFrameRef.current !== null) return
      cursorFrameRef.current = window.requestAnimationFrame(() => {
        cursorFrameRef.current = null
        const position = updatedEditor.state.selection.from
        const textBefore = updatedEditor.state.doc.textBetween(0, position, '\n', '\n')
        const lines = textBefore.split('\n')
        onCursorChange({ line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 })
      })
    },
  })

  tiptapEditorRef.current = editor

  const getScrollTarget = useCallback((): HTMLElement | null => {
    if (!scrollPositionKeyRef.current) return null
    if (mode === 'source') {
      return (sourceRef.current?.closest('.editor-scroll') as HTMLElement | null) ?? sourceRef.current
    }
    const dom = editor?.view.dom
    return dom ? (dom.closest('.editor-scroll') as HTMLElement | null) : null
  }, [editor, mode])

  const getCurrentSearchMatches = useCallback((query: string, options: TextSearchOptions): EditorSearchMatch[] => {
    if (!query) return []
    if (mode === 'source') {
      return findTextMatches(sourceRef.current?.value ?? markdown, query, options)
        .map((match) => ({ ...match, from: match.start, to: match.end }))
    }
    return editor ? findEditorSearchMatches(editor, query, options) : []
  }, [editor, markdown, mode])

  const selectSearchMatch = useCallback((matches: EditorSearchMatch[], backwards: boolean) => {
    if (!matches.length) return null
    const source = mode === 'source' ? sourceRef.current : null
    const selectionFrom = source?.selectionStart ?? editor?.state.selection.from ?? 0
    const selectionTo = source?.selectionEnd ?? editor?.state.selection.to ?? selectionFrom
    const selectedIndex = matches.findIndex((match) => match.from === selectionFrom && match.to === selectionTo)
    let index = -1

    if (selectedIndex >= 0) {
      index = (selectedIndex + (backwards ? -1 : 1) + matches.length) % matches.length
    } else if (backwards) {
      for (let candidate = matches.length - 1; candidate >= 0; candidate -= 1) {
        if (matches[candidate].to <= selectionFrom) {
          index = candidate
          break
        }
      }
      if (index < 0) index = matches.length - 1
    } else {
      index = matches.findIndex((match) => match.from >= selectionTo)
      if (index < 0) index = 0
    }

    const match = matches[index]
    if (source) {
      source.focus()
      source.setSelectionRange(match.from, match.to)
      const matchLine = source.value.slice(0, match.from).split('\n').length
      scrollSourceLineIntoView(source, matchLine)
    } else {
      editor?.chain().setTextSelection({ from: match.from, to: match.to }).scrollIntoView().focus().run()
    }
    return { index: index + 1, total: matches.length, match }
  }, [editor, mode])

  useEffect(() => {
    if (!enableTypewriter) return

    if (mode === 'source') {
      const source = sourceRef.current
      if (!source) return
      const centerLine = () => {
        const lineNumber = source.value.slice(0, source.selectionStart).split('\n').length
        const lineHeight = Number.parseFloat(getComputedStyle(source).lineHeight) || 24
        const desiredTop = (lineNumber - 1) * lineHeight - (source.clientHeight - lineHeight) / 2
        source.scrollTop = Math.max(0, desiredTop)
      }
      source.addEventListener('click', centerLine)
      source.addEventListener('keyup', centerLine)
      source.addEventListener('input', centerLine)
      centerLine()
      return () => {
        source.removeEventListener('click', centerLine)
        source.removeEventListener('keyup', centerLine)
        source.removeEventListener('input', centerLine)
      }
    }

    if (!editor) return
    const centerSelection = () => {
      try {
        const position = editor.state.selection.head
        const coordinates = editor.view.coordsAtPos(position)
        const container = editor.view.dom.closest('.editor-scroll')
        if (!(container instanceof HTMLElement)) return
        const bounds = container.getBoundingClientRect()
        const targetTop = container.scrollTop + coordinates.top - bounds.top - container.clientHeight / 2
        container.scrollTo({ top: Math.max(0, targetTop), behavior: 'auto' })
      } catch {
        // Ignore selection positions that are not currently measurable.
      }
    }
    editor.on('selectionUpdate', centerSelection)
    editor.on('update', centerSelection)
    centerSelection()
    return () => {
      editor.off('selectionUpdate', centerSelection)
      editor.off('update', centerSelection)
    }
  }, [editor, enableTypewriter, mode])

  useEffect(() => {
    if (!editor) return
    const root = editor.view.dom
    const updateFocusedBlock = () => {
      const blocks = Array.from(root.children)
      blocks.forEach((block) => block.classList.remove('is-focus-current'))
      if (!focusMode || mode !== 'wysiwyg') return
      const resolved = editor.state.doc.resolve(editor.state.selection.from)
      const depth = resolved.depth
      const blockPosition = depth > 0 ? resolved.before(depth) : 0
      const blockDom = editor.view.nodeDOM(blockPosition)
      const element = blockDom instanceof HTMLElement ? blockDom : blockDom?.parentElement
      const topLevelBlock = element?.closest('.tiptap-editor > *')
      if (topLevelBlock instanceof HTMLElement) topLevelBlock.classList.add('is-focus-current')
    }
    updateFocusedBlock()
    editor.on('selectionUpdate', updateFocusedBlock)
    editor.on('update', updateFocusedBlock)
    return () => {
      editor.off('selectionUpdate', updateFocusedBlock)
      editor.off('update', updateFocusedBlock)
      Array.from(root.children).forEach((block) => block.classList.remove('is-focus-current'))
    }
  }, [editor, focusMode, mode])

  type SlashCommandDef = {
    id: string
    label: string
    hint: string
    keywords: string
    icon: typeof Heading1
    run: (ed: Editor) => void
  }

  const slashCommands = useMemo<SlashCommandDef[]>(() => [
    { id: 'h1', label: '一级标题', hint: 'H1', keywords: 'h1 heading title 标题', icon: Heading1, run: (ed) => ed.chain().focus().setHeading({ level: 1 }).run() },
    { id: 'h2', label: '二级标题', hint: 'H2', keywords: 'h2 heading 标题', icon: Heading2, run: (ed) => ed.chain().focus().setHeading({ level: 2 }).run() },
    { id: 'h3', label: '三级标题', hint: 'H3', keywords: 'h3 heading 标题', icon: Heading3, run: (ed) => ed.chain().focus().setHeading({ level: 3 }).run() },
    { id: 'bullet', label: '无序列表', hint: '- ', keywords: 'list bullet ul 列表', icon: List, run: (ed) => ed.chain().focus().toggleBulletList().run() },
    { id: 'ordered', label: '有序列表', hint: '1.', keywords: 'list ordered ol 编号', icon: ListOrdered, run: (ed) => ed.chain().focus().toggleOrderedList().run() },
    { id: 'task', label: '任务列表', hint: '[ ]', keywords: 'todo task check 待办', icon: CheckSquare, run: (ed) => ed.chain().focus().toggleTaskList().run() },
    { id: 'quote', label: '引用块', hint: '>', keywords: 'quote blockquote 引用', icon: Quote, run: (ed) => ed.chain().focus().toggleBlockquote().run() },
    { id: 'code', label: '代码块', hint: '```', keywords: 'code block 代码', icon: Code, run: (ed) => ed.chain().focus().toggleCodeBlock().run() },
    { id: 'mermaid', label: 'Mermaid 流程图', hint: 'graph', keywords: 'mermaid diagram chart 流程图', icon: Workflow, run: (ed) => ed.chain().focus().setCodeBlock({ language: 'mermaid' }).insertContent('graph TD\n  A[开始] --> B[结束]').run() },
    { id: 'math', label: '数学公式块', hint: '$$', keywords: 'math katex latex 公式', icon: Sigma, run: (ed) => ed.chain().focus().insertContent({ type: 'blockMath', attrs: { latex: 'E = mc^2' } }).run() },
    { id: 'table', label: '插入表格', hint: '3×3', keywords: 'table grid 表格', icon: TableIcon, run: (ed) => ed.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { id: 'hr', label: '分割线', hint: '---', keywords: 'hr divider line 分割线', icon: Minus, run: (ed) => ed.chain().focus().setHorizontalRule().run() },
  ], [])

  const [bubbleState, setBubbleState] = useState<{
    x: number
    y: number
    text: string
    bold: boolean
    italic: boolean
    strike: boolean
    highlight: boolean
    code: boolean
    link: boolean
    blockquote: boolean
  } | null>(null)
  const [bubbleLinkOpen, setBubbleLinkOpen] = useState(false)
  const [bubbleLinkValue, setBubbleLinkValue] = useState('https://')

  const [slashState, setSlashState] = useState<{
    x: number
    y: number
    from: number
    to: number
    query: string
    index: number
  } | null>(null)

  const [tableBarPos, setTableBarPos] = useState<{ x: number; y: number } | null>(null)

  const alignCurrentTableColumn = useCallback((alignment: 'left' | 'center' | 'right') => {
    if (!editor) return
    const { $from } = editor.state.selection
    let tableDepth = $from.depth
    let cellDepth = $from.depth
    while (tableDepth > 0 && $from.node(tableDepth).type.name !== 'table') tableDepth -= 1
    while (cellDepth > 0 && !['tableCell', 'tableHeader'].includes($from.node(cellDepth).type.name)) cellDepth -= 1
    if (tableDepth === 0 || cellDepth === 0) return

    const table = $from.node(tableDepth)
    const tableStart = $from.start(tableDepth)
    const cellStart = $from.before(cellDepth)
    const tableMap = TableMap.get(table)
    const column = tableMap.findCell(cellStart - tableStart).left
    const cellPositions = new Set<number>()
    const transaction = editor.state.tr

    for (let row = 0; row < tableMap.height; row += 1) {
      const cellPosition = tableStart + tableMap.map[row * tableMap.width + column]
      if (cellPositions.has(cellPosition)) continue
      cellPositions.add(cellPosition)
      const cell = transaction.doc.nodeAt(cellPosition)
      if (!cell || cell.attrs.align === alignment) continue
      transaction.setNodeMarkup(cellPosition, undefined, { ...cell.attrs, align: alignment })
    }

    if (transaction.docChanged) editor.view.dispatch(transaction)
    editor.commands.focus()
  }, [editor])

  const filteredSlashCommands = useMemo(() => {
    if (!slashState) return []
    const q = slashState.query.trim().toLowerCase()
    if (!q) return slashCommands
    return slashCommands.filter(
      (cmd) => cmd.label.toLowerCase().includes(q) || cmd.keywords.toLowerCase().includes(q) || cmd.hint.toLowerCase().includes(q),
    )
  }, [slashCommands, slashState])

  const executeSlashCommand = useCallback((cmd: SlashCommandDef) => {
    if (!editor || !slashState) return
    editor.chain().focus().deleteRange({ from: slashState.from, to: slashState.to }).run()
    cmd.run(editor)
    setSlashState(null)
  }, [editor, slashState])

  useEffect(() => {
    if (!editor || mode !== 'wysiwyg') {
      setBubbleState(null)
      setSlashState(null)
      setTableBarPos(null)
      return
    }

    const syncFloatingUi = () => {
      const { from, to, empty } = editor.state.selection

      // 1. Bubble menu for non-empty text selection outside codeBlock
      if (!empty && !editor.isActive('codeBlock')) {
        const text = editor.state.doc.textBetween(from, to, ' ').trim()
        if (text) {
          try {
            const startCoords = editor.view.coordsAtPos(from)
            const endCoords = editor.view.coordsAtPos(to)
            const centerX = Math.max(170, Math.min(window.innerWidth - 170, (startCoords.left + endCoords.right) / 2))
            const topY = Math.max(54, Math.min(startCoords.top, endCoords.top) - 10)
            setBubbleState({
              x: centerX,
              y: topY,
              text,
              bold: editor.isActive('bold'),
              italic: editor.isActive('italic'),
              strike: editor.isActive('strike'),
              highlight: editor.isActive('highlight'),
              code: editor.isActive('code'),
              link: editor.isActive('link'),
              blockquote: editor.isActive('blockquote'),
            })
          } catch {
            setBubbleState(null)
          }
        } else {
          setBubbleState(null)
        }
      } else {
        setBubbleState(null)
        setBubbleLinkOpen(false)
      }

      // 2. Slash command detection when caret is in a paragraph starting with "/"
      if (empty && !editor.isActive('codeBlock')) {
        const $pos = editor.state.selection.$from
        const parent = $pos.parent
        if (parent.type.name === 'paragraph') {
          const textBefore = parent.textBetween(0, $pos.parentOffset, '\n')
          if (/^\/[^\s/]*$/.test(textBefore)) {
            try {
              const coords = editor.view.coordsAtPos(from)
              setSlashState((prev) => ({
                x: Math.min(window.innerWidth - 250, Math.max(16, coords.left)),
                y: Math.min(window.innerHeight - 280, coords.bottom + 6),
                from: from - textBefore.length,
                to: from,
                query: textBefore.slice(1),
                index: prev?.query === textBefore.slice(1) ? prev.index : 0,
              }))
            } catch {
              setSlashState(null)
            }
          } else {
            setSlashState(null)
          }
        } else {
          setSlashState(null)
        }
      } else {
        setSlashState(null)
      }

      // 3. Table quick bar
      if (editor.isActive('table')) {
        try {
          const domAt = editor.view.domAtPos(from)
          const nodeEl = domAt.node instanceof Element ? domAt.node : domAt.node.parentElement
          const tableEl = nodeEl?.closest('table')
          if (tableEl) {
            const rect = tableEl.getBoundingClientRect()
            setTableBarPos({
              x: Math.min(window.innerWidth - 260, Math.max(16, rect.right - 250)),
              y: Math.min(window.innerHeight - 72, rect.bottom + 6),
            })
          } else {
            setTableBarPos(null)
          }
        } catch {
          setTableBarPos(null)
        }
      } else {
        setTableBarPos(null)
      }
    }

    editor.on('selectionUpdate', syncFloatingUi)
    editor.on('update', syncFloatingUi)
    return () => {
      editor.off('selectionUpdate', syncFloatingUi)
      editor.off('update', syncFloatingUi)
    }
  }, [editor, mode])

  useEffect(() => {
    if (!slashState || filteredSlashCommands.length === 0) return
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        setSlashState((cur) => cur ? { ...cur, index: (cur.index + 1) % filteredSlashCommands.length } : null)
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        setSlashState((cur) => cur ? { ...cur, index: (cur.index - 1 + filteredSlashCommands.length) % filteredSlashCommands.length } : null)
      } else if (event.key === 'Enter') {
        event.preventDefault()
        const target = filteredSlashCommands[slashState.index] ?? filteredSlashCommands[0]
        if (target) executeSlashCommand(target)
      } else if (event.key === 'Escape') {
        event.preventDefault()
        setSlashState(null)
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [executeSlashCommand, filteredSlashCommands, slashState])

  // 滚动位置持久化：当前文档滚动时（rAF 节流）记录到 localStorage，按文档路径独立保存
  useEffect(() => {
    if (!scrollPositionKey) return
    const key = `markdown-desk-scroll:${scrollPositionKey.toLowerCase().replace(/\\/g, '/')}`
    const target = getScrollTarget()
    if (!target) return
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        const max = target.scrollHeight - target.clientHeight
        const ratio = max > 0 ? target.scrollTop / max : 0
        try {
          localStorage.setItem(key, String(Math.round(ratio * 10000) / 10000))
        } catch { /* localStorage 不可用则忽略 */ }
      })
    }
    target.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      target.removeEventListener('scroll', onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [scrollPositionKey, getScrollTarget])

  // 滚动位置恢复：切换文档/载入内容后延时多次应用，等待图片、Mermaid 等异步渲染抬高文档高度
  useEffect(() => {
    if (!scrollPositionKey) return
    let saved: number | null = null
    try {
      const raw = localStorage.getItem(`markdown-desk-scroll:${scrollPositionKey.toLowerCase().replace(/\\/g, '/')}`)
      const parsed = raw == null ? Number.NaN : Number.parseFloat(raw)
      if (Number.isFinite(parsed) && parsed > 0 && parsed < 1) saved = parsed
    } catch { /* localStorage 不可用则忽略 */ }
    if (saved == null) return

    let cancelled = false
    const timers: number[] = []
    const cancelRestore = () => {
      cancelled = true
      timers.forEach((timer) => window.clearTimeout(timer))
    }
    cancelScrollRestoreRef.current = cancelRestore

    const targetEl = getScrollTarget()
    const onUserInteract = () => cancelRestore()
    targetEl?.addEventListener('wheel', onUserInteract, { passive: true, once: true })
    targetEl?.addEventListener('touchstart', onUserInteract, { passive: true, once: true })
    window.addEventListener('keydown', onUserInteract, { passive: true, once: true })

    const apply = () => {
      if (cancelled) return
      const target = getScrollTarget()
      if (!target) return
      const previousBehavior = target.style.scrollBehavior
      target.style.scrollBehavior = 'auto'
      // 先跳到底部强制浏览器完成内容测量（content-visibility 惰性测量会导致 scrollHeight 偏低），
      // 再按比例落位到阅读位置
      target.scrollTop = target.scrollHeight
      target.scrollTop = (target.scrollHeight - target.clientHeight) * saved
      target.style.scrollBehavior = previousBehavior
    }
    ;[60, 300, 800, 1500, 2400].forEach((delay) => {
      timers.push(window.setTimeout(apply, delay))
    })
    return () => {
      cancelRestore()
      cancelScrollRestoreRef.current = null
      targetEl?.removeEventListener('wheel', onUserInteract)
      targetEl?.removeEventListener('touchstart', onUserInteract)
      window.removeEventListener('keydown', onUserInteract)
    }
  }, [scrollPositionKey, getScrollTarget])

  useEffect(() => () => {
    if (cursorFrameRef.current !== null) window.cancelAnimationFrame(cursorFrameRef.current)
  }, [])

  useEffect(() => {
    if (mode === 'source') setContextMenu(null)
  }, [mode])

  useEffect(() => {
    const closeFloating = () => {
      setContextMenu(null)
      setBubbleState(null)
      setSlashState(null)
      setTableBarPos(null)
    }
    window.addEventListener('resize', closeFloating)
    window.addEventListener('scroll', closeFloating, true)
    return () => {
      window.removeEventListener('resize', closeFloating)
      window.removeEventListener('scroll', closeFloating, true)
    }
  }, [])

  useEffect(() => {
    if (!editor || mode !== 'wysiwyg') return
    if (lastEditorMarkdownRef.current === markdown) return
    try {
      editor.commands.setContent(markdownForEditor(markdown, workspaceRoot), { emitUpdate: false, contentType: 'markdown' })
      // Reset ProseMirror undo history when loading a different document so Ctrl+Z cannot leak across tabs
      const freshState = EditorState.create({
        schema: editor.state.schema,
        plugins: editor.state.plugins,
        doc: editor.state.doc,
      })
      editor.view.updateState(freshState)
      lastEditorMarkdownRef.current = markdown
    } catch (error) {
      // 切换文档/载入内容解析失败：保留旧文档，避免渲染进程处于不一致状态；同时上报以便排查
      void window.desktop?.logToFile?.('error', 'Markdown 解析失败（setContent）', {
        message: error instanceof Error ? error.message : String(error),
        markdownChars: markdown.length,
        workspaceRoot,
      }).catch(() => undefined)
    }
  }, [editor, markdown, mode, workspaceRoot])

  const getHtmlForExport = useCallback(async (forceLight = false) => {
    const useDark = !forceLight && isDarkUiActive()
    const wrapper = document.createElement('div')
    wrapper.className = useDark ? 'app-shell theme-dark' : 'app-shell'
    wrapper.style.cssText = 'position:fixed;left:-100000px;top:0;width:880px;height:auto;overflow:visible;'
    const container = document.createElement('div')
    container.className = 'tiptap-editor docx-export-snapshot mojian-document'
    container.style.cssText = `width:880px;min-height:0;padding:48px;box-sizing:border-box;background:${useDark ? '#1e222a' : '#ffffff'};color:${useDark ? '#e5e7eb' : '#1f2937'};`
    container.innerHTML = editor?.getHTML() ?? ''
    wrapper.append(container)
    document.body.append(wrapper)

    try {
      initializeMermaidForTheme(useDark)
      const mermaidBlocks = Array.from(container.querySelectorAll('pre > code.language-mermaid'))
      for (const code of mermaidBlocks) {
        try {
          const { svg } = await mermaid.render(`mermaid-export-${++mermaidDiagramId}`, code.textContent ?? '')
          const diagram = document.createElement('div')
          diagram.className = 'mermaid-export'
          diagram.innerHTML = svg
          code.closest('pre')?.replaceWith(diagram)
        } catch {
          // Keep the source block in the export when a diagram cannot be rendered.
        }
      }

      const localImages = Array.from(container.querySelectorAll<HTMLImageElement>('img[src^="file://"]'))
      for (const imgEl of localImages) {
        try {
          const resp = await fetch(imgEl.src)
          if (!resp.ok) continue
          const blob = await resp.blob()
          const dataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result ?? ''))
            reader.onerror = () => reject(reader.error)
            reader.readAsDataURL(blob)
          })
          if (dataUrl) imgEl.src = dataUrl
        } catch {
          // Keep original src if local file cannot be fetched.
        }
      }

      await renderMathForExport(container)
      return container.innerHTML
    } finally {
      wrapper.remove()
    }
  }, [editor])

  const getHtmlForDocx = useCallback(async () => {
    const snapshot = document.createElement('div')
    snapshot.className = 'tiptap-editor docx-export-snapshot mojian-document'
    snapshot.style.cssText = 'position:fixed;left:-100000px;top:0;width:880px;min-height:0;padding:48px;box-sizing:border-box;'
    snapshot.innerHTML = await getHtmlForExport(true)
    document.body.append(snapshot)

    try {
      await document.fonts.ready
      const diagrams = Array.from(snapshot.querySelectorAll<SVGElement>('.mermaid-export svg'))
      for (const svg of diagrams) {
        const bounds = svg.getBoundingClientRect()
        const svgForWord = svg.cloneNode(true) as SVGElement
        svgForWord.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
        svgForWord.setAttribute('width', String(Math.max(1, Math.ceil(bounds.width))))
        svgForWord.setAttribute('height', String(Math.max(1, Math.ceil(bounds.height))))
        const dataUrl = `data:image/svg+xml;base64,${toBase64Utf8(svgForWord.outerHTML)}`
        const image = document.createElement('img')
        image.src = dataUrl
        image.alt = '流程图'
        image.width = Math.max(1, Math.ceil(bounds.width))
        image.height = Math.max(1, Math.ceil(bounds.height))
        image.style.cssText = `display:block;width:${Math.min(bounds.width, 880)}px;max-width:100%;height:auto;margin:1.5em auto;`
        svg.replaceWith(image)
      }

      inlineComputedStyles(snapshot)
      snapshot.style.removeProperty('position')
      snapshot.style.removeProperty('left')
      snapshot.style.removeProperty('top')
      snapshot.style.removeProperty('width')
      snapshot.style.removeProperty('min-height')
      snapshot.style.removeProperty('padding')
      snapshot.style.removeProperty('box-sizing')
      return snapshot.outerHTML
    } finally {
      snapshot.remove()
    }
  }, [getHtmlForExport])

  // 整篇 PNG：在离屏容器里渲染完整文档（不受视口高度限制），再按容器实际高度截图
  const getPngForExport = useCallback(async () => {
    const body = await getHtmlForExport()
    const wrapper = document.createElement('div')
    wrapper.className = 'app-shell mojian-document'
    wrapper.style.cssText = 'position:fixed;left:-100000px;top:0;width:880px;height:auto;overflow:visible;background:#ffffff;'
    const container = document.createElement('div')
    container.className = 'tiptap-editor mojian-document'
    // 编辑器正文本地启用 content-visibility: auto，离屏渲染时高度会被折叠，必须显式展开才能截取整篇
    container.style.cssText = 'width:880px;min-height:0;padding:48px;box-sizing:border-box;background:#ffffff;color:#1f2937;content-visibility:visible;'
    container.innerHTML = body
    Array.from(container.children).forEach((child) => {
      if (child instanceof HTMLElement) child.style.contentVisibility = 'visible'
    })
    wrapper.append(container)
    document.body.append(wrapper)

    try {
      await document.fonts.ready
      await new Promise((resolve) => window.requestAnimationFrame(resolve))
      return await toPng(container, {
        backgroundColor: '#ffffff',
        pixelRatio: 2,
        width: 880,
        height: Math.ceil(container.scrollHeight),
        style: { maxHeight: 'none', overflow: 'visible' },
      })
    } finally {
      wrapper.remove()
    }
  }, [getHtmlForExport])

  useImperativeHandle(ref, () => ({
    focus: () => {
      if (mode === 'source') sourceRef.current?.focus()
      else editor?.commands.focus()
    },
    loadMarkdown: (nextMarkdown) => {
      lastEditorMarkdownRef.current = nextMarkdown
      if (!editor) return
      editor.commands.setContent(markdownForEditor(nextMarkdown, workspaceRoot), { emitUpdate: false, contentType: 'markdown' })
      editor.view.updateState(EditorState.create({
        schema: editor.state.schema,
        plugins: editor.state.plugins,
        doc: editor.state.doc,
      }))
    },
    getHtml: () => editor?.getHTML() ?? '',
    getHtmlForExport,
    getHtmlForDocx,
    getPngForExport,
    toggleBold: () => editor?.chain().focus().toggleBold().run(),
    toggleItalic: () => editor?.chain().focus().toggleItalic().run(),
    toggleStrike: () => editor?.chain().focus().toggleStrike().run(),
    toggleHighlight: () => editor?.chain().focus().toggleHighlight().run(),
    toggleInlineCode: () => editor?.chain().focus().toggleCode().run(),
    undo: () => editor?.chain().focus().undo().run(),
    redo: () => editor?.chain().focus().redo().run(),
    setHeading: (level) => editor?.chain().focus().toggleHeading({ level }).run(),
    setParagraph: () => editor?.chain().focus().setParagraph().run(),
    setLink: (url) => editor?.chain().focus().setLink({ href: url }).run(),
    insertTable: () => editor?.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    toggleBulletList: () => editor?.chain().focus().toggleBulletList().run(),
    toggleOrderedList: () => editor?.chain().focus().toggleOrderedList().run(),
    toggleTaskList: () => editor?.chain().focus().toggleTaskList().run(),
    toggleBlockquote: () => editor?.chain().focus().toggleBlockquote().run(),
    toggleCodeBlock: () => editor?.chain().focus().toggleCodeBlock().run(),
    insertHorizontalRule: () => editor?.chain().focus().setHorizontalRule().run(),
    insertImage: (source, alt) => editor?.chain().focus().setImage({ src: source, alt }).run(),
    getSelection: () => {
      if (mode === 'source') {
        const source = sourceRef.current
        if (!source || source.selectionStart === source.selectionEnd) return null
        const text = source.value.slice(source.selectionStart, source.selectionEnd)
        if (!text.trim()) return null
        const textBefore = source.value.slice(0, source.selectionStart)
        const startLine = textBefore.split('\n').length
        return {
          text,
          startLine,
          endLine: startLine + text.split('\n').length - 1,
        }
      }
      if (!editor) return null
      const { from, to } = editor.state.selection
      if (from === to) return null
      const text = editor.state.doc.textBetween(from, to, '\n', '\n')
      if (!text.trim()) return null
      const textBefore = editor.state.doc.textBetween(0, from, '\n', '\n')
      const startLine = textBefore.split('\n').length
      return {
        text,
        startLine,
        endLine: startLine + text.split('\n').length - 1,
      }
    },
    replaceSelection: (replacement) => {
      if (mode === 'source') {
        const source = sourceRef.current
        if (!source) return
        const start = source.selectionStart
        const end = source.selectionEnd
        onSourceChangeRef.current(`${source.value.slice(0, start)}${replacement}${source.value.slice(end)}`)
        window.requestAnimationFrame(() => {
          source.focus()
          source.setSelectionRange(start, start + replacement.length)
        })
        return
      }
      editor?.chain().focus().deleteSelection().insertContent(replacement, { contentType: 'markdown' }).run()
    },
    replaceDocument: (replacement) => {
      if (mode === 'source') {
        const source = sourceRef.current
        if (!source) return
        onSourceChangeRef.current(replacement)
        window.requestAnimationFrame(() => source.focus())
        return
      }
      editor?.chain().focus().selectAll().insertContent(replacement, { contentType: 'markdown' }).run()
    },
    selectLine: (line) => {
      cancelScrollRestoreRef.current?.()
      if (mode === 'source') {
        const source = sourceRef.current
        if (!source) return
        selectSourceLine(source, line)
        return
      }
      if (!editor) return
      let currentLine = 1
      let targetPosition = editor.state.doc.content.size
      let targetElement: HTMLElement | null = null
      editor.state.doc.descendants((node, position) => {
        if (!node.isTextblock) return true
        if (currentLine >= line) {
          targetPosition = position + 1
          const domNode = editor.view.nodeDOM(position)
          targetElement = domNode instanceof HTMLElement ? domNode : domNode?.parentElement instanceof HTMLElement ? domNode.parentElement : null
          return false
        }
        currentLine += Math.max(1, node.textContent.split('\n').length)
        return false
      })
      editor.commands.setTextSelection(Math.min(targetPosition, editor.state.doc.content.size))
      editor.commands.focus()
      window.requestAnimationFrame(() => {
        targetElement?.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'center',
        })
      })
    },
    selectHeading: (headingIndex, sourceLine) => {
      if (mode === 'source') {
        const source = sourceRef.current
        if (!source) return
        selectSourceLine(source, sourceLine)
        return
      }
      if (!editor) return
      let currentHeading = 0
      let targetPosition: number | null = null
      editor.state.doc.descendants((node, position) => {
        if (node.type.name !== 'heading') return true
        if (currentHeading === headingIndex) {
          targetPosition = position
          return false
        }
        currentHeading += 1
        return true
      })
      if (targetPosition === null) return

      editor.commands.setTextSelection(Math.min(targetPosition + 1, editor.state.doc.content.size))
      editor.commands.focus()
      window.requestAnimationFrame(() => {
        const heading = Array.from(editor.view.dom.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'))[headingIndex]
        if (!(heading instanceof HTMLElement)) return
        heading.scrollIntoView({
          behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          block: 'center',
        })
      })
    },
    moveSection: (headingIndex, targetHeadingIndex, position) => {
      if (mode === 'source') {
        const source = sourceRef.current
        if (!source) return false
        const nextMarkdown = moveOutlineSection(source.value, headingIndex, targetHeadingIndex, position)
        if (nextMarkdown === null) return false
        source.focus()
        source.setSelectionRange(0, source.value.length)
        // 通过 execCommand 写入，使一次章节移动成为源码编辑器的单个撤销步骤
        return document.execCommand('insertText', false, nextMarkdown)
      }
      if (!editor) return false

      const doc = editor.state.doc
      const blocks: ProseMirrorNode[] = []
      doc.forEach((node) => { blocks.push(node) })
      const headingBlocks = blocks.flatMap((node, index) => (node.type.name === 'heading' ? [index] : []))
      const levelAt = (blockIndex: number) => blocks[blockIndex].attrs.level as number

      const sourceBlock = headingBlocks[headingIndex]
      const targetBlock = headingBlocks[targetHeadingIndex]
      if (sourceBlock === undefined || targetBlock === undefined || sourceBlock === targetBlock) return false
      if (levelAt(sourceBlock) !== levelAt(targetBlock)) return false

      // 章节止于下一个同级或更高级标题之前，因此被移动的章节自然带上全部子章节
      const sectionEnd = headingBlocks.find((index) => index > sourceBlock && levelAt(index) <= levelAt(sourceBlock)) ?? blocks.length
      const targetEnd = headingBlocks.find((index) => index > targetBlock && levelAt(index) <= levelAt(targetBlock)) ?? blocks.length
      if (targetBlock < sectionEnd && targetBlock > sourceBlock) return false

      const reordered = [...blocks]
      const section = reordered.splice(sourceBlock, sectionEnd - sourceBlock)
      const anchor = reordered.indexOf(blocks[position === 'after' ? targetEnd - 1 : targetBlock])
      if (anchor < 0) return false
      reordered.splice(position === 'after' ? anchor + 1 : anchor, 0, ...section)

      const transaction = editor.state.tr.replaceWith(0, doc.content.size, Fragment.fromArray(reordered))
      if (transaction.doc.eq(doc)) return false
      const movedStart = reordered.slice(0, reordered.indexOf(section[0])).reduce((total, node) => total + node.nodeSize, 0)
      transaction.setSelection(TextSelection.near(transaction.doc.resolve(Math.min(movedStart + 1, transaction.doc.content.size))))
      editor.view.dispatch(transaction)
      editor.commands.focus()
      return true
    },
    countSearchMatches: (query, options) => getCurrentSearchMatches(query, options).length,
    findText: (query, options, backwards = false) => {
      if (getSearchPatternError(query, options)) return null
      const result = selectSearchMatch(getCurrentSearchMatches(query, options), backwards)
      return result ? { index: result.index, total: result.total } : null
    },
    getSearchPatternError: (query, options) => getSearchPatternError(query, options),
    replaceCurrentSearchMatch: (query, replacement, options) => {
      if (!query || getSearchPatternError(query, options)) return false
      const matches = getCurrentSearchMatches(query, options)
      if (!matches.length) return false
      const source = mode === 'source' ? sourceRef.current : null
      const selectionFrom = source?.selectionStart ?? editor?.state.selection.from ?? 0
      const selectionTo = source?.selectionEnd ?? editor?.state.selection.to ?? selectionFrom
      const activeMatch = matches.find((match) => match.from === selectionFrom && match.to === selectionTo)
        ?? selectSearchMatch(matches, false)?.match
      if (!activeMatch) return false

      const replacementText = replaceTextMatch(activeMatch, query, replacement, options)
      if (source) {
        onSourceChangeRef.current(`${source.value.slice(0, activeMatch.from)}${replacementText}${source.value.slice(activeMatch.to)}`)
        window.requestAnimationFrame(() => {
          source.focus()
          source.setSelectionRange(activeMatch.from, activeMatch.from + replacementText.length)
        })
        return true
      }
      if (!editor) return false
      const transaction = editor.state.tr.insertText(replacementText, activeMatch.from, activeMatch.to)
      transaction.setSelection(TextSelection.create(transaction.doc, activeMatch.from, activeMatch.from + replacementText.length))
      editor.view.dispatch(transaction)
      editor.commands.focus()
      return true
    },
    replaceAllSearchMatches: (query, replacement, options) => {
      if (!query || getSearchPatternError(query, options)) return 0
      const matches = getCurrentSearchMatches(query, options)
      if (!matches.length) return 0
      const source = mode === 'source' ? sourceRef.current : null
      if (source) {
        let nextMarkdown = source.value
        for (const match of [...matches].reverse()) {
          const replacementText = replaceTextMatch(match, query, replacement, options)
          nextMarkdown = `${nextMarkdown.slice(0, match.from)}${replacementText}${nextMarkdown.slice(match.to)}`
        }
        onSourceChangeRef.current(nextMarkdown)
        window.requestAnimationFrame(() => source.focus())
        return matches.length
      }
      if (!editor) return 0

      let transaction = editor.state.tr
      for (const match of [...matches].reverse()) {
        transaction = transaction.insertText(replaceTextMatch(match, query, replacement, options), match.from, match.to)
      }
      const firstReplacement = replaceTextMatch(matches[0], query, replacement, options)
      transaction.setSelection(TextSelection.create(transaction.doc, matches[0].from, matches[0].from + firstReplacement.length))
      editor.view.dispatch(transaction)
      editor.commands.focus()
      return matches.length
    },
  }), [editor, getCurrentSearchMatches, getHtmlForDocx, getHtmlForExport, getPngForExport, mode, selectSearchMatch, workspaceRoot])

  useEffect(() => {
    if (mode !== 'source') return
    const syncHeight = () => {
      const el = sourceRef.current
      if (!el) return
      el.style.height = 'auto'
      el.style.height = `${el.scrollHeight}px`
    }
    syncHeight()
    window.addEventListener('resize', syncHeight)
    return () => window.removeEventListener('resize', syncHeight)
  }, [markdown, mode])

  if (mode === 'source') {
    const lineCount = Math.max(1, markdown.split(/\r?\n/).length)
    return (
      <div className="source-editor-wrap">
        <div ref={sourceGutterRef} className="source-line-numbers" aria-hidden="true">
          {Array.from({ length: lineCount }, (_, index) => <span key={index}>{index + 1}</span>)}
        </div>
        <textarea
          ref={sourceRef}
          className="source-editor"
          value={markdown}
          aria-label="Markdown 源码编辑器"
          spellCheck="false"
          wrap="soft"
          onChange={(event) => onSourceChange(event.target.value)}
          onSelect={(event) => {
            const textarea = event.currentTarget
            const textBefore = textarea.value.slice(0, textarea.selectionStart)
            const lines = textBefore.split('\n')
            onCursorChange({ line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 })
          }}
        />
      </div>
    )
  }

  return (
    <div className="editor-content-wrap">
      <EditorContent editor={editor} />
      {bubbleState && editor && (
        <div
          className="editor-bubble-menu"
          style={{ left: `${bubbleState.x}px`, top: `${bubbleState.y}px` }}
          role="toolbar"
          aria-label="文本格式工具栏"
          onMouseDown={(event) => {
            if (!(event.target instanceof HTMLInputElement)) event.preventDefault()
          }}
        >
          {bubbleLinkOpen ? (
            <form
              className="bubble-link-form"
              onSubmit={(event) => {
                event.preventDefault()
                const trimmed = bubbleLinkValue.trim()
                if (trimmed) editor.chain().focus().setLink({ href: trimmed }).run()
                setBubbleLinkOpen(false)
              }}
            >
              <input
                autoFocus
                type="url"
                value={bubbleLinkValue}
                placeholder="输入链接 URL…"
                onChange={(e) => setBubbleLinkValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.preventDefault()
                    setBubbleLinkOpen(false)
                  }
                }}
              />
              <button type="submit" className="bubble-link-apply">确定</button>
              {bubbleState.link && (
                <button
                  type="button"
                  className="bubble-btn"
                  title="移除链接"
                  onClick={() => {
                    editor.chain().focus().unsetLink().run()
                    setBubbleLinkOpen(false)
                  }}
                >
                  <Unlink size={13} />
                </button>
              )}
            </form>
          ) : (
            <>
              <button type="button" className={`bubble-btn${bubbleState.bold ? ' is-active' : ''}`} title="加粗 (Ctrl+B)" onClick={() => editor.chain().focus().toggleBold().run()}><Bold size={14} /></button>
              <button type="button" className={`bubble-btn${bubbleState.italic ? ' is-active' : ''}`} title="斜体 (Ctrl+I)" onClick={() => editor.chain().focus().toggleItalic().run()}><Italic size={14} /></button>
              <button type="button" className={`bubble-btn${bubbleState.strike ? ' is-active' : ''}`} title="删除线" onClick={() => editor.chain().focus().toggleStrike().run()}><Strikethrough size={14} /></button>
              <button type="button" className={`bubble-btn${bubbleState.highlight ? ' is-active' : ''}`} title="高亮" onClick={() => editor.chain().focus().toggleHighlight().run()}><Highlighter size={14} /></button>
              <button type="button" className={`bubble-btn${bubbleState.code ? ' is-active' : ''}`} title="行内代码" onClick={() => editor.chain().focus().toggleCode().run()}><Code size={14} /></button>
              <button type="button" className={`bubble-btn${bubbleState.blockquote ? ' is-active' : ''}`} title="引用" onClick={() => editor.chain().focus().toggleBlockquote().run()}><Quote size={14} /></button>
              <button
                type="button"
                className={`bubble-btn${bubbleState.link ? ' is-active' : ''}`}
                title="插入/编辑链接"
                onClick={() => {
                  const href = (editor.getAttributes('link').href as string | undefined) ?? 'https://'
                  setBubbleLinkValue(href)
                  setBubbleLinkOpen(true)
                }}
              >
                <Link size={14} />
              </button>
            </>
          )}
        </div>
      )}

      {slashState && filteredSlashCommands.length > 0 && (
        <div
          className="slash-command-menu"
          style={{ left: `${slashState.x}px`, top: `${slashState.y}px` }}
          role="listbox"
          aria-label="插入内容块"
          onMouseDown={(event) => event.preventDefault()}
        >
          {filteredSlashCommands.map((cmd, idx) => {
            const Icon = cmd.icon
            return (
              <button
                type="button"
                key={cmd.id}
                role="option"
                aria-selected={idx === slashState.index}
                className={`slash-command-item${idx === slashState.index ? ' is-selected' : ''}`}
                onMouseEnter={() => setSlashState((cur) => cur ? { ...cur, index: idx } : null)}
                onClick={() => executeSlashCommand(cmd)}
              >
                <span className="slash-command-icon"><Icon size={15} /></span>
                <span className="slash-command-label">{cmd.label}</span>
                <span className="slash-command-hint">{cmd.hint}</span>
              </button>
            )
          })}
        </div>
      )}

      {tableBarPos && editor && (
        <div
          className="table-quick-bar"
          style={{ left: `${tableBarPos.x}px`, top: `${tableBarPos.y}px` }}
          onMouseDown={(event) => event.preventDefault()}
        >
          <button type="button" onClick={() => editor.chain().focus().addRowAfter().run()}>+行</button>
          <button type="button" onClick={() => editor.chain().focus().addColumnAfter().run()}>+列</button>
          <button type="button" onClick={() => editor.chain().focus().deleteRow().run()}>删行</button>
          <button type="button" onClick={() => editor.chain().focus().deleteColumn().run()}>删列</button>
          <span className="table-quick-bar-separator" aria-hidden="true" />
          <div className="table-quick-align-group" role="group" aria-label="表格列对齐">
            <button type="button" className="table-quick-align-button" aria-label="左对齐当前列" title="左对齐当前列" onClick={() => alignCurrentTableColumn('left')}><AlignLeft size={13} /></button>
            <button type="button" className="table-quick-align-button" aria-label="居中当前列" title="居中当前列" onClick={() => alignCurrentTableColumn('center')}><AlignCenter size={13} /></button>
            <button type="button" className="table-quick-align-button" aria-label="右对齐当前列" title="右对齐当前列" onClick={() => alignCurrentTableColumn('right')}><AlignRight size={13} /></button>
          </div>
        </div>
      )}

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
})

export const MarkdownEditor = memo(MarkdownEditorImpl)
