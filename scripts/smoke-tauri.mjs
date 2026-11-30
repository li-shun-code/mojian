/* global fetch, setTimeout, window */
import { spawn } from 'node:child_process'
import console from 'node:console'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { chromium } from 'playwright'

const CDP_PORT = 9223
const userDataDir = path.join(os.tmpdir(), `mojian-smoke-wv2-${Date.now()}`)

async function waitForCdp(timeoutMs = 90_000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`)
      if (res.ok) return
    } catch {
      // Wait for WebView2 CDP to bind
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Timed out waiting for WebView2 CDP on port ${CDP_PORT}`)
}

const isWin = process.platform === 'win32'
const child = spawn(isWin ? 'npm.cmd' : 'npm', ['run', 'tauri:dev'], {
  env: {
    ...process.env,
    WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${CDP_PORT}`,
    WEBVIEW2_USER_DATA_FOLDER: userDataDir,
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  shell: isWin,
})

let logs = ''
child.stdout?.on('data', (d) => { logs += d.toString() })
child.stderr?.on('data', (d) => { logs += d.toString() })

const exitPromise = new Promise((resolve) => {
  child.on('exit', (code) => resolve(code))
})

let browser
try {
  await waitForCdp()
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${CDP_PORT}`)
  const ctx = browser.contexts()[0]
  const page = ctx.pages().find((p) => p.url().includes('localhost:5173')) || ctx.pages()[0]
  if (!page) throw new Error('Could not find Mojian page')

  const errors = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const loc = msg.location()?.url || ''
      if (loc.endsWith('/favicon.ico')) return
      errors.push(`console.error: ${msg.text()}${loc ? ` (${loc})` : ''}`)
    }
  })
  page.on('pageerror', (err) => {
    errors.push(`pageerror: ${err.message}`)
  })

  await page.locator('.tiptap-editor').waitFor({ state: 'visible', timeout: 15_000 })

  // 1. Toggle to Source mode and verify there is no internal scrollbar
  await page.locator('.tiptap-editor').click()
  await page.keyboard.press('Control+/')
  const sourceEditor = page.locator('.source-editor')
  await sourceEditor.waitFor({ state: 'visible', timeout: 5_000 })
  await page.waitForTimeout(200)

  const sourceMetrics = await sourceEditor.evaluate((el) => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    overflowY: window.getComputedStyle(el).overflowY,
  }))
  if (sourceMetrics.overflowY !== 'hidden' || sourceMetrics.scrollHeight > sourceMetrics.clientHeight + 2) {
    throw new Error(`Source mode has internal scrollbar: ${JSON.stringify(sourceMetrics)}`)
  }

  // 2. Toggle back to WYSIWYG
  await page.keyboard.press('Control+/')
  await page.locator('.tiptap-editor').waitFor({ state: 'visible', timeout: 5_000 })

  // 3. Trigger real Tauri window close and assert permission + clean exit
  let closeResult = 'OK'
  try {
    closeResult = await page.evaluate(async () => {
      try {
        await window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: 'main' })
        return 'OK'
      } catch (e) {
        return `ERR: ${String(e)}`
      }
    })
  } catch (e) {
    if (!String(e).includes('has been closed')) {
      throw e
    }
  }
  if (closeResult !== 'OK') {
    throw new Error(`Window close failed: ${closeResult}`)
  }

  if (errors.length > 0) {
    throw new Error(`Runtime console/page errors:\n${errors.join('\n')}`)
  }

  await browser.close().catch(() => {})
  browser = null

  const exitCode = await Promise.race([
    exitPromise,
    new Promise((resolve) => setTimeout(() => resolve('TIMEOUT'), 8_000)),
  ])
  if (exitCode === 'TIMEOUT') {
    throw new Error('App process did not exit within 8s after window close')
  }
  console.log('smoke:tauri ok (source-mode scrollless, window close OK, 0 console errors)')
} catch (err) {
  console.error('smoke:tauri failed:', err)
  console.error(logs.slice(-2000))
  process.exitCode = 1
} finally {
  if (browser) await browser.close().catch(() => {})
  if (!child.killed) child.kill()
  await new Promise((r) => setTimeout(r, 500))
  try {
    fs.rmSync(userDataDir, { recursive: true, force: true })
  } catch {
    // WebView2 helper processes on Windows may release cache handles slightly later
  }
}
