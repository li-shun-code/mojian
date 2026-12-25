import { expect, test } from './renderer-fixture'

test('update button sits next to settings and opens update confirmation dialog with release notes', async ({ renderer, page }) => {
  await renderer.open()

  const settingsButton = page.getByRole('button', { name: '首选项与设置 (Ctrl+,)' })
  await expect(settingsButton).toBeVisible()

  await renderer.setUpdateState({
    status: 'available',
    currentVersion: '0.12.7',
    version: '0.12.8',
    publishedAt: '2026-12-25T08:00:00Z',
    releaseUrl: 'https://github.com/li-shun-code/mojian/releases/tag/v0.12.8',
    notes: '### 更新内容\n- 新增 **安装向导** 简体中文界面与用户/全局安装选择\n- 支持点击 `检查更新` 查看更新说明弹窗',
  })

  const updateButton = page.getByRole('button', { name: '发现新版本 v0.12.8，点击查看更新' })
  await expect(updateButton).toBeVisible()
  await expect(updateButton.locator('.icon-button-badge')).toBeVisible()

  // Verify the update button sits immediately next to the settings button inside .status-controls
  const isAdjacent = await page.evaluate(() => {
    const controls = Array.from(document.querySelectorAll('.status-controls button'))
    const settingsIdx = controls.findIndex((el) => el.getAttribute('aria-label') === '首选项与设置 (Ctrl+,)')
    const updateIdx = controls.findIndex((el) => (el.getAttribute('aria-label') || '').includes('发现新版本'))
    return settingsIdx >= 0 && updateIdx === settingsIdx + 1
  })
  expect(isAdjacent).toBe(true)

  // Click update button -> modal opens asking whether to update + shows release notes
  await updateButton.click()
  const dialog = page.getByRole('dialog', { name: '软件更新' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('v0.12.7')
  await expect(dialog).toContainText('v0.12.8 · 2026-12-25')
  await expect(dialog).toContainText('发现新版本 v0.12.8，是否立即下载并更新？')
  await expect(dialog.locator('.update-notes-body h4')).toHaveText('更新内容')
  await expect(dialog.locator('.update-notes-body')).toContainText('新增 安装向导 简体中文界面与用户/全局安装选择')
  await expect(dialog.locator('.update-notes-body code')).toHaveText('检查更新')

  // Choosing "暂不更新" closes without calling downloadUpdate
  await dialog.getByRole('button', { name: '暂不更新' }).click()
  await expect(dialog).toBeHidden()
  expect(await page.evaluate(() => window.__mojianTest.getUpdateActionCounts().downloadUpdateCalls)).toBe(0)

  // Re-open and confirm "立即更新"
  await updateButton.click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '立即更新' }).click()
  expect(await page.evaluate(() => window.__mojianTest.getUpdateActionCounts().downloadUpdateCalls)).toBe(1)

  // Simulate download progress -> ready to install
  await renderer.setUpdateState({
    status: 'downloading',
    currentVersion: '0.12.7',
    version: '0.12.8',
    percent: 45,
    notes: '### 更新内容\n- 新增 **安装向导** 简体中文界面与用户/全局安装选择',
  })
  await expect(dialog).toContainText('正在下载安装包 v0.12.8… 45%')

  await renderer.setUpdateState({
    status: 'downloaded',
    currentVersion: '0.12.7',
    version: '0.12.8',
    percent: 100,
    notes: '### 更新内容\n- 新增 **安装向导** 简体中文界面与用户/全局安装选择',
  })
  await expect(dialog).toContainText('新版本 v0.12.8 已下载完成，是否立即关闭当前窗口并安装更新？')
  await dialog.getByRole('button', { name: '立即重启安装' }).click()
  expect(await page.evaluate(() => window.__mojianTest.getUpdateActionCounts().installUpdateCalls)).toBe(1)

  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
})

test('update dialog renders latest-version state cleanly when no update is available', async ({ renderer, page }) => {
  await renderer.open()
  await renderer.setUpdateState({
    status: 'not-available',
    currentVersion: '0.12.7',
    version: '0.12.7',
    notes: '- 当前版本支持右侧非 Markdown 文件预览抽屉',
  })

  await page.getByRole('button', { name: '检查更新' }).click()
  const dialog = page.getByRole('dialog', { name: '软件更新' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('当前已是最新版本（v0.12.7），无需更新。')
  await expect(dialog.locator('.update-notes-body')).toContainText('当前版本支持右侧非 Markdown 文件预览抽屉')
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(dialog).toBeHidden()
})
