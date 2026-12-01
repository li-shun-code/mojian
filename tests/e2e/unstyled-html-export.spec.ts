import { expect, test } from './renderer-fixture'

test('exports semantic document content as unstyled HTML', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/content.md',
    content: '# Unstyled HTML\n\nBody text remains.\n\n![Pixel image](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=)\n\nFormula: $x^2$\n\n```mermaid\ngraph TD\n  A[Start] --> B[Finish]\n```',
  })
  await expect(page.locator('[data-diagram="mermaid"] svg').first()).toBeVisible()

  await renderer.setExportPath('C:/exports/unstyled-export.html')
  await renderer.setNextHtmlKind('unstyledHtml')
  await renderer.sendMenuCommand('file.exportUnstyledHtml')
  await expect.poll(async () => (await renderer.getExport('unstyledHtml'))?.content ?? '').not.toBe('')
  const html = (await renderer.getExport('unstyledHtml'))?.content ?? ''

  const exportDocument = await page.evaluate(async (exportHtml) => {
    const frame = document.createElement('iframe')
    frame.srcdoc = exportHtml
    document.body.append(frame)
    await new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }))
    const exported = frame.contentDocument
    const result = {
      title: exported?.title,
      heading: exported?.querySelector('article h1')?.textContent,
      bodyText: exported?.querySelector('article')?.textContent,
      hasImage: Boolean(exported?.querySelector('article img[src^="data:image/png"]')),
      formulaImages: exported?.querySelectorAll('article img[alt="数学公式"]').length ?? 0,
      hasDiagram: Boolean(exported?.querySelector('article .mermaid-export svg')),
      headStyleCount: exported?.head.querySelectorAll('style').length ?? 0,
    }
    frame.remove()
    return result
  }, html)

  expect(exportDocument).toMatchObject({
    title: 'content.md',
    heading: 'Unstyled HTML',
    hasImage: true,
    formulaImages: 1,
    hasDiagram: true,
    headStyleCount: 0,
  })
  expect(exportDocument.bodyText).toContain('Body text remains.')
  expect(html).toContain('class="mojian-document"')
})
