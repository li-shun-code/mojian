import { describe, expect, it } from 'vitest'
import {
  classifyDocumentKind,
  formatLineRangeLabel,
  formatLineRangeTag,
  getPreviewBadgeLabel,
  parseLineAnchor,
  parseLineRange,
  shouldReadTextContent,
  splitFileReferenceTarget,
  toRelativeReferencePath,
} from '../src/shared/document-kind'

describe('document-kind classification', () => {
  it('classifies markdown, html, code, image, pdf, and unsupported files', () => {
    expect(classifyDocumentKind('C:/docs/设计文档.md')).toBe('markdown')
    expect(classifyDocumentKind('C:/docs/README.MDOWN')).toBe('markdown')
    expect(classifyDocumentKind('C:/docs/system-context.html')).toBe('html')
    expect(classifyDocumentKind('C:/docs/report.HTM')).toBe('html')
    expect(classifyDocumentKind('C:/src/tool_capabilities.py')).toBe('code')
    expect(classifyDocumentKind('C:/src/AiTutorPanel.tsx')).toBe('code')
    expect(classifyDocumentKind('C:/src/Dockerfile')).toBe('code')
    expect(classifyDocumentKind('C:/src/.env.local')).toBe('code')
    expect(classifyDocumentKind('C:/assets/diagram.svg')).toBe('image')
    expect(classifyDocumentKind('C:/assets/cover.PNG')).toBe('image')
    expect(classifyDocumentKind('C:/docs/spec.pdf')).toBe('pdf')
    expect(classifyDocumentKind('C:/dist/archive.zip')).toBe('unsupported')
  })

  it('determines which file kinds should be read as UTF-8 text', () => {
    expect(shouldReadTextContent('markdown', 'a.md')).toBe(true)
    expect(shouldReadTextContent('html', 'a.html')).toBe(true)
    expect(shouldReadTextContent('code', 'a.py')).toBe(true)
    expect(shouldReadTextContent('image', 'a.svg')).toBe(true)
    expect(shouldReadTextContent('image', 'a.png')).toBe(false)
    expect(shouldReadTextContent('pdf', 'a.pdf')).toBe(false)
    expect(shouldReadTextContent('unsupported', 'a.zip')).toBe(false)
  })

  it('returns clear preview badge labels and parses line ranges', () => {
    expect(getPreviewBadgeLabel('code', 'tool_capabilities.py')).toBe('Python')
    expect(getPreviewBadgeLabel('code', 'AiTutorPanel.tsx')).toBe('TSX')
    expect(getPreviewBadgeLabel('html', 'system-context.html')).toBe('HTML')
    expect(getPreviewBadgeLabel('image', 'diagram.svg')).toBe('SVG 图片')
    expect(getPreviewBadgeLabel('image', 'cover.png')).toBe('图片')
    expect(getPreviewBadgeLabel('pdf', 'spec.pdf')).toBe('PDF')
    expect(getPreviewBadgeLabel('unsupported', 'archive.zip')).toBe('ZIP')

    expect(parseLineAnchor('L42')).toBe(42)
    expect(parseLineAnchor('L10-L20')).toBe(10)
    expect(parseLineAnchor('15')).toBe(15)
    expect(parseLineAnchor('section-heading')).toBeNull()
    expect(parseLineAnchor(undefined)).toBeNull()

    expect(parseLineRange('L10-L25')).toEqual({ startLine: 10, endLine: 25 })
    expect(parseLineRange('L10-5')).toEqual({ startLine: 10, endLine: 10 })
    expect(formatLineRangeTag({ startLine: 10, endLine: 25 })).toBe('L10-L25')
    expect(formatLineRangeTag({ startLine: 7, endLine: 7 })).toBe('L7')
    expect(formatLineRangeLabel({ startLine: 10, endLine: 25 })).toBe('第 10-25 行')
  })

  it('splits hash and colon file references and computes relative paths', () => {
    expect(splitFileReferenceTarget('src/order.py#L42-L58')).toEqual({
      targetPath: 'src/order.py',
      anchorPart: 'L42-L58',
      lineRange: { startLine: 42, endLine: 58 },
    })
    expect(splitFileReferenceTarget('src/order.py:42')).toEqual({
      targetPath: 'src/order.py',
      anchorPart: 'L42',
      lineRange: { startLine: 42, endLine: 42 },
    })
    expect(splitFileReferenceTarget('C:/repo/src/order.py:12-20')).toEqual({
      targetPath: 'C:/repo/src/order.py',
      anchorPart: 'L12-L20',
      lineRange: { startLine: 12, endLine: 20 },
    })
    expect(splitFileReferenceTarget('C:/repo/src/order.py')).toEqual({
      targetPath: 'C:/repo/src/order.py',
      anchorPart: '',
      lineRange: null,
    })

    expect(toRelativeReferencePath('C:\\repo\\docs', 'C:\\repo\\src\\order.py')).toBe('../src/order.py')
    expect(toRelativeReferencePath('C:/repo', 'C:/repo/src/order.py')).toBe('src/order.py')
  })
})
