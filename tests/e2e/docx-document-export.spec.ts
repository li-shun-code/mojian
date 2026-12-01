import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from './renderer-fixture'

test('exports editable Word content with images, Mermaid, and formulas', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/word-export.md',
    content: `# Word export\n\nDOCX_EDITABLE_TEXT\n\n| Name | Content |\n| --- | --- |\n| Table cell | Editable |\n\n\`\`\`ts\nconst wordExport = true\n\`\`\`\n\n\`\`\`mermaid\ngraph TD\n  A[Start] --> B[Finish]\n\`\`\`\n\nFormula: $\\frac{1}{2} + \\alpha$\n\n![Pixel image](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/fFQAAAAASUVORK5CYII=)`,
  })
  await expect(page.locator('.tiptap-editor')).toContainText('DOCX_EDITABLE_TEXT')

  await renderer.setExportPath('C:/exports/word-export.docx')
  await renderer.sendMenuCommand('file.exportDocx')
  await expect.poll(async () => (await renderer.getExport('docx'))?.content ?? '').toContain('docx-b64:')

  const payload = (await renderer.getExport('docx'))?.content.replace(/^docx-b64:/, '') ?? ''
  const archive = unzipSync(new Uint8Array(Buffer.from(payload, 'base64')))
  const documentXml = strFromU8(archive['word/document.xml'])
  const media = Object.keys(archive).filter((name) => name.startsWith('word/media/'))

  expect(documentXml).toContain('DOCX_EDITABLE_TEXT')
  expect(documentXml).toContain('Table cell')
  expect(documentXml).toContain('wordExport')
  expect(media.length).toBeGreaterThanOrEqual(3)
})
