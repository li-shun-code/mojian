import { expect, test } from './renderer-fixture'

test('inserts a code file and line range reference via /ref, previews on hover, and highlights in right drawer', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.setWorkspace('C:/repo', [
    { name: 'docs', path: 'C:/repo/docs', kind: 'directory', children: [] },
  ])
  await renderer.seedDocument(
    'C:/repo/services/order_service.py',
    [
      'from dataclasses import dataclass',
      '',
      'def create_order(user_id: str, sku: str) -> dict:',
      '    if not sku:',
      '        raise ValueError("missing sku")',
      '    return {"user_id": user_id, "sku": sku}',
      '',
      'def cancel_order(order_id: str) -> bool:',
      '    return True',
    ].join('\n'),
  )
  await renderer.openDocument({
    path: 'C:/repo/docs/design.md',
    content: '# 订单流程设计\n\n',
  })

  const editor = page.locator('.tiptap-editor')
  await editor.click()
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Enter')
  await page.keyboard.type('/ref')
  await expect(page.getByRole('option', { name: /引用文件代码行/ })).toBeVisible()
  await page.getByRole('option', { name: /引用文件代码行/ }).click()

  const modal = page.getByRole('dialog', { name: '引用文件与代码行' })
  await expect(modal).toBeVisible()
  await expect(modal.getByRole('option', { name: /order_service\.py/ })).toBeVisible()
  await modal.getByLabel('起始行').fill('3')
  await modal.getByLabel('结束行').fill('5')
  await expect(modal.locator('.code-ref-href-preview')).toContainText('../services/order_service.py#L3-L5')
  await modal.getByRole('button', { name: '插入引用' }).click()
  await expect(modal).toBeHidden()

  const insertedLink = editor.getByRole('link', { name: 'order_service.py#L3-L5' })
  await expect(insertedLink).toBeVisible()

  // Hovering the link shows a code snippet popover highlighting lines 3..5
  await insertedLink.hover()
  const popover = page.getByRole('tooltip')
  await expect(popover).toBeVisible()
  await expect(popover).toContainText('order_service.py')
  await expect(popover).toContainText('第 3-5 行')
  const highlightedLines = popover.locator('.link-code-preview-line.is-highlighted')
  await expect(highlightedLines).toHaveCount(3)
  await expect(highlightedLines.nth(0)).toContainText('def create_order')
  await expect(highlightedLines.nth(2)).toContainText('raise ValueError')

  // Clicking the link (or "在右侧打开") opens the right preview drawer and persistently highlights lines 3..5
  await insertedLink.click()
  const drawer = page.getByRole('complementary', { name: '文件预览抽屉' })
  await expect(drawer).toBeVisible()
  await expect(drawer.locator('.file-preview-line-pill')).toHaveText('第 3-5 行')
  await expect(drawer.locator('.cm-referenced-line')).toHaveCount(3)
  await expect(drawer.locator('.cm-referenced-line').nth(0)).toContainText('def create_order')

  // Clicking inside the drawer must preserve the referenced-line highlight band
  await drawer.locator('.cm-content').click()
  await expect(drawer.locator('.cm-referenced-line')).toHaveCount(3)
})

test('supports colon line syntax (file:line) when jumping to business code', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.seedDocument(
    'C:/repo/src/handler.ts',
    [
      'export function init() {}',
      'export function handleRequest(id: string) {',
      '  return id.trim()',
      '}',
    ].join('\n'),
  )
  await renderer.openDocument({
    path: 'C:/repo/docs/api.md',
    content: '# API 说明\n\n核心处理见 [handler.ts:2](../src/handler.ts:2)。',
  })

  await page.getByRole('link', { name: 'handler.ts:2' }).click()
  const drawer = page.getByRole('complementary', { name: '文件预览抽屉' })
  await expect(drawer).toBeVisible()
  await expect(drawer.locator('.file-preview-line-pill')).toHaveText('第 2 行')
  await expect(drawer.locator('.cm-referenced-line')).toHaveCount(1)
  await expect(drawer.locator('.cm-referenced-line')).toContainText('handleRequest')
})
