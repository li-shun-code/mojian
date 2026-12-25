import { describe, expect, it } from 'vitest'
import {
  classifyDocumentKind,
  getPreviewBadgeLabel,
  parseLineAnchor,
  shouldReadTextContent,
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

  it('returns clear preview badge labels and parses line anchors', () => {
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
  })
})
