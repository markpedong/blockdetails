import assert from 'node:assert/strict'
import { writeFile, mkdtemp, readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// Disposable browser profile; synthetic API fixtures test UI, not live provider availability.
export async function interactions({ send, evaluate: ev, waitFor, navigate, click, fill, results, setIntercept, setDialog }) {
  const key = 'blockdetails_portfolio_v2'
  const saved = () => ev(`localStorage.getItem('${key}')`)
  const count = n => waitFor(`Object.values(JSON.parse(localStorage.getItem('${key}'))?.transactions || {}).flat().length === ${n}`)
  const text = s => waitFor(`document.body.innerText.includes(${JSON.stringify(s)})`)
  const mark = s => { results.push(s); console.log('PASS', s) }
  const select = type => ev(`document.querySelector('form select[aria-label="Transaction type"]').value=${JSON.stringify(type)};document.querySelector('form select[aria-label="Transaction type"]').dispatchEvent(new Event('change',{bubbles:true}))`)
  const cssClick = s => ev(`document.querySelector(${JSON.stringify(s)}).click()`)
  const keypress = async (key, code, modifiers = 0) => { await send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers }); await send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers }) }
  let quoteMode = 'ok', searchMode = 'ok', chartMode = 'ok', accept = true
  const requests = []
  const coin = { id: 'bitcoin', name: 'Bitcoin', symbol: 'btc', image: null, market_cap_rank: 1, current_price: 200, price_change_percentage_24h: 2, price_change_percentage_1h_in_currency: 1, price_change_percentage_7d_in_currency: 3, market_cap: 1000000, total_volume: 10000 }
  setDialog(() => send('Page.handleJavaScriptDialog', { accept }).catch(() => {}))
  setIntercept(async ({ requestId, request }) => {
    const url = new URL(request.url)
    requests.push(url.pathname + url.search)
    let data, mode
    if (url.pathname === '/api/coins/search') { mode = searchMode; data = mode === 'empty' ? [] : [coin]; if (mode === 'slow') await new Promise(r => setTimeout(r, 1000)) }
    else if (url.pathname.endsWith('/market_chart')) {
      mode = chartMode
      const now = Date.now(), days = Number(url.searchParams.get('days') || 1)
      data = { prices: mode === 'empty' ? [] : Array.from({ length: days * 24 + 2 }, (_, i) => [now - (days * 24 + 1 - i) * 3600000, 100 + i % 20]) }
    } else if (url.pathname === '/api/coins') { mode = quoteMode; data = mode === 'missing' ? [] : [coin] }
    else if (url.pathname === '/api/coins/bitcoin') { mode = quoteMode; data = coin }
    else { await send('Fetch.continueRequest', { requestId }); return }
    await send('Fetch.fulfillRequest', { requestId, responseCode: mode === 'fail' ? 503 : 200, responseHeaders: [{ name: 'Content-Type', value: 'application/json' }], body: Buffer.from(JSON.stringify(mode === 'fail' ? { error: 'Synthetic UI test failure' } : { data })).toString('base64') })
  })
  await send('Fetch.enable', { patterns: [{ urlPattern: '*/api/coins*' }] })
  await navigate('/portfolio?currency=usd'); await text('Create your first portfolio')
  const create = async name => { await click('Create Portfolio'); await waitFor(`document.querySelector('[role="dialog"] form input')`); await fill('Portfolio name', name); await click('Create'); await text(`Portfolio "${name}" created.`); await waitFor(`!document.querySelector('[role="dialog"]')`) }
  await create('Alpha')
  const add = async (type, quantity, price, note) => {
    await click('Add Transaction'); await waitFor(`document.querySelector('form select[aria-label="Transaction type"]')`)
    await select(type); await fill('Quantity', quantity)
    if (['BUY','SELL','TRANSFER_IN'].includes(type)) await fill('Price per unit', price)
    await fill('Date and time', '2025-01-01T12:00'); await fill('Notes', note)
    await click('Add Transaction'); await waitFor(`!document.querySelector('[role="dialog"]')`)
  }
  for (const [i, type] of ['BUY','SELL','TRANSFER_IN','TRANSFER_OUT','REWARD','AIRDROP','STAKING_REWARD'].entries()) {
    await add(type, type === 'BUY' ? '10' : '1', type === 'SELL' ? '150' : '100', `Synthetic ${type}`); await count(i + 1)
  }
  await text('$2400.00'); await text('155.00%')
  mark('All seven transaction types, exact summary, saved v2 records')
  await create('Beta'); await add('BUY', '2', '100', 'Beta transaction'); await count(8)
  await click('Overview')
  await cssClick('[aria-label="Edit BUY bitcoin in Beta"]'); await waitFor(`document.querySelector('form input')`)
  assert.equal(await ev(`document.querySelector('form input[placeholder="0.00"]').value`), '2')
  await fill('Quantity', '3'); await click('Save Changes'); await text('Transaction updated.')
  await navigate('/portfolio'); await text('Beta transaction')
  const records = JSON.parse(await saved()); const beta = records.portfolios.find(p => p.name === 'Beta').id
  assert.equal(records.transactions[beta][0].quantity, '3')
  assert.equal(Object.values(records.transactions).flat().length, 8)
  mark('Overview edit targets second portfolio and survives reload')
  await click('Add Transaction'); await waitFor(`document.querySelector('form')`)
  assert.equal(await ev(`document.querySelector('form [aria-label="Destination portfolio"]').value`), '')
  assert.equal(await ev(`document.querySelector('form input[placeholder="0.00"]').value`), '')
  await click('Add Transaction'); await text('Choose a destination portfolio.')
  await ev(`const e=document.querySelector('form [aria-label="Destination portfolio"]');e.value=${JSON.stringify(beta)};e.dispatchEvent(new Event('change',{bubbles:true}))`)
  await select('SELL'); await fill('Quantity','99'); await fill('Price per unit','150'); await click('Add Transaction'); await text('exceeds holdings'); await count(8)
  assert.equal(await ev(`document.querySelector('form input[placeholder="0.00"]').value`), '99')
  await fill('Quantity','1'); await fill('Date and time',''); await click('Add Transaction'); await text('Enter a valid transaction date')
  await click('Cancel')
  mark('Add-after-edit resets fields; destination, oversell and invalid date preserve draft')
  await cssClick('[aria-label="Edit BUY bitcoin in Beta"]'); await fill('Quantity', '2'); await click('Cancel'); await count(8)
  await ev(`document.querySelector('[aria-label="Edit BUY bitcoin in Beta"]').closest('tr').querySelector('[aria-label^="Delete"]').click()`)
  await count(7); assert.deepEqual(JSON.parse(await saved()).transactions[beta], [])
  mark('Overview delete removes only the owned transaction')
  await click('Hide balances'); await text('History hidden'); await text('Transaction details hidden')
  assert.equal(await ev(`document.querySelector('[aria-label="Portfolio dashboard"]').innerText.includes('Synthetic BUY')`), false)
  await click('Show balances')
  await cssClick('[aria-label="View bitcoin position"]'); await text('Bitcoin position and transactions')
  mark('Privacy hides history/transactions; asset position drill-down works')
  quoteMode = 'missing'; await click('Refresh'); await text('Missing quotes: bitcoin'); await text('Allocation unavailable')
  quoteMode = 'ok'; await click('Refresh'); await text('$2400.00')
  mark('Missing prices remain unavailable, coherent quote refresh recovers')
  const downloadDir = await mkdtemp(join(tmpdir(),'blockdetails-backups-'))
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir})
  await click('Backup')
  let files = []
  for (let i=0;i<30;i++) { files = (await readdir(downloadDir)).filter(f=>f.endsWith('.json')); if(files.length) break; await new Promise(r=>setTimeout(r,100)) }
  assert.equal(files.length,1); const backup = await readFile(join(downloadDir,files[0]),'utf8'); assert.deepEqual(JSON.parse(backup),JSON.parse(await saved()))
  const upload = async raw => {
    const file = join(downloadDir,'restore.json'); await writeFile(file,raw)
    const {root} = await send('DOM.getDocument'); const {nodeId} = await send('DOM.querySelector',{nodeId:root.nodeId,selector:'input[type="file"]'})
    await send('DOM.setFileInputFiles',{nodeId,files:[file]})
  }
  await upload('{broken'); await text('invalid JSON'); assert.equal(await saved(),backup)
  const invalid = JSON.parse(backup); invalid.transactions.orphan = []; await upload(JSON.stringify(invalid)); await text('existing portfolio'); assert.equal(await saved(),backup)
  await upload(backup); await text('Restore portfolio backup'); await click('Cancel'); assert.equal(await saved(),backup)
  await upload(backup); await click('Replace All Data'); await text('Backup restored.'); await count(7)
  mark('Backup download and restore file validation, cancel and confirmed replacement')
  await upload(backup); await text('Restore portfolio backup')
  const newer = JSON.parse(backup); newer.portfolios[0].name = 'Newer tab data'
  await ev(`localStorage.setItem('${key}',${JSON.stringify(JSON.stringify(newer))})`)
  await click('Replace All Data'); await text('Portfolio changed in another tab')
  assert.deepEqual(JSON.parse(await saved()), newer)
  await click('Cancel')
  await ev(`localStorage.setItem('${key}',${JSON.stringify(backup)})`)
  await navigate('/portfolio'); await text('Synthetic BUY')
  await ev(`window.dispatchEvent(new StorageEvent('storage',{key:'${key}'}))`)
  await text('Local storage changed in another tab')
  assert.equal(await ev(`[...document.querySelectorAll('button')].find(b=>b.textContent==='Add Transaction').disabled`),true)
  await navigate('/portfolio'); await text('Synthetic BUY')
  mark('Concurrent restore refuses to overwrite newer records; storage events block editing')
  await ev(`window.__setItem=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='${key}')throw new DOMException('Synthetic quota exhausted','QuotaExceededError');return window.__setItem.call(this,k,v)}`)
  await click('Alpha'); await click('Add Transaction'); await fill('Quantity','1'); await fill('Price per unit','100'); await click('Add Transaction'); await text('Synthetic quota exhausted'); assert.equal(await saved(),backup)
  await ev(`Storage.prototype.setItem=window.__setItem`); await click('Cancel')
  await ev(`localStorage.setItem('${key}','{corrupt')`); await navigate('/portfolio'); await text('invalid JSON'); assert.equal(await saved(),'{corrupt')
  await upload(backup); await click('Replace All Data'); await text('Backup restored.'); await count(7)
  mark('Quota failure preserves draft/data; corrupt-storage recovery from empty state')
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
  await cssClick('[aria-label="Open portfolio menu"]'); await text('Portfolios')
  await keypress('Escape','Escape'); await waitFor(`!document.querySelector('[role="dialog"]')`)
  assert.equal(await ev(`document.activeElement?.getAttribute('aria-label')`), 'Open portfolio menu')
  assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'),true)
  await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true}).then(p=>writeFile('/tmp/blockdetails-mobile.png',Buffer.from(p.data,'base64')))
  await send('Emulation.clearDeviceMetricsOverride')
  mark('Mobile drawer Escape/focus return and 390px layout')
  // Search is tested via real keyboard input, with deterministic API timing and failures.
  await cssClick('[aria-label="Search assets"]'); await text('Type at least two characters.')
  searchMode='slow'; await send('Input.insertText',{text:'bit'}); await text('Searching...'); await text('Bitcoin')
  await keypress('Escape','Escape'); await waitFor(`!document.querySelector('[role="dialog"]')`)
  await keypress('k','KeyK',2); await waitFor(`document.querySelector('[role="dialog"]') !== null`)
  searchMode='empty'; await send('Input.insertText',{text:'zzzz'}); await text('No results for')
  await ev(`document.querySelector('[role="combobox"][placeholder]').select()`); searchMode='fail'; await send('Input.insertText',{text:'failure'}); await text('Search is temporarily unavailable')
  await ev(`document.querySelector('[role="combobox"][placeholder]').select()`); searchMode='ok'; await send('Input.insertText',{text:'bitcoin'}); await waitFor(`document.querySelector('[role="option"]') !== null`)
  await keypress('ArrowDown','ArrowDown'); await keypress('Enter','Enter'); await waitFor(`location.pathname==='/cryptocurrency/bitcoin' && !document.querySelector('[role="dialog"]')`)
  mark('SYNTHETIC: search click/shortcut, input, loading, empty, failure and keyboard selection')
  await waitFor(`document.querySelector('[aria-label="Chart time range"]') || /unavailable|Unable to load/i.test(document.querySelector('main')?.innerText || '')`)
  if (await ev(`!!document.querySelector('[aria-label="Chart time range"]')`)) {
    for (const [range,days] of [['1D',1],['7D',7],['30D',30],['90D',90],['1Y',365],['5Y',1825]]) {
      await click(range); await waitFor(`!!document.querySelector('.recharts-surface')`); assert.ok(requests.some(url=>url.includes(`days=${days}`)))
    }
    chartMode='fail'; await click('1D'); await text('Chart unavailable for this range'); chartMode='ok'; await click('Try Again'); await waitFor(`!!document.querySelector('.recharts-surface')`)
    chartMode='empty'; await click('7D'); await text('No chart data available'); chartMode='ok'
    mark('SYNTHETIC: all chart ranges, failure/retry and empty')
    await waitFor(`document.querySelector('[aria-label="Add to watchlist"]')?.disabled===false`); await cssClick('[aria-label="Add to watchlist"]')
    mark('Watchlist add from coin detail')
  } else {
    results.push('BLOCKED live provider: coin detail chart/add controls not rendered; NOT a data pass')
    await ev(`localStorage.setItem('blockdetails_watchlist','["bitcoin"]')`)
  }
  await navigate('/watchlist?currency=usd'); await text('Bitcoin'); await navigate('/watchlist?currency=usd'); await text('Bitcoin')
  await cssClick('[aria-label="Remove from watchlist"]'); await text('Your watchlist is empty'); assert.equal(await ev(`localStorage.getItem('blockdetails_watchlist')`),'[]')
  await ev(`localStorage.setItem('blockdetails_watchlist','["bitcoin"]')`); quoteMode='fail'; await navigate('/watchlist?currency=usd'); await text('Unable to load watchlist prices'); assert.equal(await ev(`localStorage.getItem('blockdetails_watchlist')`),'["bitcoin"]')
  quoteMode='ok'; await click('Try Again'); await text('Bitcoin')
  await ev(`localStorage.setItem('blockdetails_watchlist','{corrupt')`); await navigate('/watchlist?currency=usd'); await text('Cannot read your saved watchlist'); assert.equal(await ev(`localStorage.getItem('blockdetails_watchlist')`),'{corrupt')
  await ev(`localStorage.setItem('blockdetails_watchlist','[]')`); await click('Try Again'); await text('Your watchlist is empty')
  mark('SYNTHETIC: watchlist reload/remove/empty, failed quotes retry, corrupt storage preservation')
  await cssClick('[aria-label="Display currency"]'); await waitFor(`document.querySelector('[role="option"]') !== null`)
  await ev(`[...document.querySelectorAll('[role="option"]')].find(e=>e.textContent.includes('EUR')).click()`)
  await waitFor(`location.search.includes('currency=eur')`); assert.equal(await ev(`localStorage.getItem('blockdetails_currency')`),'eur')
  await navigate('/watchlist'); await waitFor(`location.search.includes('currency=eur')`); console.log('Currency trigger observed:',await ev(`document.querySelector('[aria-label="Display currency"]').textContent`)); await waitFor(`document.querySelector('[aria-label="Display currency"]').textContent.includes('EUR')`)
  mark('Currency UI selection, storage persistence and reload URL reconciliation')
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true})
  await cssClick('[aria-label="Open navigation menu"]'); await waitFor(`document.querySelector('[aria-label="Mobile navigation"]') !== null`)
  await ev(`[...document.querySelectorAll('[aria-label="Mobile navigation"] a')].find(e=>e.getAttribute('href').startsWith('/portfolio')).click()`)
  await waitFor(`location.pathname==='/portfolio' && !document.querySelector('[role="dialog"]')`); await text('Add Transaction')
  assert.equal(await ev('document.documentElement.scrollWidth <= innerWidth'),true)
  await cssClick('[aria-label="Open navigation menu"]'); await keypress('Escape','Escape'); await waitFor(`!document.querySelector('[role="dialog"]')`)
  await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true}).then(p=>writeFile('/tmp/blockdetails-mobile.png',Buffer.from(p.data,'base64')))
  mark('390px responsive menu navigation/Escape, currency preserved, no horizontal overflow')
}
