import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'
import { strFromU8, unzipSync } from 'fflate'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

test('HTML and Word exports keep Markdown table column alignment', async () => {
  const userDataPath = await mkdtemp(path.join(os.tmpdir(), 'markdown-desk-table-export-e2e-'))
  const htmlPath = path.join(userDataPath, 'aligned-table.html')
  const unstyledHtmlPath = path.join(userDataPath, 'aligned-table-unstyled.html')
  const docxPath = path.join(userDataPath, 'aligned-table.docx')
  const app = await electron.launch({ args: [`--user-data-dir=${userDataPath}`, path.resolve('.')] })

  try {
    const page = await app.firstWindow()
    await expect(page.locator('.app-shell')).toBeVisible({ timeout: 15_000 })

    await app.evaluate(({ BrowserWindow }, document) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send('document-opened', document)
    }, {
      path: path.join(userDataPath, 'aligned-table.md'),
      content: '| Left | Right | Center |\n| :--- | ---: | :---: |\n| First | Second | Third |',
    })

    const table = page.locator('.tiptap-editor table').filter({ hasText: 'First' })
    await expect(table.locator('th').nth(0)).toHaveCSS('text-align', 'left')
    await expect(table.locator('th').nth(1)).toHaveCSS('text-align', 'right')
    await expect(table.locator('th').nth(2)).toHaveCSS('text-align', 'center')

    await app.evaluate(({ BrowserWindow, dialog }, outputPath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: outputPath })
      BrowserWindow.getAllWindows()[0]?.webContents.send('menu-command', 'file.exportHtml')
    }, htmlPath)
    await expect.poll(async () => {
      try {
        await readFile(htmlPath)
        return 'created'
      } catch {
        return 'pending'
      }
    }, { timeout: 30_000 }).toBe('created')

    const html = await readFile(htmlPath, 'utf8')
    expect(html).toMatch(/<th[^>]*style="[^"]*text-align:\s*left/)
    expect(html).toMatch(/<th[^>]*style="[^"]*text-align:\s*right/)
    expect(html).toMatch(/<th[^>]*style="[^"]*text-align:\s*center/)

    await app.evaluate(({ BrowserWindow, dialog }, outputPath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: outputPath })
      BrowserWindow.getAllWindows()[0]?.webContents.send('menu-command', 'file.exportUnstyledHtml')
    }, unstyledHtmlPath)
    await expect.poll(async () => {
      try {
        await readFile(unstyledHtmlPath)
        return 'created'
      } catch {
        return 'pending'
      }
    }, { timeout: 30_000 }).toBe('created')

    const unstyledHtml = await readFile(unstyledHtmlPath, 'utf8')
    expect(unstyledHtml).not.toContain('<style>')
    expect(unstyledHtml).toMatch(/<th[^>]*style="[^"]*text-align:\s*left/)
    expect(unstyledHtml).toMatch(/<th[^>]*style="[^"]*text-align:\s*right/)
    expect(unstyledHtml).toMatch(/<th[^>]*style="[^"]*text-align:\s*center/)

    await app.evaluate(({ BrowserWindow, dialog }, outputPath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: outputPath })
      BrowserWindow.getAllWindows()[0]?.webContents.send('menu-command', 'file.exportDocx')
    }, docxPath)
    await expect.poll(async () => {
      try {
        await readFile(docxPath)
        return 'created'
      } catch {
        return 'pending'
      }
    }, { timeout: 30_000 }).toBe('created')

    const archive = unzipSync(new Uint8Array(await readFile(docxPath)))
    const documentXml = strFromU8(archive['word/document.xml'])
    const cells = documentXml.match(/<w:tc(?:\s[^>]*)?>[\s\S]*?<\/w:tc>/g) ?? []
    expect(cells.find((cell) => cell.includes('First'))).toMatch(/<w:jc\b[^>]*w:val="left"/)
    expect(cells.find((cell) => cell.includes('Second'))).toMatch(/<w:jc\b[^>]*w:val="right"/)
    expect(cells.find((cell) => cell.includes('Third'))).toMatch(/<w:jc\b[^>]*w:val="center"/)
  } finally {
    await app.close()
    await rm(userDataPath, { recursive: true, force: true })
  }
})
