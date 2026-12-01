import { expect, test } from './renderer-fixture'

const root = 'C:/workspace'
const indexPath = `${root}/index.md`
const guidePath = `${root}/docs/guide.md`
const indexContent = '# Home\n'
const guideContent = '# Image guide\n\n![Cover](../assets/cover.png)'

test('browses workspace image usage and includes the open document', async ({ renderer, page }) => {
  await renderer.open({ documents: { [indexPath]: indexContent, [guidePath]: guideContent } })
  await renderer.setWorkspace(root, [
    { name: 'index.md', path: indexPath, kind: 'file' },
    { name: 'docs', path: `${root}/docs`, kind: 'directory', children: [
      { name: 'guide.md', path: guidePath, kind: 'file' },
    ] },
  ], [
    {
      name: 'cover.png', path: `${root}/assets/cover.png`, relativePath: 'assets/cover.png',
      referencedBy: [{ path: guidePath, relativePath: 'docs/guide.md' }],
    },
    { name: 'draft.png', path: `${root}/assets/draft.png`, relativePath: 'assets/draft.png', referencedBy: [] },
  ])
  await renderer.openDocument({ path: indexPath, content: indexContent })

  await page.getByRole('tab', { name: '图片' }).click()
  await expect(page.getByText('2 张图片 · 1 张未引用')).toBeVisible()
  const coverAsset = page.locator('.workspace-asset').filter({ hasText: 'cover.png' })
  const draftAsset = page.locator('.workspace-asset').filter({ hasText: 'draft.png' })
  await expect(coverAsset).toContainText('已引用')
  await expect(coverAsset.getByRole('button', { name: 'docs/guide.md' })).toBeVisible()
  await expect(draftAsset).toContainText('未引用')

  await coverAsset.getByRole('button', { name: 'docs/guide.md' }).click()
  await expect(page.locator('.tiptap-editor h1')).toHaveText('Image guide')

  await page.getByRole('button', { name: '切换到源码' }).click()
  await page.getByRole('textbox', { name: 'Markdown 源码编辑器' }).fill('# Image guide\n\n![Draft](../assets/draft.png)')
  await expect(coverAsset).toContainText('未引用')
  await expect(draftAsset).toContainText('已引用')
  await expect(draftAsset.getByRole('button', { name: 'docs/guide.md' })).toBeVisible()
})
