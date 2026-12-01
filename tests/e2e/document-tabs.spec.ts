import { expect, test } from './renderer-fixture'

async function openTab(renderer: import('./renderer-fixture').RendererHarness, page: import('@playwright/test').Page, filePath: string, content: string) {
  await renderer.openDocument({ path: filePath, content })
  await expect(page.getByRole('tab', { name: filePath.split('/').at(-1) ?? filePath })).toBeVisible()
}

test('right-click tab actions close tabs on either side and all tabs', async ({ renderer, page }) => {
  await renderer.open()
  const files = ['C:/notes/a.md', 'C:/notes/b.md', 'C:/notes/c.md']
  await openTab(renderer, page, files[0], '# Document A')
  await openTab(renderer, page, files[1], '# Document B')
  await openTab(renderer, page, files[2], '# Document C')
  await expect(page.getByRole('tab', { name: 'c.md' })).toBeVisible()
  await page.getByRole('tab', { name: 'c.md' }).click()
  await expect(page.locator('.tiptap-editor')).toContainText('Document C')

  await page.getByRole('tab', { name: 'b.md' }).click({ button: 'right' })
  const menu = page.getByRole('menu', { name: '标签页操作' })
  await expect(menu).toBeVisible()
  await menu.getByRole('menuitem', { name: '关闭左侧标签' }).click()
  await expect(page.getByRole('tab', { name: 'a.md' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'b.md' })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'c.md' })).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('tab', { name: 'b.md' }).click({ button: 'right' })
  await page.getByRole('menu', { name: '标签页操作' }).getByRole('menuitem', { name: '关闭右侧标签' }).click()
  await expect(page.getByRole('tab', { name: 'c.md' })).toHaveCount(0)
  await expect(page.getByRole('tab', { name: 'b.md' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.locator('.tiptap-editor')).toContainText('Document B')

  await page.getByRole('tab', { name: 'b.md' }).click({ button: 'right' })
  await page.getByRole('menu', { name: '标签页操作' }).getByRole('menuitem', { name: '关闭所有标签' }).click()
  await expect(page.locator('.document-tab')).toHaveCount(1)
  await expect(page.getByRole('tab', { name: '功能介绍' })).toBeVisible()
})

test('bulk tab close asks once before discarding multiple unsaved documents', async ({ renderer, page }) => {
  await renderer.open()
  await openTab(renderer, page, 'C:/notes/saved.md', '# Saved document')

  await page.getByRole('button', { name: '新建标签页' }).click()
  await page.getByRole('button', { name: '切换到源码' }).click()
  await page.getByRole('textbox', { name: 'Markdown 源码编辑器' }).fill('First unsaved content')

  await page.getByRole('button', { name: '新建标签页' }).click()
  await page.getByRole('button', { name: '切换到源码' }).click()
  await page.getByRole('textbox', { name: 'Markdown 源码编辑器' }).fill('Second unsaved content')

  const closeAllTab = page.getByRole('tab', { name: /未命名文档 2/ })
  await closeAllTab.click({ button: 'right' })
  const menu = page.getByRole('menu', { name: '标签页操作' })
  let dialogCount = 0
  page.on('dialog', async (dialog) => {
    dialogCount += 1
    await dialog.dismiss()
  })
  await menu.getByRole('menuitem', { name: '关闭所有标签' }).click()
  await expect(page.locator('.document-tab')).toHaveCount(3)
  expect(dialogCount).toBe(1)

  page.removeAllListeners('dialog')
  page.once('dialog', async (dialog) => {
    dialogCount += 1
    await dialog.accept()
  })
  await closeAllTab.click({ button: 'right' })
  await page.getByRole('menu', { name: '标签页操作' }).getByRole('menuitem', { name: '关闭所有标签' }).click()
  await expect(page.locator('.document-tab')).toHaveCount(1)
  await expect(page.getByRole('tab', { name: '功能介绍' })).toBeVisible()
  expect(dialogCount).toBe(2)
})
