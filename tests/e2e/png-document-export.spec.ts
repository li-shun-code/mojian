import { expect, test } from './renderer-fixture'

const LONG_DOCUMENT = [
  '# Full document PNG export',
  '',
  ...Array.from({ length: 50 }, (_, index) => `Paragraph ${index + 1}: this content makes the document taller than the editor viewport and verifies that the exported image contains the full page.`),
  '',
  '| Name | Value |',
  '| :--- | ---: |',
  '| Left | 1 |',
  '| Right | 2 |',
  '',
  'Formula: $a^2 + b^2 = c^2$',
  '',
  '```mermaid',
  'graph TD',
  '  A[Start] --> B[Finish]',
  '```',
  '',
  '![Pixel image](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=)',
].join('\n')

function readPngSize(buffer: Buffer) {
  return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) }
}

test('exports the whole rendered document as one PNG taller than the editor viewport', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({ path: 'C:/notes/whole-document.md', content: LONG_DOCUMENT })
  await expect(page.locator('[data-diagram="mermaid"] svg').first()).toBeVisible()
  await expect(page.locator('.tiptap-editor [data-type="inline-math"]')).toHaveCount(1)
  await expect(page.locator('.tiptap-editor img[alt="Pixel image"]')).toBeVisible()

  const viewportHeight = await page.evaluate(() => window.innerHeight)
  await renderer.setExportPath('C:/exports/whole-document.png')
  await renderer.sendMenuCommand('file.exportPng')

  await expect.poll(async () => (await renderer.getExport('png'))?.content.length ?? 0, { timeout: 30_000 }).toBeGreaterThan(0)
  const exported = await renderer.getExport('png')
  expect(exported?.path).toBe('C:/exports/whole-document.png')
  expect(exported?.content).toMatch(/^data:image\/png;base64,/)

  const png = Buffer.from(exported?.content.split(',')[1] ?? '', 'base64')
  expect(png.subarray(1, 4).toString('ascii')).toBe('PNG')
  const { width, height } = readPngSize(png)
  expect(width).toBe(1760)
  expect(height).toBeGreaterThan(viewportHeight * 2)
  expect(height).toBeGreaterThan(4000)
})
