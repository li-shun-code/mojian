import { expect, test } from './renderer-fixture'

test('selecting a built-in document theme updates the editor appearance', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({ path: 'C:/notes/theme.md', content: '# Theme preview\n\nTheme test content.' })

  await renderer.sendMenuCommand({ type: 'theme.select', themeId: 'night' })

  await expect(page.locator('.app-shell')).toHaveAttribute('data-document-theme', 'night')
  await expect(page.locator('.app-shell')).toHaveClass(/theme-dark/)
  await expect(page.locator('.mojian-document')).toBeVisible()
})
