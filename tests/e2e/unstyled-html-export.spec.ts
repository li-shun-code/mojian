import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import os from 'node:os'
import path from 'node:path'

test('exports semantic document content as unstyled HTML through the native save flow', async () => {
  const userDataPath = await mkdtemp(path.join(os.tmpdir(), 'markdown-desk-unstyled-html-'))
  const imagePath = path.join(userDataPath, 'pixel.png')
  const outputPath = path.join(userDataPath, 'unstyled-export.html')
  await writeFile(imagePath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jxioAAAAASUVORK5CYII=', 'base64'))

  const app = await electron.launch({
    args: [`--user-data-dir=${userDataPath}`, path.resolve('.')],
  })

  try {
    const page = await app.firstWindow()
    await expect(page.locator('.app-shell')).toBeVisible({ timeout: 15_000 })

    await app.evaluate(({ BrowserWindow }, document) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send('document-opened', document)
    }, {
      path: path.join(userDataPath, 'content.md'),
      content: `# 无样式 HTML\n\n保留正文内容。\n\n![像素图片](${pathToFileURL(imagePath).href})\n\n公式：$x^2$\n\n\`\`\`mermaid\ngraph TD\n  A[开始] --> B[结束]\n\`\`\``,
    })
    await expect(page.locator('[data-diagram="mermaid"] svg').first()).toBeVisible({ timeout: 15_000 })

    await app.evaluate(({ BrowserWindow, dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path })
      BrowserWindow.getAllWindows()[0]?.webContents.send('menu-command', 'file.exportUnstyledHtml')
    }, outputPath)

    await expect.poll(async () => {
      try {
        await readFile(outputPath)
        return true
      } catch {
        return false
      }
    }, { timeout: 5_000 }).toBe(true)

    const html = await readFile(outputPath, 'utf8')
    const exportDocument = await page.evaluate(async (exportHtml) => {
      const frame = document.createElement('iframe')
      frame.srcdoc = exportHtml
      document.body.append(frame)
      await new Promise<void>((resolve) => frame.addEventListener('load', () => resolve(), { once: true }))
      const exported = frame.contentDocument
      const result = {
        title: exported?.title,
        heading: exported?.querySelector('article h1')?.textContent,
        bodyText: exported?.querySelector('article')?.textContent,
        hasImage: Boolean(exported?.querySelector('article img[src^="data:image/png"]')),
        formulaImages: exported?.querySelectorAll('article img[alt="数学公式"]').length ?? 0,
        hasDiagram: Boolean(exported?.querySelector('article .mermaid-export svg')),
        headStyleCount: exported?.head.querySelectorAll('style').length ?? 0,
      }
      frame.remove()
      return result
    }, html)

    expect(exportDocument).toMatchObject({
      title: 'content.md',
      heading: '无样式 HTML',
      hasImage: true,
      formulaImages: 1,
      hasDiagram: true,
      headStyleCount: 0,
    })
    expect(exportDocument.bodyText).toContain('保留正文内容。')
    expect(html).toContain('class="mojian-document"')
  } finally {
    await app.close()
    await rm(userDataPath, { recursive: true, force: true })
  }
})
