import { expect, test } from './renderer-fixture'

test('exports rendered Mermaid diagrams in document HTML', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/flowchart.md',
    content: '# Export test\n\n```mermaid\ngraph TD\n  A[Start] --> B[Finish]\n```',
  })

  await expect(page.locator('[data-diagram="mermaid"] svg')).toBeVisible()
  await renderer.setExportPath('C:/exports/diagram-export.html')
  await renderer.sendMenuCommand('file.exportHtml')

  await expect.poll(async () => (await renderer.getExport('html'))?.content ?? '').not.toBe('')
  expect((await renderer.getExport('html'))?.content).toContain('<svg')
})
