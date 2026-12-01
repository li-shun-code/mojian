import { test, expect } from './renderer-fixture'

test('opens the editor shell with a blank document', async ({ renderer, page }) => {
  await renderer.open()

  await expect(page.locator('.tiptap-editor')).toBeVisible()
  await expect(page.locator('.document-tab')).toContainText('功能介绍')
})

test('opens the file passed at startup instead of restoring the previous file', async ({ renderer, page }) => {
  await renderer.open({
    lastFile: 'C:/notes/previous.md',
    documents: { 'C:/notes/previous.md': '# Previous file\n\nOld content.' },
    startupDocument: { path: 'C:/notes/current.md', content: '# Current file\n\nNew content.' },
  })

  await expect(page.locator('.tiptap-editor h1')).toHaveText('Current file')
  await expect(page.locator('.tiptap-editor')).toContainText('New content.')
  await expect(page.locator('.tiptap-editor')).not.toContainText('Old content.')
  await expect(page.locator('.document-tab')).toContainText('current.md')
  expect(await renderer.getStartupReadCount()).toBe(1)
})

test('navigates to a linked Markdown document', async ({ renderer, page }) => {
  await renderer.open()
  await page.evaluate(() => window.__mojianTest.seedDocument('C:/notes/second.md', '# Second document\n\nOpened from a link.'))
  await renderer.openDocument({
    path: 'C:/notes/first.md',
    content: '# First document\n\n[Open second](second.md)',
  })

  await page.getByRole('link', { name: 'Open second' }).click()

  await expect(page.locator('.tiptap-editor h1')).toHaveText('Second document')
  await expect(page.locator('.tiptap-editor')).toContainText('Opened from a link.')
})
