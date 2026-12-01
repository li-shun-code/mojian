import { expect, test } from './renderer-fixture'
import type { Page } from '@playwright/test'

test('exports visible math in HTML', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/math.md',
    content: '# Formula export\n\nInline formula: $\\frac{1}{2} + \\alpha$.\n\n$$\\sum_{i=1}^{3} i$$',
  })
  await expect.poll(() => page.locator('.tiptap-editor [data-type="inline-math"]').evaluateAll((nodes) =>
    nodes.some((node) => node.getAttribute('data-latex') === '\\frac{1}{2} + \\alpha'),
  )).toBe(true)
  await expect(page.locator('.tiptap-editor [data-type="block-math"]')).toHaveCount(1)

  await renderer.setExportPath('C:/exports/math.html')
  await renderer.sendMenuCommand('file.exportHtml')
  await expect.poll(async () => (await renderer.getExport('html'))?.content ?? '').not.toBe('')
  const html = (await renderer.getExport('html'))?.content ?? ''
  expect(await visibleFormulaCount(page, html)).toBe(2)
})

async function visibleFormulaCount(page: Page, html: string): Promise<number> {
  return page.evaluate(async (exportHtml) => {
    const frame = document.createElement('iframe')
    frame.style.cssText = 'position:fixed;left:-100000px;top:0;width:1000px;height:1200px;border:0;'
    document.body.append(frame)
    try {
      await new Promise<void>((resolve) => {
        frame.addEventListener('load', () => resolve(), { once: true })
        frame.srcdoc = exportHtml
      })
      const exported = frame.contentDocument
      if (!exported) return 0
      const images = Array.from(exported.querySelectorAll<HTMLImageElement>('img[alt="数学公式"]'))
      await Promise.all(images.map((image) => image.decode().catch(() => undefined)))
      return images.filter((image) => {
        const bounds = image.getBoundingClientRect()
        return image.complete && image.naturalWidth > 0 && bounds.width > 0 && bounds.height > 0
      }).length
    } finally {
      frame.remove()
    }
  }, html)
}
