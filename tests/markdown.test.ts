import { describe, expect, it } from 'vitest'
import {
  countDocument,
  extractOutline,
  markdownForEditor,
  markdownFromEditor,
} from '../src/renderer/src/utils/markdown'
import { annotateWorkspaceImageAssets, extractMarkdownImageSources } from '../src/shared/markdown-image-references'

describe('markdown helpers', () => {
  it('extracts ordered outline entries from headings', () => {
    expect(extractOutline('# 标题\n\n## 第二节\n\n### 细节')).toEqual([
      { id: 'heading-0-标题', level: 1, text: '标题', line: 1 },
      { id: 'heading-2-第二节', level: 2, text: '第二节', line: 3 },
      { id: 'heading-4-细节', level: 3, text: '细节', line: 5 },
    ])
  })

  it('ignores heading-looking lines inside fenced code blocks', () => {
    expect(extractOutline('# 标题\n\n```python\n# 不是标题\n```\n\n## 第二节')).toEqual([
      { id: 'heading-0-标题', level: 1, text: '标题', line: 1 },
      { id: 'heading-6-第二节', level: 2, text: '第二节', line: 7 },
    ])
  })

  it('counts CJK characters, latin words, and lines', () => {
    expect(countDocument('# 你好 world\n\n这是第二行')).toEqual({ characters: 12, words: 1, lines: 3 })
  })

  it('round-trips local image paths through editor URLs', () => {
    const root = 'C:\\docs\\notes'
    const source = '![封面](assets/cover image.png)'
    const editorContent = markdownForEditor(source, root)

    expect(editorContent).toContain('file:///C:/docs/notes/assets/cover%20image.png')
    expect(markdownFromEditor(editorContent, root)).toBe(source)
  })

  it('finds local image links and ignores code examples and remote images', () => {
    expect(extractMarkdownImageSources([
      '![cover](assets/cover.png)',
      '![spaced](<assets/second image.jpg>)',
      '![reference][diagram]',
      '[diagram]: assets/diagram.svg',
      '![shortcut]',
      '[shortcut]: assets/shortcut.jpg',
      '![collapsed][]',
      '[collapsed]: assets/collapsed.webp',
      '<img src="assets/html.webp">',
      '`![inline](assets/inline.png)`',
      '```md',
      '![example](assets/example.png)',
      '```',
      '![remote](https://example.com/remote.png)',
      '![embedded](data:image/png;base64,abc)',
    ].join('\n'))).toEqual([
      'assets/cover.png',
      'assets/second image.jpg',
      'assets/diagram.svg',
      'assets/shortcut.jpg',
      'assets/collapsed.webp',
      'assets/html.webp',
    ])
  })

  it('matches relative and file URL image paths to assets and lists their documents', () => {
    const assets = [
      { name: 'cover image.png', path: 'C:\\notes\\assets\\cover image.png', relativePath: 'assets/cover image.png' },
      { name: 'draft.png', path: 'C:\\notes\\assets\\draft.png', relativePath: 'assets/draft.png' },
    ]

    const inventory = annotateWorkspaceImageAssets(assets, [
      { path: 'C:\\notes\\docs\\guide.md', content: '![cover](../assets/cover%20image.png)' },
      { path: 'C:\\notes\\draft.md', content: '![draft](file:///C:/notes/assets/draft.png)' },
      { path: 'C:\\notes\\absolute.md', content: '![draft](C:\\notes\\assets\\draft.png)' },
    ], 'C:\\notes')

    expect(inventory.map((asset) => asset.referencedBy.map((document) => document.relativePath))).toEqual([
      ['docs/guide.md'],
      ['absolute.md', 'draft.md'],
    ])
  })
})
