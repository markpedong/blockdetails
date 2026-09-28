import assert from 'node:assert/strict'
import { interactions } from './browser-interactions.mjs'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir, homedir } from 'node:os'
import { join } from 'node:path'
const base = process.env.BLOCKDETAILS_URL || 'http://localhost:3100'
const chrome = [process.env.CHROME_BIN, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell'), '/usr/bin/chromium', '/usr/bin/google-chrome'].find(p => p && existsSync(p))
assert.ok(chrome, 'Set CHROME_BIN to an installed Chrome/Chromium binary')
const profile = await mkdtemp(join(tmpdir(), 'blockdetails-browser-'))
const browser = spawn(chrome, ['--headless', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
let socket
let currentPath = ""
const errors = [], results = [], consoleErrors = []
let intercept = null
let handleDialog = null
try {
  const endpoint = await new Promise((resolve, reject) => {
    let log = ''
    const timer = setTimeout(() => reject(new Error('Chrome startup timed out')), 15000)
    browser.stderr.on('data', chunk => { log += chunk; const match = log.match(/DevTools listening on (ws:\/\/[^\s]+)/); if (match) { clearTimeout(timer); resolve(match[1]) } })
    browser.on('error', reject)
  })
  const origin = new URL(endpoint).origin.replace('ws:', 'http:')
  const target = await (await fetch(`${origin}/json/new?about:blank`, { method: 'PUT' })).json()
  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let sequence = 0
  const pending = new Map()
  socket.onmessage = event => {
    const message = JSON.parse(event.data)
    if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') consoleErrors.push({ path: currentPath, error: message.params.args.map(a => a.value ?? a.description).join(' ') })
    if (message.method === 'Fetch.requestPaused') intercept?.(message.params).catch(error => errors.push({ path: currentPath, error: String(error) }))
    if (message.method === 'Page.javascriptDialogOpening') handleDialog?.(message.params)
    if (message.method === 'Runtime.exceptionThrown') errors.push({ path: currentPath, error: message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text })
    if (message.id && pending.has(message.id)) { const { resolve, reject, timer } = pending.get(message.id); clearTimeout(timer); pending.delete(message.id); if (message.error) reject(new Error(message.error.message)); else resolve(message.result) }
  }
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++sequence
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)) }, 30000)
    pending.set(id, { resolve, reject, timer }); socket.send(JSON.stringify({ id, method, params }))
  })
  const evaluate = async expression => { const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value }
  const waitFor = async (expression, timeout = 25000) => { const end = Date.now() + timeout; while (Date.now() < end) { if (await evaluate(`Boolean(${expression})`)) return; await new Promise(resolve => setTimeout(resolve, 100)) } throw new Error(`Condition timed out: ${expression}`) }
  const navigate = async path => { currentPath = path; await send('Page.navigate', { url: base + path }); await waitFor(`location.pathname === ${JSON.stringify(path.split('?')[0])} && document.readyState === 'complete'`); }
  const click = async text => {
    const selector = `[...(document.querySelector('[role="dialog"]') ?? document).querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)} && !b.disabled)`
    await waitFor(selector)
    await evaluate(`(${selector}).click()`)
  }
  const fill = (label, value) => evaluate(`(() => { const l = [...document.querySelectorAll('form label')].find(l => l.textContent.startsWith(${JSON.stringify(label)})); const e = l?.querySelector('input'); if (!e) throw Error('Missing input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('input', {bubbles:true})); })()`)
  await send('Runtime.enable'); await send('Page.enable')
  await interactions({ send, evaluate, waitFor, navigate, click, fill, results, setIntercept: fn => { intercept = fn }, setDialog: fn => { handleDialog = fn } })
  assert.deepEqual(consoleErrors, [], 'Browser console errors including hydration')
  const realErrors = errors => errors.filter(e => !/Invalid InterceptionId/.test(e.error))
  assert.deepEqual(realErrors(errors), [], 'Uncaught browser exceptions (excluding benign CDP InterceptionId during navigation)')
  console.log(JSON.stringify({ passed: results, exceptions: errors, consoleErrors, screenshot: '/tmp/blockdetails-mobile.png' }, null, 2))
} finally { socket?.close(); browser.kill() }
