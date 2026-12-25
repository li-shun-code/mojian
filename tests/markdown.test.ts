import { describe, expect, it } from 'vitest'
import {
  countDocument,
  extractOutline,
  markdownForEditor,
  markdownFromEditor,
  moveOutlineSection,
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

  it('round-trips Tauri asset protocol URLs and subfolder Chinese SVG paths', () => {
    const workspaceRoot = 'C:\\docs'
    const docDir = 'C:\\docs\\flows'
    const tauriWindowsSvg = '![流程图](http://asset.localhost/C%3A%2Fdocs%2Fflows%2Fassets%2F%E8%A7%86%E9%A2%91%E7%94%9F%E6%88%90%E4%B8%8E%E5%8F%96%E6%B6%88.svg)'
    expect(markdownFromEditor(tauriWindowsSvg, docDir, workspaceRoot)).toBe('![流程图](assets/视频生成与取消.svg)')

    const tauriMacPng = '![封面](asset://localhost/%2FUsers%2Fdemo%2Fdocs%2Fassets%2Fcover%20image.png)'
    expect(markdownFromEditor(tauriMacPng, '/Users/demo/docs/flows', '/Users/demo/docs')).toBe('![封面](../assets/cover image.png)')

    const encodedRelative = '![封面](assets/cover%20image.png)'
    expect(markdownForEditor(encodedRelative, docDir)).toBe('![封面](file:///C:/docs/flows/assets/cover%20image.png)')
    expect(markdownFromEditor(markdownForEditor('![封面](../assets/cover image.png)', docDir), docDir, workspaceRoot)).toBe('![封面](../assets/cover image.png)')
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

  describe('moveOutlineSection', () => {
    const document = ['# 一', '', '一的正文', '', '## 一个子标题', '', '子标题正文', '', '# 二', '', '二的正文'].join('\n')
    // 大纲索引：0 = 一（1 级），1 = 一个子标题（2 级），2 = 二（1 级）
    const movedSections = [
      '# 二',
      '',
      '二的正文',
      '',
      '# 一',
      '',
      '一的正文',
      '',
      '## 一个子标题',
      '',
      '子标题正文',
    ].join('\n')

    it('moves a whole section including its subsections before a sibling heading', () => {
      expect(moveOutlineSection(document, 2, 0, 'before')).toBe(movedSections)
    })

    it('moves a section after a later sibling heading', () => {
      expect(moveOutlineSection(document, 0, 2, 'after')).toBe(movedSections)
    })

    it('rejects moves across different heading levels', () => {
      expect(moveOutlineSection(document, 0, 1, 'after')).toBeNull()
      expect(moveOutlineSection(document, 1, 0, 'before')).toBeNull()
    })

    it('rejects moves onto the same heading or out of range', () => {
      expect(moveOutlineSection(document, 0, 0, 'after')).toBeNull()
      expect(moveOutlineSection(document, 0, 9, 'after')).toBeNull()
    })

    it('keeps content before the first heading in place', () => {
      expect(moveOutlineSection('前言\n\n# 一\n\n甲\n\n# 二\n\n乙', 1, 0, 'before')).toBe('前言\n\n# 二\n\n乙\n\n# 一\n\n甲')
    })

    it('keeps heading levels and subsection nesting unchanged after a move', () => {
      const moved = moveOutlineSection(document, 2, 0, 'before')
      expect(moved).not.toBeNull()
      expect(extractOutline(moved ?? '').map((item) => [item.text, item.level])).toEqual([
        ['二', 1],
        ['一', 1],
        ['一个子标题', 2],
      ])
    })

    it('treats a section as ending before the next same-or-higher level heading', () => {
      const nested = '# 一\n\n## 甲\n\n甲的正文\n\n### 细节\n\n细节正文\n\n## 乙\n\n乙的正文\n\n# 二\n\n二的正文'
      // 大纲索引：0 = 一，1 = 甲，2 = 细节，3 = 乙，4 = 二
      expect(moveOutlineSection(nested, 3, 1, 'before')).toBe(
        '# 一\n\n## 乙\n\n乙的正文\n\n## 甲\n\n甲的正文\n\n### 细节\n\n细节正文\n\n# 二\n\n二的正文',
      )
    })
  })
})
