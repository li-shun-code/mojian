import { describe, expect, it, vi } from 'vitest'
import { MarkdownManager } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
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
import { common, createLowlight } from 'lowlight'
import {
  FootnoteRef,
  GitHubAlerts,
  TableOfContents,
  MojianImage,
  MojianSubscript,
  MojianSuperscript,
  MojianUnderline,
  YamlFrontMatter,
} from '../src/renderer/src/extensions/markdown-extensions'
import { WELCOME_DOCUMENT_MARKDOWN } from '../src/renderer/src/utils/welcome-document'

describe('markdown-extensions & source editor regressions', () => {
  it('parses and serializes WELCOME_DOCUMENT_MARKDOWN without crashing or duplicate warnings', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      const lowlight = createLowlight(common)
      const extensions = [
        StarterKit.configure({ codeBlock: false, underline: false }),
        CodeBlockLowlight.configure({ lowlight }),
        MojianImage.configure({ allowBase64: true }),
        Placeholder.configure({ placeholder: '开始写作…' }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        TaskList,
        TaskItem.configure({ nested: true }),
        Typography,
        Highlight,
        MojianUnderline,
        MojianSubscript,
        MojianSuperscript,
        YamlFrontMatter,
        TableOfContents,
        FootnoteRef,
        GitHubAlerts.configure({ enabled: true }),
        Mathematics.configure({ katexOptions: { throwOnError: false } }),
      ]
      const mgr = new MarkdownManager({ extensions })
      const parsed = mgr.parse(WELCOME_DOCUMENT_MARKDOWN)
      expect(parsed.type).toBe('doc')
      expect(Array.isArray(parsed.content)).toBe(true)
      const serialized = mgr.serialize(parsed)
      expect(serialized.length).toBeGreaterThan(100)
      expect(warnSpy).not.toHaveBeenCalled()
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('imports SourceCodeEditor module cleanly without HighlightStyle runtime crash', async () => {
    const mod = await import('../src/renderer/src/components/SourceCodeEditor')
    expect(mod.SourceCodeEditor).toBeDefined()
  })
})
