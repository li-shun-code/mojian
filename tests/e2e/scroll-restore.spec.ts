import { expect, test } from './renderer-fixture'

function longDocument(): string {
  return Array.from({ length: 200 }, (_, index) => [
    `## Section ${index}`,
    'First paragraph for scroll restoration.',
    'Second paragraph for scroll restoration.',
    '',
  ].join('\n')).join('\n')
}

test('reopening a document restores the previous reading position', async ({ renderer, page }) => {
  const filePath = 'C:/workspace/long-reading.md'
  await renderer.open({ startupDocument: { path: filePath, content: longDocument() } })
  await expect(page.locator('.tiptap-editor h2')).toHaveCount(200)
  await expect.poll(() => page.locator('.editor-scroll').evaluate((element) => {
    const scroller = element as HTMLElement
    return scroller.scrollHeight - scroller.clientHeight
  })).toBeGreaterThan(1000)

  const savedRatio = await page.locator('.editor-scroll').evaluate((element) => {
    const scroller = element as HTMLElement
    const previousBehavior = scroller.style.scrollBehavior
    scroller.style.scrollBehavior = 'auto'
    scroller.scrollTop = (scroller.scrollHeight - scroller.clientHeight) * 0.7
    scroller.dispatchEvent(new Event('scroll'))
    const ratio = scroller.scrollTop / (scroller.scrollHeight - scroller.clientHeight)
    scroller.style.scrollBehavior = previousBehavior
    return ratio
  })
  expect(savedRatio).toBeGreaterThan(0.6)

  const storageKey = `markdown-desk-scroll:${filePath.toLowerCase()}`
  await expect.poll(() => page.evaluate((key) => Number(localStorage.getItem(key)), storageKey)).toBeGreaterThan(0.5)

  await page.reload()
  await expect(page.locator('.tiptap-editor h2')).toHaveCount(200)
  await expect.poll(() => page.locator('.editor-scroll').evaluate((element) => {
    const scroller = element as HTMLElement
    const max = scroller.scrollHeight - scroller.clientHeight
    return max > 0 ? scroller.scrollTop / max : 0
  }), { timeout: 10_000 }).toBeGreaterThan(0.4)
})
