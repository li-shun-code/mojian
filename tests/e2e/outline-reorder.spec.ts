import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const OUTLINE_DOCUMENT = [
  '# 第一节',
  '',
  '第一节正文。',
  '',
  '## 第一节小节',
  '',
  '小节正文。',
  '',
  '# 第二节',
  '',
  '第二节正文。',
  '',
  '# 第三节',
  '',
  '第三节正文。',
].join('\n')

async function launchApp() {
  const userDataPath = await mkdtemp(path.join(os.tmpdir(), 'markdown-desk-outline-reorder-'))
  const app = await electron.launch({ args: [`--user-data-dir=${userDataPath}`, path.resolve('.')] })
  const page = await app.firstWindow()
  await expect(page.locator('.app-shell')).toBeVisible({ timeout: 15_000 })
  await app.evaluate(({ BrowserWindow }, document) => {
    BrowserWindow.getAllWindows()[0]?.webContents.send('document-opened', document)
  }, { path: path.join(userDataPath, 'outline-reorder.md'), content: OUTLINE_DOCUMENT })
  await expect(page.locator('.outline-list')).toBeVisible()
  return { app, page, userDataPath }
}

async function headingOrder(page: import('playwright').Page) {
  return page.locator('.tiptap-editor h1').allInnerTexts()
}

test('reorders sibling sections by dragging outline headings and supports undo and redo', async () => {
  const { app, page, userDataPath } = await launchApp()
  try {
    expect(await headingOrder(page)).toEqual(['第一节', '第二节', '第三节'])

    const thirdSection = page.getByRole('treeitem', { name: '第三节' })
    await thirdSection.locator('.outline-row').dragTo(page.getByRole('treeitem', { name: '第一节' }).locator('.outline-row'), {
      targetPosition: { x: 40, y: 2 },
    })

    // 拖到第一节上半部分 → 第三节移到最前，其正文与其他章节保持完整
    expect(await headingOrder(page)).toEqual(['第三节', '第一节', '第二节'])
    await expect(page.locator('.tiptap-editor p', { hasText: '第三节正文。' })).toBeVisible()
    await expect(page.locator('.tiptap-editor h2')).toHaveText('第一节小节')

    await page.keyboard.press('Control+Z')
    expect(await headingOrder(page)).toEqual(['第一节', '第二节', '第三节'])

    await page.keyboard.press('Control+Y')
    expect(await headingOrder(page)).toEqual(['第三节', '第一节', '第二节'])
  } finally {
    await app.close()
    await rm(userDataPath, { recursive: true, force: true })
  }
})

test('rejects dragging a section onto a heading of a different level', async () => {
  const { app, page, userDataPath } = await launchApp()
  try {
    await expect(page.getByRole('treeitem', { name: '第一节' }).getByRole('button', { name: '展开' })).toBeVisible()
    await page.getByRole('treeitem', { name: '第一节' }).getByRole('button', { name: '展开' }).click()
    await expect(page.getByRole('treeitem', { name: '第一节小节' })).toBeVisible()

    // 一级标题拖到二级标题上属于跨级别放置，文档不应改变
    await page.getByRole('treeitem', { name: '第二节' }).locator('.outline-row').dragTo(
      page.getByRole('treeitem', { name: '第一节小节' }).locator('.outline-row'),
      { targetPosition: { x: 40, y: 2 } },
    )
    expect(await headingOrder(page)).toEqual(['第一节', '第二节', '第三节'])
    await expect(page.locator('.tiptap-editor h2')).toHaveText('第一节小节')
  } finally {
    await app.close()
    await rm(userDataPath, { recursive: true, force: true })
  }
})

test('reorders sections from the outline in source mode', async () => {
  const { app, page, userDataPath } = await launchApp()
  try {
    await page.getByRole('button', { name: '切换到源码' }).click()
    const source = page.getByRole('textbox', { name: 'Markdown 源码编辑器' })
    await expect(source).toBeVisible()

    await page.getByRole('treeitem', { name: '第三节' }).locator('.outline-row').dragTo(
      page.getByRole('treeitem', { name: '第一节' }).locator('.outline-row'),
      { targetPosition: { x: 40, y: 2 } },
    )

    await expect.poll(() => source.inputValue()).toBe([
      '# 第三节',
      '',
      '第三节正文。',
      '',
      '# 第一节',
      '',
      '第一节正文。',
      '',
      '## 第一节小节',
      '',
      '小节正文。',
      '',
      '# 第二节',
      '',
      '第二节正文。',
    ].join('\n'))

    await page.keyboard.press('Control+Z')
    await expect.poll(() => source.inputValue()).toBe(OUTLINE_DOCUMENT)
  } finally {
    await app.close()
    await rm(userDataPath, { recursive: true, force: true })
  }
})
