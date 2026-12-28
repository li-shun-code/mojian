import { expect, test } from './renderer-fixture'

test('clicking an HTML link opens a read-only right preview drawer without switching tabs or sidebar', async ({ renderer, page }) => {
  await renderer.open()
  await page.evaluate(() => {
    window.__mojianTest.seedDocument(
      'C:/notes/diagrams/system-context.html',
      '<!doctype html><html><body><h1>Study Notebook</h1><p>Architecture preview</p></body></html>',
    )
  })
  await renderer.openDocument({
    path: 'C:/notes/设计文档.md',
    content: '# 设计文档\n\n[打开 L1 HTML 源图](diagrams/system-context.html)',
  })

  await expect(page.getByRole('tab', { name: '设计文档.md' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: '文件' }).click()
  await expect(page.getByRole('tab', { name: '文件' })).toHaveAttribute('aria-selected', 'true')

  await page.getByRole('link', { name: '打开 L1 HTML 源图' }).click()

  const drawer = page.getByRole('complementary', { name: '文件预览抽屉' })
  await expect(drawer).toBeVisible()
  await expect(drawer.locator('.file-preview-name')).toHaveText('system-context.html')
  await expect(drawer.locator('.file-preview-badge')).toHaveText('HTML')
  await expect(drawer.locator('.file-preview-readonly')).toHaveText('只读')
  await expect(drawer.locator('iframe.file-preview-iframe')).toBeVisible()

  await expect(page.locator('.document-tab')).toHaveCount(1)
  await expect(page.getByRole('tab', { name: '设计文档.md' })).toHaveAttribute('aria-selected', 'true')
  await page.getByRole('tab', { name: '文件' }).click()
  await expect(page.getByRole('tab', { name: '文件' })).toHaveAttribute('aria-selected', 'true')

  await drawer.getByRole('button', { name: '源码' }).click()
  const sourceRegion = drawer.getByRole('textbox', { name: '只读预览：system-context.html' })
  await expect(sourceRegion).toBeVisible()
  await expect(drawer.locator('.cm-content')).toContainText('<h1>Study Notebook</h1>')

  await drawer.getByRole('button', { name: '关闭文件预览' }).click()
  await expect(drawer).toBeHidden()
})

test('clicking a code link with #L line anchor highlights the line in read-only CodeMirror and closes on Escape', async ({ renderer, page }) => {
  await renderer.open()
  await page.evaluate(() => {
    window.__mojianTest.seedDocument(
      'C:/notes/app/tool_capabilities.py',
      [
        '"""Render capability questions."""',
        '',
        'from __future__ import annotations',
        '',
        'import re',
      ].join('\n'),
    )
  })
  await renderer.openDocument({
    path: 'C:/notes/设计文档.md',
    content: '# 设计文档\n\n[tool_capabilities.py](app/tool_capabilities.py#L3)',
  })

  await page.getByRole('link', { name: 'tool_capabilities.py' }).click()

  const drawer = page.getByRole('complementary', { name: '文件预览抽屉' })
  await expect(drawer).toBeVisible()
  await expect(drawer.locator('.file-preview-badge')).toHaveText('Python')
  await expect(drawer.locator('.cm-content')).toContainText('from __future__ import annotations')
  await expect(drawer.locator('.cm-referenced-line')).toContainText('from __future__ import annotations')

  await drawer.locator('.cm-content').click()
  await page.keyboard.type('MUTATED')
  await expect(drawer.locator('.cm-content')).not.toContainText('MUTATED')

  await page.keyboard.press('Escape')
  await expect(drawer).toBeHidden()
  await expect(page.getByRole('tab', { name: '设计文档.md' })).toHaveAttribute('aria-selected', 'true')
})

test('previewing image, pdf, and unsupported files avoids readMarkdown text reads and shows appropriate views', async ({ renderer, page }) => {
  await renderer.open()
  await page.evaluate(() => {
    const windowAny = window as unknown as {
      __readMarkdownCalls: string[]
      desktop: { readMarkdown: (path: string) => Promise<string> }
    }
    windowAny.__readMarkdownCalls = []
    const originalRead = windowAny.desktop.readMarkdown.bind(windowAny.desktop)
    windowAny.desktop.readMarkdown = async (filePath: string) => {
      windowAny.__readMarkdownCalls.push(filePath)
      return originalRead(filePath)
    }
  })

  await renderer.openDocument({
    path: 'C:/notes/附件清单.md',
    content: [
      '# 附件清单',
      '',
      '- [示意图](assets/diagram.png)',
      '- [规范文档](docs/spec.pdf)',
      '- [构建产物](dist/bundle.zip)',
    ].join('\n'),
  })

  const drawer = page.getByRole('complementary', { name: '文件预览抽屉' })

  await page.getByRole('link', { name: '示意图' }).click()
  await expect(drawer.locator('.file-preview-badge')).toHaveText('图片')
  await expect(drawer.locator('img.file-preview-image')).toBeVisible()
  await drawer.getByRole('button', { name: '放大' }).click()
  await expect(drawer.getByRole('button', { name: '重置缩放' })).toHaveText('120%')

  await page.getByRole('link', { name: '规范文档' }).click()
  await expect(drawer.locator('.file-preview-badge')).toHaveText('PDF')
  await expect(drawer.locator('iframe.file-preview-iframe')).toBeVisible()

  await page.getByRole('link', { name: '构建产物' }).click()
  await expect(drawer.locator('.file-preview-badge')).toHaveText('ZIP')
  const fallback = drawer.locator('.file-preview-fallback')
  await expect(fallback).toContainText('暂不支持直接预览此格式')
  await expect(fallback.getByRole('button', { name: '用系统默认程序打开' })).toBeVisible()
  await expect(fallback.getByRole('button', { name: '在文件夹中显示' })).toBeVisible()

  const readCalls = await page.evaluate(() => (window as unknown as { __readMarkdownCalls: string[] }).__readMarkdownCalls)
  expect(readCalls.some((p) => /diagram\.png|spec\.pdf|bundle\.zip/i.test(p))).toBe(false)
})
