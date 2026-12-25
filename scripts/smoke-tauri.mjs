/* global document, fetch, setTimeout, window */
import { execFileSync, spawn } from 'node:child_process'
import console from 'node:console'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { chromium } from 'playwright'

const BASE_CDP_PORT = 9223
const runId = Date.now()
const userDataDir = path.join(os.tmpdir(), `mojian-smoke-wv2-${runId}`)
const firstDocument = path.join(os.tmpdir(), `mojian-smoke-first-${runId}.md`)
const secondDocument = path.join(os.tmpdir(), `mojian-smoke-second-${runId}.md`)
const assetTestDir = path.join(os.tmpdir(), `mojian-smoke-assets-${runId}`)
const assetSubDir = path.join(assetTestDir, 'flows')
const assetSvgDir = path.join(assetSubDir, 'assets')
const assetDocument = path.join(assetSubDir, '视频生成与取消.md')
const assetSvgPath = path.join(assetSvgDir, '视频生成与取消.svg')
const assetHtmlPath = path.join(assetSvgDir, '视频生成与取消.html')
const assetPyPath = path.join(assetSvgDir, 'tool_check.py')
const errors = []

fs.mkdirSync(userDataDir, { recursive: true })
fs.mkdirSync(assetSvgDir, { recursive: true })
fs.writeFileSync(firstDocument, '# First launch\n\nFirst startup document.', 'utf8')
fs.writeFileSync(secondDocument, '# Second launch\n\nSecond startup document.', 'utf8')
fs.writeFileSync(assetSvgPath, '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#2563eb"/></svg>', 'utf8')
fs.writeFileSync(assetHtmlPath, '<!doctype html><html><body><h1>流程图预览</h1></body></html>', 'utf8')
fs.writeFileSync(assetPyPath, '"""Check preview."""\nfrom __future__ import annotations\nVALUE = 1\n', 'utf8')
fs.writeFileSync(
  assetDocument,
  '# 本地 SVG\n\n![视频生成与取消](assets/视频生成与取消.svg)\n\n[打开 HTML 流程图](assets/视频生成与取消.html)\n\n[查看 Python 脚本](assets/tool_check.py#L2)',
  'utf8',
)

function startTauri(documentPath, port) {
  const isWin = process.platform === 'win32'
  const child = spawn(isWin ? 'npm.cmd' : 'npm', [
    'run', 'tauri:dev', '--', '--', '--', documentPath,
  ], {
    env: {
      ...process.env,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`,
      WEBVIEW2_USER_DATA_FOLDER: userDataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: isWin,
  })
  let logs = ''
  child.stdout?.on('data', (data) => { logs += data.toString() })
  child.stderr?.on('data', (data) => { logs += data.toString() })
  const exitPromise = new Promise((resolve) => child.on('exit', (code) => resolve(code)))
  return { child, exitPromise, getLogs: () => logs }
}

async function waitForCdp(port, app, timeoutMs = 90_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (app.child.exitCode !== null) {
      throw new Error(`Tauri process exited before CDP started (${app.child.exitCode}):\n${app.getLogs().slice(-2000)}`)
    }
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`)
      if (response.ok) return
    } catch {
      // Wait for WebView2 CDP to bind.
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`Timed out waiting for WebView2 CDP on port ${port}`)
}

async function connectPage(port) {
  const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`)
  const context = browser.contexts()[0]
  const page = context.pages().find((candidate) => candidate.url().includes('localhost:5173')) || context.pages()[0]
  if (!page) {
    await browser.close()
    throw new Error('Could not find Mojian page')
  }
  page.on('console', (message) => {
    if (message.type() !== 'error') return
    const location = message.location()?.url || ''
    if (location.endsWith('/favicon.ico')) return
    errors.push(`console.error: ${message.text()}${location ? ` (${location})` : ''}`)
  })
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`))
  return { browser, page }
}

function startBinary(documentPath) {
  const binaryName = process.platform === 'win32' ? 'mojian.exe' : 'mojian'
  const binaryPath = path.resolve('src-tauri', 'target', 'debug', binaryName)
  const child = spawn(binaryPath, [documentPath], {
    env: {
      ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: userDataDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let logs = ''
  child.stdout?.on('data', (data) => { logs += data.toString() })
  child.stderr?.on('data', (data) => { logs += data.toString() })
  const exitPromise = new Promise((resolve) => child.on('exit', (code) => resolve(code)))
  return { child, exitPromise, getLogs: () => logs }
}

async function waitForExit(app) {
  const code = await Promise.race([
    app.exitPromise,
    new Promise((resolve) => setTimeout(() => resolve('TIMEOUT'), 8_000)),
  ])
  if (code === 'TIMEOUT') throw new Error('Tauri process did not exit within 8s after window close')
  return code
}

async function closeWindow(page, browser, app) {
  let closeResult = 'OK'
  try {
    closeResult = await page.evaluate(async () => {
      try {
        await window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'main' })
        return 'OK'
      } catch (error) {
        return `ERR: ${String(error)}`
      }
    })
  } catch (error) {
    if (!String(error).includes('has been closed')) throw error
  }
  if (closeResult !== 'OK') throw new Error(`Tauri window close failed: ${closeResult}`)
  await browser.close().catch(() => {})
  await waitForExit(app)
}

let firstApp
let firstBrowser
let duplicateApp
let forwardedApp
let secondApp
let secondBrowser
try {
  firstApp = startTauri(firstDocument, BASE_CDP_PORT)
  await waitForCdp(BASE_CDP_PORT, firstApp)
  const first = await connectPage(BASE_CDP_PORT)
  firstBrowser = first.browser
  await first.page.locator('.tiptap-editor h1').waitFor({ state: 'visible', timeout: 15_000 })
  await first.page.waitForFunction(() => document.querySelector('.tiptap-editor h1')?.textContent === 'First launch')

  // Opening the same file again must exit the second process and keep a single tab.
  duplicateApp = startBinary(firstDocument)
  const duplicateExitCode = await waitForExit(duplicateApp)
  if (duplicateExitCode !== 0) throw new Error(`Duplicate-instance launch exited with ${duplicateExitCode}`)
  await new Promise((resolve) => setTimeout(resolve, 400))
  const duplicateTabCount = await first.page.locator('.document-tab').count()
  if (duplicateTabCount !== 1) throw new Error(`Expected 1 tab after reopening same file, got ${duplicateTabCount}`)
  if (firstApp.child.exitCode !== null) throw new Error('Primary instance exited after duplicate-instance launch')

  // Opening a different file while running must forward to the existing window as a second tab.
  forwardedApp = startBinary(secondDocument)
  const forwardedExitCode = await waitForExit(forwardedApp)
  if (forwardedExitCode !== 0) throw new Error(`Forwarded-instance launch exited with ${forwardedExitCode}`)
  await first.page.waitForFunction(() => document.querySelector('.tiptap-editor h1')?.textContent === 'Second launch', null, { timeout: 10_000 })
  const forwardedTabCount = await first.page.locator('.document-tab').count()
  if (forwardedTabCount !== 2) throw new Error(`Expected 2 tabs after opening second file, got ${forwardedTabCount}`)

  // Verify a relative local SVG with a Chinese filename loads via Tauri asset protocol.
  await first.page.evaluate(async (docPath) => {
    await window.__TAURI_INTERNALS__.invoke('open_markdown_path', { path: docPath })
  }, assetDocument)
  try {
    await first.page.waitForFunction(() => {
      const img = document.querySelector('.tiptap-editor img')
      return Boolean(img && img.complete && img.naturalWidth > 0)
    }, null, { timeout: 10_000 })
  } catch (err) {
    const diag = await first.page.evaluate(() => {
      const img = document.querySelector('.tiptap-editor img')
      return { src: img?.getAttribute('src') ?? null, complete: img?.complete, naturalWidth: img?.naturalWidth }
    })
    throw new Error(`SVG image did not load: ${JSON.stringify(diag)} | errors=${JSON.stringify(errors)} | ${err}`)
  }
  await first.page.locator('.tiptap-editor').click()
  await first.page.keyboard.press('Control+/')
  const assetSource = await first.page.locator('.source-editor').textContent()
  if (!assetSource?.includes('assets/视频生成与取消.svg')) {
    throw new Error(`Expected relative SVG path in source mode, got: ${assetSource}`)
  }
  await first.page.keyboard.press('Control+/')
  await first.page.locator('.tiptap-editor').waitFor({ state: 'visible', timeout: 5_000 })

  // Verify clicking HTML and Python links opens the read-only right preview drawer via real Tauri asset/fs bridges.
  await first.page.getByRole('link', { name: '打开 HTML 流程图' }).click()
  const previewDrawer = first.page.locator('.file-preview-drawer')
  await previewDrawer.waitFor({ state: 'visible', timeout: 10_000 })
  await first.page
    .frameLocator('.file-preview-drawer iframe.file-preview-iframe')
    .locator('h1')
    .waitFor({ state: 'visible', timeout: 10_000 })
  const htmlHeading = await first.page
    .frameLocator('.file-preview-drawer iframe.file-preview-iframe')
    .locator('h1')
    .textContent()
  if (!htmlHeading?.includes('流程图预览')) {
    throw new Error(`Expected HTML iframe heading, got: ${htmlHeading}`)
  }
  if (await first.page.locator('.document-tab').count() !== 3) {
    throw new Error(`HTML preview opened an extra tab: count=${await first.page.locator('.document-tab').count()}`)
  }

  await first.page.getByRole('link', { name: '查看 Python 脚本' }).click()
  await first.page.waitForFunction(() => {
    const content = document.querySelector('.file-preview-drawer .cm-content')
    return Boolean(content?.textContent?.includes('from __future__ import annotations'))
  }, null, { timeout: 10_000 })
  await first.page.keyboard.press('Escape')
  await previewDrawer.waitFor({ state: 'hidden', timeout: 5_000 })

  await closeWindow(first.page, first.browser, firstApp)
  firstBrowser = null

  // Reuse the same WebView profile: the second CLI-open must beat the previously opened document.
  secondApp = startTauri(secondDocument, BASE_CDP_PORT + 1)
  await waitForCdp(BASE_CDP_PORT + 1, secondApp)
  const second = await connectPage(BASE_CDP_PORT + 1)
  secondBrowser = second.browser
  const page = second.page
  await page.waitForFunction(() => document.querySelector('.tiptap-editor h1')?.textContent === 'Second launch', null, { timeout: 15_000 })
  await page.locator('.document-tab').getByText(path.basename(secondDocument)).waitFor({ state: 'visible' })

  // Verify source-mode scroll and close the real Tauri window cleanly.
  await page.locator('.tiptap-editor').click()
  await page.keyboard.press('Control+/')
  const sourceEditor = page.locator('.source-editor')
  await sourceEditor.waitFor({ state: 'visible', timeout: 5_000 })
  const sourceMetrics = await sourceEditor.evaluate((element) => ({
    scrollHeight: element.scrollHeight,
    clientHeight: element.clientHeight,
    overflowY: window.getComputedStyle(element).overflowY,
  }))
  if (sourceMetrics.overflowY !== 'hidden' || sourceMetrics.scrollHeight > sourceMetrics.clientHeight + 2) {
    throw new Error(`Source mode has an internal scrollbar: ${JSON.stringify(sourceMetrics)}`)
  }
  await page.keyboard.press('Control+/')
  await page.locator('.tiptap-editor').waitFor({ state: 'visible', timeout: 5_000 })
  await closeWindow(page, second.browser, secondApp)
  secondBrowser = null

  if (errors.length > 0) throw new Error(`Runtime console/page errors:\n${errors.join('\n')}`)
  console.log('smoke:tauri ok (single-instance dedup/forward, startup-file precedence, source-mode scroll, clean window close, 0 console errors)')
} catch (error) {
  console.error('smoke:tauri failed:', error)
  console.error(firstApp?.getLogs().slice(-2000) ?? '')
  console.error(duplicateApp?.getLogs().slice(-2000) ?? '')
  console.error(forwardedApp?.getLogs().slice(-2000) ?? '')
  console.error(secondApp?.getLogs().slice(-2000) ?? '')
  process.exitCode = 1
} finally {
  if (firstBrowser) await firstBrowser.close().catch(() => {})
  if (secondBrowser) await secondBrowser.close().catch(() => {})
  for (const app of [firstApp, duplicateApp, forwardedApp, secondApp]) {
    if (app && app.child.exitCode === null) {
      if (process.platform === 'win32' && app.child.pid) {
        try {
          execFileSync('taskkill', ['/PID', String(app.child.pid), '/T', '/F'], { stdio: 'ignore' })
        } catch {
          app.child.kill()
        }
      } else {
        app.child.kill()
      }
    }
  }
  await new Promise((resolve) => setTimeout(resolve, 500))

  const tempRoot = path.resolve(os.tmpdir()) + path.sep
  const cleanupTargets = [userDataDir, firstDocument, secondDocument, assetTestDir].map((target) => path.resolve(target))
  if (cleanupTargets.some((target) => !target.startsWith(tempRoot))) {
    console.error('Refusing to remove smoke files outside the temp directory:', cleanupTargets)
    process.exitCode = 1
  } else {
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true })
      fs.rmSync(firstDocument, { force: true })
      fs.rmSync(secondDocument, { force: true })
      fs.rmSync(assetTestDir, { recursive: true, force: true })
    } catch {
      // WebView2 may briefly keep temporary profile handles open during shutdown.
    }
  }
}
