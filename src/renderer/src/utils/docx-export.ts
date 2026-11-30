import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  HeadingLevel,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx'

const DEFAULT_FONT = 'Microsoft YaHei'
const MONO_FONT = 'Consolas'
const MAX_IMAGE_WIDTH = 540

type InlineStyle = {
  bold?: boolean
  italics?: boolean
  strike?: boolean
  underline?: boolean
  code?: boolean
  highlight?: boolean
  link?: string
}

function decodeBase64Bytes(base64: string): Uint8Array {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

async function resolveImageData(
  src: string,
): Promise<{ data: Uint8Array; type: 'png' | 'jpg' | 'gif' | 'bmp'; width: number; height: number } | null> {
  if (!src) return null
  try {
    let dataUrl = src
    if (!src.startsWith('data:')) {
      const resp = await fetch(src)
      if (!resp.ok) return null
      const blob = await resp.blob()
      dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result ?? ''))
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(blob)
      })
    }

    const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/)
    if (!match) return null

    let rawType = match[1].toLowerCase()
    let base64Payload = match[2]
    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const img = new Image()
      img.onload = () => resolve({ width: img.naturalWidth || 320, height: img.naturalHeight || 180 })
      img.onerror = () => resolve({ width: 320, height: 180 })
      img.src = dataUrl
    })

    if (rawType === 'svg+xml' || rawType === 'webp') {
      const pngUrl = await new Promise<string | null>((resolve) => {
        const img = new Image()
        img.onload = () => {
          const canvas = document.createElement('canvas')
          canvas.width = img.naturalWidth || 400
          canvas.height = img.naturalHeight || 240
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            resolve(null)
            return
          }
          ctx.drawImage(img, 0, 0)
          resolve(canvas.toDataURL('image/png'))
        }
        img.onerror = () => resolve(null)
        img.src = dataUrl
      })
      if (!pngUrl) return null
      const pngMatch = pngUrl.match(/^data:image\/png;base64,(.+)$/)
      if (!pngMatch) return null
      rawType = 'png'
      base64Payload = pngMatch[1]
    }

    const mappedType: 'png' | 'jpg' | 'gif' | 'bmp' =
      rawType === 'jpeg' || rawType === 'jpg'
        ? 'jpg'
        : rawType === 'gif'
          ? 'gif'
          : rawType === 'bmp'
            ? 'bmp'
            : 'png'

    const scale = dims.width > MAX_IMAGE_WIDTH ? MAX_IMAGE_WIDTH / dims.width : 1
    return {
      data: decodeBase64Bytes(base64Payload),
      type: mappedType,
      width: Math.max(24, Math.round(dims.width * scale)),
      height: Math.max(24, Math.round(dims.height * scale)),
    }
  } catch {
    return null
  }
}

async function collectInlineChildren(
  node: Node,
  style: InlineStyle,
): Promise<Array<TextRun | ExternalHyperlink | ImageRun>> {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent ?? ''
    if (!text) return []
    const run = new TextRun({
      text,
      font: style.code ? MONO_FONT : DEFAULT_FONT,
      size: style.code ? 20 : 22,
      bold: style.bold,
      italics: style.italics,
      strike: style.strike,
      underline: style.underline || style.link ? {} : undefined,
      color: style.link ? '2563EB' : style.code ? 'B91C1C' : '1F2937',
      highlight: style.highlight ? 'yellow' : undefined,
      shading: style.code ? { type: ShadingType.CLEAR, fill: 'F3F4F6' } : undefined,
    })
    if (style.link) {
      return [
        new ExternalHyperlink({
          link: style.link,
          children: [run],
        }),
      ]
    }
    return [run]
  }

  if (node.nodeType !== Node.ELEMENT_NODE) return []
  const el = node as HTMLElement
  const tag = el.tagName.toLowerCase()

  if (tag === 'br') {
    return [new TextRun({ break: 1 })]
  }

  if (tag === 'img') {
    const src = el.getAttribute('src') ?? ''
    const resolved = await resolveImageData(src)
    if (resolved) {
      return [
        new ImageRun({
          data: resolved.data,
          type: resolved.type,
          transformation: { width: resolved.width, height: resolved.height },
        }),
      ]
    }
    const alt = el.getAttribute('alt') || '图片'
    return [new TextRun({ text: `[${alt}]`, font: DEFAULT_FONT, italics: true, color: '6B7280' })]
  }

  const nextStyle: InlineStyle = { ...style }
  if (tag === 'strong' || tag === 'b') nextStyle.bold = true
  else if (tag === 'em' || tag === 'i') nextStyle.italics = true
  else if (tag === 's' || tag === 'del' || tag === 'strike') nextStyle.strike = true
  else if (tag === 'u') nextStyle.underline = true
  else if (tag === 'code') nextStyle.code = true
  else if (tag === 'mark') nextStyle.highlight = true
  else if (tag === 'a') {
    const href = el.getAttribute('href')
    if (href && /^https?:\/\/|^mailto:/i.test(href)) nextStyle.link = href
  }

  const results: Array<TextRun | ExternalHyperlink | ImageRun> = []
  for (const child of Array.from(el.childNodes)) {
    results.push(...(await collectInlineChildren(child, nextStyle)))
  }
  return results
}

const HEADING_MAP: Record<string, { level: (typeof HeadingLevel)[keyof typeof HeadingLevel]; size: number }> = {
  h1: { level: HeadingLevel.HEADING_1, size: 40 },
  h2: { level: HeadingLevel.HEADING_2, size: 32 },
  h3: { level: HeadingLevel.HEADING_3, size: 27 },
  h4: { level: HeadingLevel.HEADING_4, size: 24 },
  h5: { level: HeadingLevel.HEADING_5, size: 22 },
  h6: { level: HeadingLevel.HEADING_6, size: 21 },
}

async function convertBlock(
  el: HTMLElement,
  listDepth = 0,
): Promise<Array<Paragraph | Table>> {
  const tag = el.tagName.toLowerCase()

  if (tag in HEADING_MAP) {
    const cfg = HEADING_MAP[tag]
    const children = await collectInlineChildren(el, { bold: true })
    return [
      new Paragraph({
        heading: cfg.level,
        keepNext: true,
        spacing: { before: tag === 'h1' ? 280 : 220, after: 120 },
        border:
          tag === 'h1' || tag === 'h2'
            ? { bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 4 } }
            : undefined,
        children: children.map((child) =>
          child instanceof TextRun
            ? new TextRun({
                text: (el.textContent ?? ''),
                font: DEFAULT_FONT,
                size: cfg.size,
                bold: true,
                color: '111827',
              })
            : child,
        ).slice(0, 1).length > 0 && el.children.length === 0
          ? [new TextRun({ text: el.textContent ?? '', font: DEFAULT_FONT, size: cfg.size, bold: true, color: '111827' })]
          : children,
      }),
    ]
  }

  if (tag === 'p' || tag === 'div') {
    if (tag === 'div' && el.children.length > 0) {
      const blocks: Array<Paragraph | Table> = []
      for (const child of Array.from(el.children)) {
        blocks.push(...(await convertBlock(child as HTMLElement, listDepth)))
      }
      return blocks
    }
    const children = await collectInlineChildren(el, {})
    return [
      new Paragraph({
        spacing: { after: 140, line: 360 },
        children,
      }),
    ]
  }

  if (tag === 'blockquote') {
    const paragraphs: Paragraph[] = []
    const innerEls = Array.from(el.children)
    if (innerEls.length === 0) {
      paragraphs.push(
        new Paragraph({
          indent: { left: 420 },
          spacing: { before: 80, after: 120, line: 340 },
          border: { left: { style: BorderStyle.SINGLE, size: 18, color: '3B82F6', space: 10 } },
          shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
          children: await collectInlineChildren(el, { italics: true }),
        }),
      )
    } else {
      for (const child of innerEls) {
        const inline = await collectInlineChildren(child, {})
        paragraphs.push(
          new Paragraph({
            indent: { left: 420 },
            spacing: { before: 60, after: 100, line: 340 },
            border: { left: { style: BorderStyle.SINGLE, size: 18, color: '3B82F6', space: 10 } },
            shading: { type: ShadingType.CLEAR, fill: 'F8FAFC' },
            children: inline,
          }),
        )
      }
    }
    return paragraphs
  }

  if (tag === 'pre') {
    const codeText = el.textContent ?? ''
    const lines = codeText.replace(/\r\n?/g, '\n').split('\n')
    const runs: TextRun[] = []
    lines.forEach((line, idx) => {
      if (idx > 0) runs.push(new TextRun({ break: 1 }))
      runs.push(new TextRun({ text: line || ' ', font: MONO_FONT, size: 19, color: '1F2937' }))
    })
    return [
      new Paragraph({
        spacing: { before: 120, after: 160, line: 300 },
        indent: { left: 160, right: 160 },
        shading: { type: ShadingType.CLEAR, fill: 'F3F4F6' },
        border: {
          top: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 6 },
          bottom: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 6 },
          left: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 8 },
          right: { style: BorderStyle.SINGLE, size: 4, color: 'E5E7EB', space: 8 },
        },
        children: runs,
      }),
    ]
  }

  if (tag === 'hr') {
    return [
      new Paragraph({
        spacing: { before: 160, after: 160 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: 'D1D5DB', space: 1 } },
        children: [],
      }),
    ]
  }

  if (tag === 'ul' || tag === 'ol') {
    const isTaskList = el.getAttribute('data-type') === 'taskList'
    const blocks: Array<Paragraph | Table> = []
    for (const li of Array.from(el.children)) {
      if (li.tagName.toLowerCase() !== 'li') continue
      const liEl = li as HTMLElement
      const checked =
        liEl.getAttribute('data-checked') === 'true' ||
        Boolean(liEl.querySelector('input[type="checkbox"]:checked'))

      const nestedLists = Array.from(liEl.children).filter(
        (c) => c.tagName.toLowerCase() === 'ul' || c.tagName.toLowerCase() === 'ol',
      ) as HTMLElement[]

      const clone = liEl.cloneNode(true) as HTMLElement
      clone.querySelectorAll('ul, ol, input[type="checkbox"]').forEach((n) => n.remove())
      const inline = await collectInlineChildren(clone, {})

      if (isTaskList) {
        blocks.push(
          new Paragraph({
            indent: { left: 360 * (listDepth + 1) },
            spacing: { after: 80, line: 340 },
            children: [
              new TextRun({ text: checked ? '☑ ' : '☐ ', font: DEFAULT_FONT, size: 22, color: checked ? '2563EB' : '6B7280' }),
              ...inline,
            ],
          }),
        )
      } else if (tag === 'ul') {
        blocks.push(
          new Paragraph({
            bullet: { level: Math.min(listDepth, 3) },
            spacing: { after: 80, line: 340 },
            children: inline,
          }),
        )
      } else {
        blocks.push(
          new Paragraph({
            numbering: { reference: 'mojian-ordered-list', level: Math.min(listDepth, 3) },
            spacing: { after: 80, line: 340 },
            children: inline,
          }),
        )
      }

      for (const nested of nestedLists) {
        blocks.push(...(await convertBlock(nested, listDepth + 1)))
      }
    }
    return blocks
  }

  if (tag === 'table') {
    const trElements = Array.from(el.querySelectorAll('tr'))
    if (trElements.length === 0) return []
    const rows: TableRow[] = []
    for (let rIdx = 0; rIdx < trElements.length; rIdx += 1) {
      const tr = trElements[rIdx]
      const cellEls = Array.from(tr.children).filter(
        (c) => c.tagName.toLowerCase() === 'th' || c.tagName.toLowerCase() === 'td',
      ) as HTMLElement[]
      const isHeader = rIdx === 0 || cellEls.some((c) => c.tagName.toLowerCase() === 'th')
      const cells: TableCell[] = []
      for (const cellEl of cellEls) {
        const inline = await collectInlineChildren(cellEl, isHeader ? { bold: true } : {})
        const textAlign = cellEl.style.textAlign || cellEl.getAttribute('align') || ''
        const alignment =
          textAlign === 'center'
            ? AlignmentType.CENTER
            : textAlign === 'right'
              ? AlignmentType.RIGHT
              : AlignmentType.LEFT
        cells.push(
          new TableCell({
            shading: isHeader ? { type: ShadingType.CLEAR, fill: 'F3F4F6' } : undefined,
            margins: { top: 100, bottom: 100, left: 140, right: 140 },
            children: [
              new Paragraph({
                alignment,
                spacing: { after: 0, line: 300 },
                children: inline,
              }),
            ],
          }),
        )
      }
      if (cells.length > 0) {
        rows.push(new TableRow({ tableHeader: isHeader, children: cells }))
      }
    }
    if (rows.length === 0) return []
    return [
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows,
      }),
      new Paragraph({ spacing: { after: 120 }, children: [] }),
    ]
  }

  const fallbackInline = await collectInlineChildren(el, {})
  if (fallbackInline.length === 0) return []
  return [new Paragraph({ spacing: { after: 120, line: 340 }, children: fallbackInline })]
}

export async function buildDocxBase64FromHtml(title: string, bodyHtml: string): Promise<string> {
  const parser = new DOMParser()
  const parsed = parser.parseFromString(`<div>${bodyHtml}</div>`, 'text/html')
  const root = parsed.body.firstElementChild
  const children: Array<Paragraph | Table> = []

  if (root) {
    for (const node of Array.from(root.childNodes)) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        children.push(...(await convertBlock(node as HTMLElement, 0)))
      } else if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) {
        children.push(
          new Paragraph({
            spacing: { after: 140, line: 360 },
            children: [new TextRun({ text: node.textContent.trim(), font: DEFAULT_FONT, size: 22 })],
          }),
        )
      }
    }
  }

  if (children.length === 0) {
    children.push(new Paragraph({ children: [new TextRun({ text: '', font: DEFAULT_FONT })] }))
  }

  const doc = new Document({
    title,
    creator: 'Mojian',
    numbering: {
      config: [
        {
          reference: 'mojian-ordered-list',
          levels: [0, 1, 2, 3].map((level) => ({
            level,
            format: LevelFormat.DECIMAL,
            text: `%${level + 1}.`,
            alignment: AlignmentType.LEFT,
            style: { paragraph: { indent: { left: 360 * (level + 1), hanging: 240 } } },
          })),
        },
      ],
    },
    styles: {
      default: {
        document: {
          run: { font: DEFAULT_FONT, size: 22, color: '1F2937' },
          paragraph: { spacing: { line: 360, after: 140 } },
        },
      },
    },
    sections: [{ children }],
  })

  return Packer.toBase64String(doc)
}
