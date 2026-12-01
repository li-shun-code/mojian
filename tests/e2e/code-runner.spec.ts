import { expect, test } from './renderer-fixture'

test('runs code blocks and opens settings', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.openDocument({
    path: 'C:/notes/runner-e2e.md',
    content: '# Code runner test\n\n```javascript\nconsole.log("Hello from JavaScript runner")\n```\n\n```python\nprint("Hello from Python runner")\n```',
  })

  const badges = page.locator('.code-lang-badge')
  await expect(badges).toHaveCount(2)
  await expect(badges.nth(0)).toHaveValue('javascript')
  await expect(badges.nth(1)).toHaveValue('python')
  await expect(page.locator('.tiptap-editor pre').first()).toHaveCSS('background-color', 'rgb(248, 250, 252)')

  const runButtons = page.locator('.code-run-btn')
  await expect(runButtons).toHaveCount(2)
  await runButtons.nth(0).click()
  const dialog = page.locator('.code-runner-dialog')
  await expect(dialog).toBeVisible()
  await expect(dialog.locator('.code-runner-lang-badge')).toHaveText('javascript')
  await expect(dialog.locator('.code-runner-status')).toHaveText('成功 (0)')
  await expect(dialog.locator('.runner-output-stdout')).toContainText('Hello from JavaScript runner')

  await page.locator('.code-runner-dialog .dialog-close').click()
  await runButtons.nth(1).click()
  const pythonDialog = page.locator('.code-runner-dialog')
  await expect(pythonDialog.locator('.code-runner-lang-badge')).toHaveText('python')
  await expect(pythonDialog.locator('.runner-output-stdout')).toContainText('Hello from Python runner')
  await page.locator('.code-runner-dialog .dialog-close').click()

  await page.getByRole('button', { name: /首选项与设置/ }).click()
  const settings = page.locator('.settings-modal-card')
  await expect(settings).toBeVisible()
  const runnersTab = settings.getByRole('tab', { name: '代码执行器' })
  const themeTab = settings.getByRole('tab', { name: '主题' })
  await expect(runnersTab).toHaveAttribute('aria-selected', 'true')
  await themeTab.click()
  await expect(themeTab).toHaveAttribute('aria-selected', 'true')
  await expect(settings.locator('.settings-theme-tab')).toBeVisible()
  await page.locator('.settings-modal-close').click()
})
