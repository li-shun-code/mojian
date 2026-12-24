import { Extension, Mark, Node, InputRule, markInputRule, mergeAttributes } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { ReplaceAroundStep } from '@tiptap/pm/transform'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import type { Node as ProseMirrorNode } from '@tiptap/pm/model'

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    mojianUnderline: {
      toggleUnderline: () => ReturnType
    }
    mojianSubscript: {
      toggleSubscript: () => ReturnType
    }
    mojianSuperscript: {
      toggleSuperscript: () => ReturnType
    }
    tableOfContents: {
      insertToc: () => ReturnType
    }
    yamlFrontMatter: {
      insertYamlFrontMatter: (content?: string) => ReturnType
    }
  }
}

export const MojianUnderline = Mark.create({
  name: 'underline',

  parseHTML() {
    return [
      { tag: 'u' },
      {
        style: 'text-decoration',
        getAttrs: (value) => (typeof value === 'string' && value.includes('underline') ? null : false),
      },
    ]
  },

  renderHTML({ HTMLAttributes }) {
    return ['u', mergeAttributes(HTMLAttributes), 0]
  },

  addCommands() {
    return {
      toggleUnderline:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
    }
  },

  addKeyboardShortcuts() {
    return {
      'Mod-u': () => this.editor.commands.toggleUnderline(),
    }
  },

  renderMarkdown: (node, helpers) => {
    const content = helpers.renderChildren(node)
    return `<u>${content}</u>`
  },
})

export const MojianSubscript = Mark.create({
  name: 'subscript',

  excludes: 'superscript',

  parseHTML() {
    return [{ tag: 'sub' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['sub', mergeAttributes(HTMLAttributes), 0]
  },

  addCommands() {
    return {
      toggleSubscript:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
    }
  },

  addInputRules() {
    return [
      markInputRule({
        find: /(?:^|[^~])(~([^~\s]+)~)$/,
        type: this.type,
      }),
    ]
  },

  markdownTokenName: 'subscript',

  markdownTokenizer: {
    name: 'subscript',
    level: 'inline' as const,
    start: (src: string) => src.indexOf('~'),
    tokenize: (src: string) => {
      if (src.startsWith('~~')) return undefined
      const match = /^~([^~\s][^~]*?)~/.exec(src)
      if (!match) return undefined
      return {
        type: 'subscript',
        raw: match[0],
        text: match[1],
      }
    },
  },

  parseMarkdown: (token) => ({
    type: 'text',
    text: String(token.text ?? ''),
    marks: [{ type: 'subscript' }],
  }),

  renderMarkdown: (node, helpers) => `~${helpers.renderChildren(node)}~`,
})

export const MojianSuperscript = Mark.create({
  name: 'superscript',

  excludes: 'subscript',

  parseHTML() {
    return [{ tag: 'sup' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['sup', mergeAttributes(HTMLAttributes), 0]
  },

  addCommands() {
    return {
      toggleSuperscript:
        () =>
        ({ commands }) =>
          commands.toggleMark(this.name),
    }
  },

  addInputRules() {
    return [
      markInputRule({
        find: /(?:^|[^^])(\^([^^\s]+)\^)$/,
        type: this.type,
      }),
    ]
  },

  markdownTokenName: 'superscript',

  markdownTokenizer: {
    name: 'superscript',
    level: 'inline' as const,
    start: (src: string) => src.indexOf('^'),
    tokenize: (src: string) => {
      const match = /^\^([^^\s][^^]*?)\^/.exec(src)
      if (!match) return undefined
      return {
        type: 'superscript',
        raw: match[0],
        text: match[1],
      }
    },
  },

  parseMarkdown: (token) => ({
    type: 'text',
    text: String(token.text ?? ''),
    marks: [{ type: 'superscript' }],
  }),

  renderMarkdown: (node, helpers) => `^${helpers.renderChildren(node)}^`,
})

export const YamlFrontMatter = Node.create({
  name: 'yamlFrontMatter',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  parseHTML() {
    return [{ tag: 'pre[data-type="yaml-front-matter"]', preserveWhitespace: 'full' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['pre', mergeAttributes(HTMLAttributes, { 'data-type': 'yaml-front-matter', class: 'yaml-front-matter' }), ['code', 0]]
  },

  addNodeView() {
    return () => {
      const dom = document.createElement('div')
      dom.className = 'yaml-front-matter'
      dom.setAttribute('data-type', 'yaml-front-matter')

      const header = document.createElement('div')
      header.className = 'yaml-front-matter-header'
      header.setAttribute('contenteditable', 'false')
      header.textContent = 'YAML Front Matter'

      const pre = document.createElement('pre')
      const code = document.createElement('code')
      code.setAttribute('spellcheck', 'false')
      pre.append(code)
      dom.append(header, pre)

      return {
        dom,
        contentDOM: code,
        ignoreMutation: (mutation: MutationRecord) => {
          if (mutation.type === 'selection') return false
          return !code.contains(mutation.target)
        },
      }
    }
  },

  addCommands() {
    return {
      insertYamlFrontMatter:
        (content = 'title: \ndate: \ntags: ') =>
        ({ editor }) => {
          const firstNode = editor.state.doc.firstChild
          if (firstNode?.type.name === this.name) {
            return editor.commands.focus(1)
          }
          return editor
            .chain()
            .focus()
            .insertContentAt(0, {
              type: this.name,
              content: content ? [{ type: 'text', text: content }] : [],
            })
            .setTextSelection(1)
            .run()
        },
    }
  },

  markdownTokenName: 'yamlFrontMatter',

  markdownTokenizer: {
    name: 'yamlFrontMatter',
    level: 'block' as const,
    start: (src: string) => (src.startsWith('---\n') || src.startsWith('---\r\n') ? 0 : -1),
    tokenize: (src: string) => {
      const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(src)
      if (!match) return undefined
      // Only treat as YAML front matter if content looks like key: value lines
      const body = match[1]
      if (!/^[A-Za-z0-9_-]+\s*:/m.test(body)) return undefined
      return {
        type: 'yamlFrontMatter',
        raw: match[0],
        text: body,
      }
    },
  },

  parseMarkdown: (token) => ({
    type: 'yamlFrontMatter',
    content: token.text ? [{ type: 'text', text: String(token.text) }] : [],
  }),

  renderMarkdown: (node) => {
    const text = (node.content ?? []).map((child) => child.text ?? '').join('')
    return `---\n${text}\n---\n`
  },
})

export const TableOfContents = Node.create({
  name: 'tableOfContents',
  group: 'block',
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'div[data-type="toc"]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-type': 'toc', class: 'mojian-toc-block' }), '目录 (TOC)']
  },

  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement('nav')
      dom.className = 'mojian-toc-block'
      dom.setAttribute('data-type', 'toc')
      dom.setAttribute('contenteditable', 'false')
      dom.setAttribute('aria-label', '文档目录')

      const renderItems = () => {
        const headings: Array<{ level: number; text: string; index: number }> = []
        let headingIndex = 0
        editor.state.doc.descendants((node: ProseMirrorNode) => {
          if (node.type.name === 'heading') {
            headings.push({
              level: Number(node.attrs.level ?? 1),
              text: node.textContent.trim() || '未命名标题',
              index: headingIndex,
            })
            headingIndex += 1
          }
          return true
        })

        dom.replaceChildren()
        if (headings.length === 0) {
          const empty = document.createElement('div')
          empty.className = 'mojian-toc-empty'
          empty.textContent = '目录（添加标题后自动生成）'
          dom.append(empty)
          return
        }

        const minLevel = Math.min(...headings.map((h) => h.level))
        const list = document.createElement('div')
        list.className = 'mojian-toc-list'
        for (const item of headings) {
          const btn = document.createElement('button')
          btn.type = 'button'
          btn.className = `mojian-toc-item is-level-${item.level}`
          btn.style.paddingLeft = `${Math.max(0, item.level - minLevel) * 16 + 6}px`
          btn.textContent = item.text
          btn.addEventListener('mousedown', (event) => event.preventDefault())
          btn.addEventListener('click', (event) => {
            event.preventDefault()
            event.stopPropagation()
            const headingEls = editor.view.dom.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6')
            headingEls[item.index]?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          })
          list.append(btn)
        }
        dom.append(list)
      }

      renderItems()
      editor.on('update', renderItems)

      return {
        dom,
        destroy: () => {
          editor.off('update', renderItems)
        },
      }
    }
  },

  addCommands() {
    return {
      insertToc:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    }
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^\[toc\]\s$/i,
        handler: ({ range, chain }) => {
          chain().deleteRange(range).insertContent({ type: this.name }).run()
        },
      }),
    ]
  },

  markdownTokenName: 'tableOfContents',

  markdownTokenizer: {
    name: 'tableOfContents',
    level: 'block' as const,
    start: (src: string) => {
      const idx = src.search(/^\[toc\]\s*$/im)
      return idx
    },
    tokenize: (src: string) => {
      const match = /^\[toc\]\s*(?:\r?\n|$)/i.exec(src)
      if (!match) return undefined
      return {
        type: 'tableOfContents',
        raw: match[0],
      }
    },
  },

  parseMarkdown: () => ({
    type: 'tableOfContents',
  }),

  renderMarkdown: () => '[TOC]\n',
})

export const FootnoteRef = Node.create({
  name: 'footnoteRef',
  group: 'inline',
  inline: true,
  atom: true,

  addAttributes() {
    return {
      label: {
        default: '1',
      },
    }
  },

  parseHTML() {
    return [
      {
        tag: 'sup[data-footnote-ref]',
        getAttrs: (el) => ({
          label: el instanceof HTMLElement ? el.getAttribute('data-footnote-ref') ?? '1' : '1',
        }),
      },
    ]
  },

  renderHTML({ node, HTMLAttributes }) {
    const label = String(node.attrs.label ?? '1')
    return [
      'sup',
      mergeAttributes(HTMLAttributes, { 'data-footnote-ref': label, class: 'mojian-footnote-ref' }),
      label,
    ]
  },

  addNodeView() {
    return ({ node, editor }) => {
      const label = String(node.attrs.label ?? '1')
      const sup = document.createElement('sup')
      sup.className = 'mojian-footnote-ref'
      sup.setAttribute('data-footnote-ref', label)
      sup.textContent = label

      const lookupDefinition = () => {
        const prefix = `[^${label}]:`
        let found = ''
        editor.state.doc.descendants((candidate) => {
          if (candidate.isTextblock && candidate.textContent.trim().startsWith(prefix)) {
            found = candidate.textContent.trim().slice(prefix.length).trim()
            return false
          }
          return true
        })
        return found
      }

      sup.addEventListener('mouseenter', () => {
        const def = lookupDefinition()
        sup.title = def ? `脚注 [${label}]: ${def}` : `脚注 [${label}]`
      })

      sup.addEventListener('click', (event) => {
        event.preventDefault()
        const prefix = `[^${label}]:`
        let targetPos: number | null = null
        editor.state.doc.descendants((candidate, pos) => {
          if (candidate.isTextblock && candidate.textContent.trim().startsWith(prefix)) {
            targetPos = pos + 1
            return false
          }
          return true
        })
        if (targetPos !== null) {
          editor.commands.setTextSelection(targetPos)
          const domNode = editor.view.nodeDOM(targetPos - 1)
          const el = domNode instanceof HTMLElement ? domNode : domNode?.parentElement
          el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
      })

      return { dom: sup }
    }
  },

  markdownTokenName: 'footnoteRef',

  markdownTokenizer: {
    name: 'footnoteRef',
    level: 'inline' as const,
    start: (src: string) => src.indexOf('[^'),
    tokenize: (src: string) => {
      const match = /^\[\^([^\]\s]+)\](?!:)/.exec(src)
      if (!match) return undefined
      return {
        type: 'footnoteRef',
        raw: match[0],
        label: match[1],
      }
    },
  },

  parseMarkdown: (token) => ({
    type: 'footnoteRef',
    attrs: { label: String(token.label ?? '1') },
  }),

  renderMarkdown: (node) => `[^${String(node.attrs?.label ?? '1')}]`,
})

const ALERT_TYPES = new Map<string, { type: string; label: string }>([
  ['NOTE', { type: 'note', label: 'Note' }],
  ['TIP', { type: 'tip', label: 'Tip' }],
  ['IMPORTANT', { type: 'important', label: 'Important' }],
  ['WARNING', { type: 'warning', label: 'Warning' }],
  ['CAUTION', { type: 'caution', label: 'Caution' }],
])

const githubAlertsPluginKey = new PluginKey('githubAlerts')

export const GitHubAlerts = Extension.create<{ enabled: boolean }>({
  name: 'githubAlerts',

  addOptions() {
    return {
      enabled: true,
    }
  },

  addProseMirrorPlugins() {
    const isEnabled = () => this.options.enabled
    return [
      new Plugin({
        key: githubAlertsPluginKey,
        props: {
          decorations(state) {
            if (!isEnabled()) return DecorationSet.empty
            const decorations: Decoration[] = []
            state.doc.descendants((node, pos) => {
              if (node.type.name !== 'blockquote') return true
              const firstChild = node.firstChild
              if (!firstChild || firstChild.type.name !== 'paragraph') return true
              const match = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/i.exec(firstChild.textContent.trim())
              if (!match) return true
              const alertInfo = ALERT_TYPES.get(match[1].toUpperCase())
              if (!alertInfo) return true
              decorations.push(
                Decoration.node(pos, pos + node.nodeSize, {
                  class: `md-alert md-alert-${alertInfo.type}`,
                  'data-alert': alertInfo.type,
                  'data-alert-title': alertInfo.label,
                }),
              )
              return false
            })
            return DecorationSet.create(state.doc, decorations)
          },
        },
      }),
    ]
  },
})

export const MojianImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      width: {
        default: null,
        parseHTML: (element) => element.getAttribute('width') || element.style.width || null,
        renderHTML: (attributes) => {
          if (!attributes.width) return {}
          return {
            style: `width: ${attributes.width};`,
            'data-width': attributes.width,
          }
        },
      },
    }
  },
})

const orderedListSplitFixKey = new PluginKey('orderedListSplitFix')

/**
 * 退出或提升有序列表中间项时，ProseMirror 默认会把原列表的 start 属性原样复制到后半段列表，
 * 导致后续编号被重置为 1（或原起始值）。此插件仅在单个 orderedList 被 ReplaceAroundStep
 * 拆分时修正后半段列表的 start 属性，不影响彼此独立的列表。
 */
export const OrderedListSplitFix = Extension.create({
  name: 'orderedListSplitFix',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: orderedListSplitFixKey,
        appendTransaction(transactions, _oldState, newState) {
          let tr: typeof newState.tr | null = null

          for (const transaction of transactions) {
            if (!transaction.docChanged) continue

            for (let stepIndex = 0; stepIndex < transaction.steps.length; stepIndex += 1) {
              const step = transaction.steps[stepIndex]
              if (!(step instanceof ReplaceAroundStep)) continue

              const docBefore = transaction.docs[stepIndex]
              const docAfter = transaction.docs[stepIndex + 1] ?? newState.doc
              if (!docBefore || !docAfter) continue

              let hasOrderedListWrapper = false
              for (let idx = 0; idx < step.slice.content.childCount; idx += 1) {
                if (step.slice.content.child(idx).type.name === 'orderedList') {
                  hasOrderedListWrapper = true
                  break
                }
              }
              if (!hasOrderedListWrapper) continue

              const $gap = docBefore.resolve(step.gapFrom)
              let listDepth = -1
              for (let depth = $gap.depth; depth >= 1; depth -= 1) {
                if ($gap.node(depth).type.name === 'orderedList') {
                  listDepth = depth
                  break
                }
              }
              if (listDepth < 1) continue

              // 若被提升区间已到达原列表末尾，则不存在被拆出的后半段列表
              if (step.to >= $gap.end(listDepth)) continue

              const originalList = $gap.node(listDepth)
              const originalStart = Number(originalList.attrs.start ?? 1)
              const originalType = originalList.attrs.type ?? null
              const listBeforePos = $gap.before(listDepth)

              const leadingNode = docAfter.nodeAt(listBeforePos)
              if (!leadingNode || leadingNode.type.name !== 'orderedList' || leadingNode.childCount === 0) continue

              const trailingInnerPos = step.getMap().map(step.to, 1)
              if (trailingInnerPos < 0 || trailingInnerPos > docAfter.content.size) continue
              const $trail = docAfter.resolve(trailingInnerPos)
              if ($trail.depth < listDepth) continue
              const trailingNodeBeforeMap = $trail.node(listDepth)
              if (trailingNodeBeforeMap.type.name !== 'orderedList') continue
              const trailingPosBeforeMap = $trail.before(listDepth)
              if (trailingPosBeforeMap <= listBeforePos + leadingNode.nodeSize) continue

              let trailingPos = trailingPosBeforeMap
              for (let i = stepIndex + 1; i < transaction.steps.length; i += 1) {
                trailingPos = transaction.steps[i].getMap().map(trailingPos, -1)
              }

              const nextStart = originalStart + leadingNode.childCount
              if (nextStart === originalStart) continue

              tr ??= newState.tr
              const currentTrailing = tr.doc.nodeAt(trailingPos)
              if (
                currentTrailing?.type.name === 'orderedList' &&
                currentTrailing.childCount > 0 &&
                Number(currentTrailing.attrs.start ?? 1) === originalStart &&
                (currentTrailing.attrs.type ?? null) === originalType
              ) {
                tr.setNodeMarkup(trailingPos, undefined, {
                  ...currentTrailing.attrs,
                  start: nextStart,
                })
              }
            }
          }

          return tr
        },
      }),
    ]
  },
})
