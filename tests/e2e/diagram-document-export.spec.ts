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

test('shows Mermaid diagram title or Chinese diagram type in toolbar and preview modal', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/titles.md',
    content: [
      '# Diagram titles',
      '',
      '```mermaid',
      'flowchart LR',
      '  A[开始] --> B[结束]',
      '```',
      '',
      '```mermaid',
      '%% title: 异步消息分发',
      'flowchart LR',
      '  S[服务] --> MQ[RocketMQ]',
      '```',
      '',
      '```mermaid',
      'pie title 文档类型分布',
      '  "笔记" : 60',
      '  "方案" : 40',
      '```',
    ].join('\n'),
  })

  const labels = page.locator('[data-diagram="mermaid"] .mermaid-label')
  await expect(labels).toHaveText(['流程图', '异步消息分发', '文档类型分布'])

  const blocks = page.locator('[data-diagram="mermaid"]')
  await expect(blocks.nth(2).locator('svg')).toBeVisible()
  await blocks.nth(2).getByRole('button', { name: '全屏查看流程图' }).click()
  const dialog = page.getByRole('dialog', { name: '文档类型分布' })
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.preview-title')).toHaveText('文档类型分布')
  await expect(dialog.locator('.preview-type-badge')).toHaveText('饼图')
})
