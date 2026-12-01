import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from './renderer-fixture'

test('keeps the selected document theme in HTML, PDF, and Word exports', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/theme-preview.md',
    content: '# Theme preview\n\nThis text verifies the selected document theme.\n',
  })
  await renderer.sendMenuCommand({ type: 'theme.select', themeId: 'night' })
  await expect(page.locator('.app-shell')).toHaveAttribute('data-document-theme', 'night')

  await renderer.setExportPath('C:/exports/theme-preview.html')
  await renderer.sendMenuCommand('file.exportHtml')
  await expect.poll(async () => (await renderer.getExport('html'))?.content ?? '').not.toBe('')
  const html = (await renderer.getExport('html'))?.content ?? ''
  expect(html).toContain('class="mojian-document"')
  expect(html).toContain('This text verifies the selected document theme.')

  await renderer.setExportPath('C:/exports/theme-preview.docx')
  await renderer.sendMenuCommand('file.exportDocx')
  await expect.poll(async () => (await renderer.getExport('docx'))?.content ?? '').toContain('docx-b64:')
  const payload = (await renderer.getExport('docx'))?.content.replace(/^docx-b64:/, '') ?? ''
  const archive = unzipSync(new Uint8Array(Buffer.from(payload, 'base64')))
  const documentXml = strFromU8(archive['word/document.xml'])
  expect(documentXml).toContain('This text verifies the selected document theme.')
})
