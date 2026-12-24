import { expect, test } from './renderer-fixture'

const SAMPLE_LIST = [
  '## 2.1 列表查询与数据权限',
  '',
  '1. 基础过滤：排除已删除数据。',
  '2. 数据权限（三选一）：',
  '   - 管理员角色',
  '   - 普通用户',
  '   - VMware 兜底',
  '3. 账户划拨合并：额外查出划拨给当前用户的云主机 ID。',
  '4. 核心区分字段：区分平台申请开通与底层纳管同步。',
].join('\n')

async function placeCursorAtEnd(page: import('@playwright/test').Page, text: string) {
  const item = page.getByText(text, { exact: true })
  await expect(item).toBeVisible()
  await item.click()
  await expect(page.locator('.tiptap-editor')).toBeFocused()
  await expect.poll(async () => page.evaluate(() => window.getSelection()?.anchorNode?.textContent ?? '')).toContain(text)
  await page.keyboard.press('End')
  await expect.poll(async () => page.evaluate(() => window.getSelection()?.anchorOffset ?? -1)).toBeGreaterThanOrEqual(text.length)
  await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
}

test('preserves ordered list continuation number when exiting an empty middle item', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/ordered-list.md',
    content: SAMPLE_LIST,
  })

  await placeCursorAtEnd(page, 'VMware 兜底')

  // Image 1: create an empty nested bullet item under "2. 数据权限"
  await page.keyboard.press('Enter')
  // Image 2: exit nested bullet into outer ordered list ("3. |")
  await page.keyboard.press('Enter')
  // Image 3: exit empty outer ordered list item into a blank paragraph between the two <ol> blocks
  await page.keyboard.press('Enter')

  const orderedLists = page.locator('.tiptap-editor > ol')
  await expect(orderedLists).toHaveCount(2)
  await expect(orderedLists.nth(0)).not.toHaveAttribute('start', /.+/)
  await expect(orderedLists.nth(1)).toHaveAttribute('start', '3')
  await expect(orderedLists.nth(1).locator('> li').first()).toContainText('账户划拨合并')

  // Also verify serialized Markdown preserves the continuation number ("3. 账户划拨合并").
  await page.getByRole('button', { name: '切换到源码' }).click()
  await expect(page.getByRole('textbox', { name: 'Markdown 源码编辑器' })).toContainText('3. 账户划拨合并')
})

test('preserves ordered list continuation number on Shift+Tab out of an empty middle item', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/ordered-list-shift-tab.md',
    content: SAMPLE_LIST,
  })

  await placeCursorAtEnd(page, 'VMware 兜底')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Shift+Tab')

  const orderedLists = page.locator('.tiptap-editor > ol')
  await expect(orderedLists).toHaveCount(2)
  await expect(orderedLists.nth(1)).toHaveAttribute('start', '3')
})

test('preserves ordered list continuation number when starting list has start > 1', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/ordered-list-start-5.md',
    content: [
      '5. 第一项',
      '6. 第二项',
      '7. 第三项',
    ].join('\n'),
  })

  await placeCursorAtEnd(page, '第二项')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')

  const orderedLists = page.locator('.tiptap-editor > ol')
  await expect(orderedLists).toHaveCount(2)
  await expect(orderedLists.nth(0)).toHaveAttribute('start', '5')
  await expect(orderedLists.nth(1)).toHaveAttribute('start', '7')
})

test('does not renumber a separate ordered list after exiting the last item of an earlier list', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/separate-lists.md',
    content: [
      '## 第一节',
      '',
      '1. 第一项',
      '2. 第二项',
      '',
      '## 第二节',
      '',
      '1. 独立第一项',
      '2. 独立第二项',
    ].join('\n'),
  })

  await placeCursorAtEnd(page, '第二项')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')

  const orderedLists = page.locator('.tiptap-editor > ol')
  await expect(orderedLists).toHaveCount(2)
  await expect(orderedLists.nth(1)).not.toHaveAttribute('start', /.+/)
})
