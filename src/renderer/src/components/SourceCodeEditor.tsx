import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'
import { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, drawSelection, dropCursor, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, type DecorationSet } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { HighlightStyle, LanguageDescription, bracketMatching, indentUnit, syntaxHighlighting } from '@codemirror/language'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { tags } from '@lezer/highlight'
import type { LineRange } from '@shared/document-kind'

export type SourceEditorHandle = {
  focus: () => void
  getValue: () => string
  getSelectionRange: () => { from: number; to: number }
  selectRange: (from: number, to: number) => void
  selectLine: (line: number) => void
  scrollToLineRange: (range: LineRange) => void
  replaceRange: (from: number, to: number, text: string) => void
  replaceAll: (text: string) => void
  undo: () => void
  redo: () => void
}

type SourceCodeEditorProps = {
  value: string
  filePath?: string
  readOnly?: boolean
  ariaLabel?: string
  indentSize?: 2 | 4
  autoPair?: boolean
  enableTypewriter?: boolean
  highlightLines?: LineRange | null
  onChange: (nextValue: string) => void
  onCursorChange: (cursor: { line: number; column: number }) => void
  onSelectionChange?: (selectedText: string) => void
  onSelectionLineRangeChange?: (range: LineRange) => void
}

const setHighlightLinesEffect = StateEffect.define<LineRange | null>()

function buildLineHighlightDecorations(state: EditorState, range: LineRange | null): DecorationSet {
  if (!range || state.doc.lines === 0) return Decoration.none
  const start = Math.max(1, Math.min(range.startLine, state.doc.lines))
  const end = Math.max(start, Math.min(range.endLine, state.doc.lines))
  const builder = new RangeSetBuilder<Decoration>()
  const lineDeco = Decoration.line({ class: 'cm-referenced-line' })
  for (let lineNum = start; lineNum <= end; lineNum += 1) {
    const line = state.doc.line(lineNum)
    builder.add(line.from, line.from, lineDeco)
  }
  return builder.finish()
}

const referencedLineField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none
  },
  update(decorations, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setHighlightLinesEffect)) {
        return buildLineHighlightDecorations(tr.state, effect.value)
      }
    }
    return tr.docChanged ? decorations.map(tr.changes) : decorations
  },
  provide: (field) => EditorView.decorations.from(field),
})

const mojianSourceHighlight = HighlightStyle.define([
  { tag: tags.heading1, fontWeight: '700', fontSize: '1.35em', color: 'var(--text)' },
  { tag: tags.heading2, fontWeight: '700', fontSize: '1.22em', color: 'var(--text)' },
  { tag: tags.heading3, fontWeight: '600', fontSize: '1.12em', color: 'var(--text)' },
  { tag: [tags.heading4, tags.heading5, tags.heading6], fontWeight: '600', color: 'var(--text)' },
  { tag: tags.strong, fontWeight: '700', color: 'var(--text)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--muted)' },
  { tag: tags.link, color: 'var(--accent)', textDecoration: 'underline' },
  { tag: tags.url, color: 'var(--accent)', opacity: '0.85' },
  { tag: tags.quote, color: 'var(--muted)', fontStyle: 'italic' },
  { tag: tags.monospace, color: 'var(--cm-code, #c7254e)', fontFamily: 'var(--font-mono)' },
  { tag: [tags.processingInstruction, tags.meta, tags.punctuation], color: 'var(--subtle)' },
  { tag: tags.keyword, color: 'var(--cm-keyword, #cf222e)' },
  { tag: tags.string, color: 'var(--cm-string, #0a3069)' },
  { tag: tags.comment, color: 'var(--subtle)', fontStyle: 'italic' },
  { tag: tags.number, color: 'var(--cm-number, #0550ae)' },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: 'var(--cm-function, #8250df)' },
  { tag: [tags.typeName, tags.className, tags.tagName], color: 'var(--cm-type, #116329)' },
  { tag: [tags.attributeName, tags.propertyName], color: 'var(--cm-attr, #0550ae)' },
  { tag: [tags.bool, tags.null, tags.atom], color: 'var(--cm-number, #0550ae)' },
  { tag: tags.operator, color: 'var(--cm-keyword, #cf222e)' },
])

const mojianSourceTheme = EditorView.theme({
  '&': {
    color: 'var(--text)',
    backgroundColor: 'transparent',
    fontFamily: 'var(--font-mono)',
    fontSize: '14px',
    lineHeight: '1.75',
  },
  '.cm-scroller': {
    overflow: 'visible',
    fontFamily: 'var(--font-mono)',
  },
  '.cm-content': {
    padding: '8px 0 120px',
    caretColor: 'var(--accent)',
    minHeight: 'calc(100vh - 180px)',
  },
  '.cm-line': {
    padding: '0 12px',
  },
  '.cm-gutters': {
    backgroundColor: 'transparent',
    color: 'var(--subtle)',
    borderRight: '1px solid color-mix(in srgb, var(--border) 60%, transparent)',
    paddingRight: '6px',
    userSelect: 'none',
  },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 6%, transparent)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'transparent',
    color: 'var(--text)',
    fontWeight: '600',
  },
  '&.cm-focused': {
    outline: 'none',
  },
  '.cm-selectionBackground, ::selection': {
    backgroundColor: 'color-mix(in srgb, var(--accent) 22%, transparent) !important',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--accent)',
    borderLeftWidth: '2px',
  },
})

export const SourceCodeEditor = forwardRef<SourceEditorHandle, SourceCodeEditorProps>(function SourceCodeEditor(
  {
    value,
    filePath,
    readOnly = false,
    ariaLabel = 'Markdown 源码编辑器',
    indentSize = 2,
    autoPair = true,
    enableTypewriter = false,
    highlightLines = null,
    onChange,
    onCursorChange,
    onSelectionChange,
    onSelectionLineRangeChange,
  },
  ref,
) {
  const hostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const indentCompartment = useRef(new Compartment())
  const autoPairCompartment = useRef(new Compartment())
  const languageCompartment = useRef(new Compartment())
  const readOnlyCompartment = useRef(new Compartment())
  const isExternalSyncRef = useRef(false)
  const onChangeRef = useRef(onChange)
  const onCursorChangeRef = useRef(onCursorChange)
  const onSelectionChangeRef = useRef(onSelectionChange)
  const onSelectionLineRangeChangeRef = useRef(onSelectionLineRangeChange)
  const highlightLinesRef = useRef(highlightLines)
  const typewriterRef = useRef(enableTypewriter)

  onChangeRef.current = onChange
  onCursorChangeRef.current = onCursorChange
  onSelectionChangeRef.current = onSelectionChange
  onSelectionLineRangeChangeRef.current = onSelectionLineRangeChange
  highlightLinesRef.current = highlightLines
  typewriterRef.current = enableTypewriter

  const centerCursorInScroller = (view: EditorView) => {
    if (!typewriterRef.current) return
    try {
      const coords = view.coordsAtPos(view.state.selection.main.head)
      const scroller = view.dom.closest('.editor-scroll')
      if (!coords || !(scroller instanceof HTMLElement)) return
      const bounds = scroller.getBoundingClientRect()
      const targetTop = scroller.scrollTop + coords.top - bounds.top - scroller.clientHeight / 2
      scroller.scrollTo({ top: Math.max(0, targetTop), behavior: 'auto' })
    } catch {
      // ignore unmeasurable pos
    }
  }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const updateListener = EditorView.updateListener.of((update) => {
      if (update.docChanged && !isExternalSyncRef.current) {
        onChangeRef.current(update.state.doc.toString())
      }
      if (update.selectionSet || update.docChanged) {
        const sel = update.state.selection.main
        const line = update.state.doc.lineAt(sel.head)
        onCursorChangeRef.current({ line: line.number, column: sel.head - line.from + 1 })
        const selected = sel.empty ? '' : update.state.sliceDoc(sel.from, sel.to)
        onSelectionChangeRef.current?.(selected)
        if (onSelectionLineRangeChangeRef.current) {
          const startLine = update.state.doc.lineAt(sel.from).number
          const endLineObj = update.state.doc.lineAt(sel.to)
          const effectiveEndPos = sel.to > sel.from && endLineObj.from === sel.to ? sel.to - 1 : sel.to
          const endLine = update.state.doc.lineAt(effectiveEndPos).number
          onSelectionLineRangeChangeRef.current({
            startLine: Math.min(startLine, endLine),
            endLine: Math.max(startLine, endLine),
          })
        }
        if (typewriterRef.current) centerCursorInScroller(update.view)
      }
    })

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        drawSelection(),
        dropCursor(),
        bracketMatching(),
        EditorView.lineWrapping,
        languageCompartment.current.of(
          !filePath || /\.(?:md|markdown|mdown|mkdn|mkd)$/i.test(filePath)
            ? markdown({ base: markdownLanguage, codeLanguages: languages })
            : [],
        ),
        syntaxHighlighting(mojianSourceHighlight),
        mojianSourceTheme,
        referencedLineField,
        indentCompartment.current.of(indentUnit.of(' '.repeat(indentSize))),
        autoPairCompartment.current.of(!readOnly && autoPair ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : []),
        readOnlyCompartment.current.of(readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : []),
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
        updateListener,
        EditorView.contentAttributes.of({ 'aria-label': ariaLabel, spellcheck: 'false' }),
      ],
    })

    const view = new EditorView({ state, parent: host })
    viewRef.current = view
    if (highlightLinesRef.current) {
      const initialRange = highlightLinesRef.current
      const clamped = Math.max(1, Math.min(initialRange.startLine, view.state.doc.lines))
      const line = view.state.doc.line(clamped)
      view.dispatch({
        effects: [
          setHighlightLinesEffect.of(initialRange),
          EditorView.scrollIntoView(line.from, { y: 'center' }),
        ],
      })
    }
    return () => {
      view.destroy()
      viewRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Sync external value changes (switching tabs, recovery, undo/replace from outside)
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const currentDoc = view.state.doc.toString()
    if (currentDoc === value) return
    isExternalSyncRef.current = true
    try {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value },
        effects: setHighlightLinesEffect.of(highlightLinesRef.current ?? null),
      })
    } finally {
      isExternalSyncRef.current = false
    }
  }, [value])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    const frame = window.requestAnimationFrame(() => {
      if (viewRef.current !== view) return
      if (!highlightLines) {
        view.dispatch({ effects: setHighlightLinesEffect.of(null) })
        return
      }
      const clamped = Math.max(1, Math.min(highlightLines.startLine, view.state.doc.lines))
      const line = view.state.doc.line(clamped)
      view.dispatch({
        effects: [
          setHighlightLinesEffect.of(highlightLines),
          EditorView.scrollIntoView(line.from, { y: 'center' }),
        ],
      })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [highlightLines, value])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: indentCompartment.current.reconfigure(indentUnit.of(' '.repeat(indentSize))),
    })
  }, [indentSize])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: autoPairCompartment.current.reconfigure(!readOnly && autoPair ? [closeBrackets(), keymap.of(closeBracketsKeymap)] : []),
    })
  }, [autoPair, readOnly])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: readOnlyCompartment.current.reconfigure(
        readOnly ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [],
      ),
    })
  }, [readOnly])

  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    if (!filePath || /\.(?:md|markdown|mdown|mkdn|mkd)$/i.test(filePath)) {
      view.dispatch({
        effects: languageCompartment.current.reconfigure(markdown({ base: markdownLanguage, codeLanguages: languages })),
      })
      return
    }
    const fileName = filePath.split(/[\\/]/).pop() ?? filePath
    const matched = LanguageDescription.matchFilename(languages, fileName)
    if (!matched) {
      view.dispatch({ effects: languageCompartment.current.reconfigure([]) })
      return
    }
    let cancelled = false
    void matched.load().then((support) => {
      if (cancelled || viewRef.current !== view) return
      view.dispatch({ effects: languageCompartment.current.reconfigure(support) })
    }).catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [filePath])

  useImperativeHandle(ref, () => ({
    focus: () => viewRef.current?.focus(),
    getValue: () => viewRef.current?.state.doc.toString() ?? value,
    getSelectionRange: () => {
      const sel = viewRef.current?.state.selection.main
      return { from: sel?.from ?? 0, to: sel?.to ?? 0 }
    },
    selectRange: (from, to) => {
      const view = viewRef.current
      if (!view) return
      const max = view.state.doc.length
      const safeFrom = Math.max(0, Math.min(from, max))
      const safeTo = Math.max(safeFrom, Math.min(to, max))
      view.dispatch({
        selection: { anchor: safeFrom, head: safeTo },
        effects: EditorView.scrollIntoView(safeFrom, { y: 'center' }),
      })
      view.focus()
    },
    selectLine: (lineNumber) => {
      const view = viewRef.current
      if (!view) return
      const safeLine = Math.max(1, Math.min(lineNumber, view.state.doc.lines))
      const line = view.state.doc.line(safeLine)
      view.dispatch({
        selection: { anchor: line.from, head: line.to },
        effects: EditorView.scrollIntoView(line.from, { y: 'center' }),
      })
      view.focus()
    },
    scrollToLineRange: (range) => {
      const view = viewRef.current
      if (!view) return
      const safeLine = Math.max(1, Math.min(range.startLine, view.state.doc.lines))
      const line = view.state.doc.line(safeLine)
      view.dispatch({
        effects: [
          setHighlightLinesEffect.of(range),
          EditorView.scrollIntoView(line.from, { y: 'center' }),
        ],
      })
    },
    replaceRange: (from, to, text) => {
      const view = viewRef.current
      if (!view) return
      const max = view.state.doc.length
      const safeFrom = Math.max(0, Math.min(from, max))
      const safeTo = Math.max(safeFrom, Math.min(to, max))
      view.dispatch({
        changes: { from: safeFrom, to: safeTo, insert: text },
        selection: { anchor: safeFrom, head: safeFrom + text.length },
      })
      view.focus()
    },
    replaceAll: (text) => {
      const view = viewRef.current
      if (!view) return
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: text },
      })
      view.focus()
    },
    undo: () => {
      if (viewRef.current) undo(viewRef.current)
    },
    redo: () => {
      if (viewRef.current) redo(viewRef.current)
    },
  }), [value])

  return <div ref={hostRef} className="source-codemirror-wrap source-editor" />
})
