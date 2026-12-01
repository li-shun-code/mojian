import { _electron as electron } from 'playwright'
import { expect, test } from '@playwright/test'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

async function launchTestApp(extraArgs: string[] = []) {
  const userDataPath = await mkdtemp(path.join(os.tmpdir(), 'mojian-assets-e2e-'))
  const app = await electron.launch({
    args: [`--user-data-dir=${userDataPath}`, path.resolve('.'), ...extraArgs],
  })
  return { app, userDataPath }
}

test('browses workspace image usage and includes the open document without changing files', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'mojian-assets-workspace-'))
  const assetsDirectory = path.join(root, 'assets')
  const docsDirectory = path.join(root, 'docs')
  const indexPath = path.join(root, 'index.md')
  const guidePath = path.join(docsDirectory, 'guide.md')
  const indexContent = '# 首页\n'
  const guideContent = '# 图片指南\n\n![封面](../assets/cover.png)'
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/6S8AAAAASUVORK5CYII=', 'base64')

  await mkdir(assetsDirectory, { recursive: true })
  await mkdir(docsDirectory, { recursive: true })
  await writeFile(path.join(assetsDirectory, 'cover.png'), png)
  await writeFile(path.join(assetsDirectory, 'draft.png'), png)
  await writeFile(path.join(assetsDirectory, 'notes.txt'), 'not an image')
  await writeFile(path.join(root, 'outside.png'), png)
  await writeFile(indexPath, indexContent, 'utf8')
  await writeFile(guidePath, guideContent, 'utf8')

  const { app, userDataPath } = await launchTestApp([indexPath])
  try {
    const page = await app.firstWindow()
    await expect(page.locator('.tiptap-editor h1')).toHaveText('首页', { timeout: 15_000 })

    await page.getByRole('tab', { name: '图片' }).click()
    await expect(page.getByText('2 张图片 · 1 张未引用')).toBeVisible()
    const coverAsset = page.locator('.workspace-asset').filter({ hasText: 'cover.png' })
    const draftAsset = page.locator('.workspace-asset').filter({ hasText: 'draft.png' })
    await expect(coverAsset).toContainText('已引用')
    await expect.poll(() => coverAsset.locator('img').evaluate((image) => (image as HTMLImageElement).naturalWidth)).toBe(1)
    await expect(coverAsset.getByRole('button', { name: 'docs/guide.md' })).toBeVisible()
    await expect(draftAsset).toContainText('未引用')
    await expect(page.getByText('outside.png', { exact: true })).toHaveCount(0)

    await coverAsset.getByRole('button', { name: 'docs/guide.md' }).click()
    await expect(page.locator('.tiptap-editor h1')).toHaveText('图片指南')

    await page.getByRole('button', { name: '切换到源码' }).click()
    await page.clock.install({ time: new Date('2026-12-01T04:00:00Z') })
    await page.getByRole('textbox', { name: 'Markdown 源码编辑器' }).fill('# 图片指南\n\n![草稿](../assets/draft.png)')

    await expect(coverAsset).toContainText('未引用')
    await expect(draftAsset).toContainText('已引用')
    await expect(draftAsset.getByRole('button', { name: 'docs/guide.md' })).toBeVisible()

    expect(await readFile(indexPath, 'utf8')).toBe(indexContent)
    expect(await readFile(guidePath, 'utf8')).toBe(guideContent)
    expect(await readFile(path.join(assetsDirectory, 'cover.png'))).toEqual(png)
  } finally {
    await app.close()
    await rm(userDataPath, { recursive: true, force: true })
    await rm(root, { recursive: true, force: true })
  }
})
