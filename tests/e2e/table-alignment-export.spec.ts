import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from './renderer-fixture'

test('HTML and Word exports keep Markdown table column alignment', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/aligned-table.md',
    content: '| Left | Right | Center |\n| :--- | ---: | :---: |\n| First | Second | Third |',
  })

  const table = page.locator('.tiptap-editor table').filter({ hasText: 'First' })
  await expect(table.locator('th').nth(0)).toHaveCSS('text-align', 'left')
  await expect(table.locator('th').nth(1)).toHaveCSS('text-align', 'right')
  await expect(table.locator('th').nth(2)).toHaveCSS('text-align', 'center')

  await renderer.setExportPath('C:/exports/aligned-table.html')
  await renderer.sendMenuCommand('file.exportHtml')
  await expect.poll(async () => (await renderer.getExport('html'))?.content ?? '').not.toBe('')
  const html = (await renderer.getExport('html'))?.content ?? ''
  expect(html).toMatch(/<th[^>]*style="[^"]*text-align:\s*left/)
  expect(html).toMatch(/<th[^>]*style="[^"]*text-align:\s*right/)
  expect(html).toMatch(/<th[^>]*style="[^"]*text-align:\s*center/)

  await renderer.setExportPath('C:/exports/aligned-table-unstyled.html')
  await renderer.setNextHtmlKind('unstyledHtml')
  await renderer.sendMenuCommand('file.exportUnstyledHtml')
  await expect.poll(async () => (await renderer.getExport('unstyledHtml'))?.content ?? '').not.toBe('')
  const unstyledHtml = (await renderer.getExport('unstyledHtml'))?.content ?? ''
  expect(unstyledHtml).not.toContain('<style>')
  expect(unstyledHtml).toMatch(/<th[^>]*style="[^"]*text-align:\s*left/)
  expect(unstyledHtml).toMatch(/<th[^>]*style="[^"]*text-align:\s*right/)
  expect(unstyledHtml).toMatch(/<th[^>]*style="[^"]*text-align:\s*center/)

  await renderer.setExportPath('C:/exports/aligned-table.docx')
  await renderer.sendMenuCommand('file.exportDocx')
  await expect.poll(async () => (await renderer.getExport('docx'))?.content ?? '').toContain('docx-b64:')

  const docxPayload = (await renderer.getExport('docx'))?.content.replace(/^docx-b64:/, '') ?? ''
  const archive = unzipSync(new Uint8Array(Buffer.from(docxPayload, 'base64')))
  const documentXml = strFromU8(archive['word/document.xml'])
  const cells = documentXml.match(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g) ?? []
  expect(cells.find((cell) => cell.includes('First'))).toMatch(/<w:jc\b[^>]*w:val="left"/)
  expect(cells.find((cell) => cell.includes('Second'))).toMatch(/<w:jc\b[^>]*w:val="right"/)
  expect(cells.find((cell) => cell.includes('Third'))).toMatch(/<w:jc\b[^>]*w:val="center"/)
})
