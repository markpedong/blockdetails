'use client'

import { useState, useMemo, useRef } from 'react'
import Link from 'next/link'
import { usePortfolio } from '@/components/portfolio-provider'
import { PortfolioSidebar } from './portfolio-sidebar'
import { PortfolioHeader } from './portfolio-header'
import { PortfolioHistoryChart } from './portfolio-history-chart'
import { PortfolioAllocation } from './portfolio-allocation'
import { HoldingsTable } from './portfolio-holdings-table'
import { TransactionForm } from './transaction-form'
import { PortfolioBackup } from './portfolio-backup'
import { useQuotes } from '@/components/portfolio-quotes'
import { calculatePortfolio, aggregateHoldings, formatUnits, MONEY_SCALE, type PortfolioTransaction } from '@/lib/portfolio'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/components/ui/sheet'

type OwnedTransaction = PortfolioTransaction & { portfolioId: string }

export function PortfolioDashboard() {
  const { data, ready, blocked, error, notice, setError, addTransaction, updateTransaction, removeTransaction, addPortfolio } = usePortfolio()
  const [selection, setSelection] = useState<string | null>(null)
  const selectedId = data.portfolios.some(p => p.id === selection) ? selection : null
  const [editingTx, setEditingTx] = useState<OwnedTransaction | null>(null)
  const [showTxForm, setShowTxForm] = useState(false)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [newName, setNewName] = useState('')
  const [privacyMode, setPrivacyMode] = useState(false)
  const [assetFilter, setAssetFilter] = useState('')
  const [typeFilter, setTypeFilter] = useState('')
  const [page, setPage] = useState(0)
  const [historyRefresh, setHistoryRefresh] = useState(0)
  const transactions = useMemo(() => Object.entries(data.transactions)
    .filter(([pid]) => selectedId === null || pid === selectedId)
    .flatMap(([portfolioId, txs]) => txs.map(tx => ({ ...tx, portfolioId }))), [data, selectedId])
  // Fetch all portfolios together so allocation, prices and values share a snapshot.
  const allIds = useMemo(() => [...new Set(Object.values(data.transactions).flatMap(txs => calculatePortfolio(txs).holdings.filter(h => h.quantity > BigInt(0)).map(h => h.assetId)))].sort(), [data.transactions])
  const assetIds = useMemo(() => [...new Set(transactions.map(t => t.assetId))].sort(), [transactions])
  const { coins, quotes, loading, error: quotesError, lastUpdated, refresh } = useQuotes(allIds)
  const summary = useMemo(() => selectedId === null ? aggregateHoldings(data, quotes) : calculatePortfolio(data.transactions[selectedId] ?? [], quotes), [data, selectedId, quotes])
  const portfolioValues = useMemo(() => data.portfolios.map(p => ({ ...p, value: calculatePortfolio(data.transactions[p.id], quotes).marketValue })), [data, quotes])
  const portfolioBreakdown = useMemo(() => {
    const result: Record<string, { name: string; color: string }[]> = {}
    for (const p of data.portfolios) for (const h of calculatePortfolio(data.transactions[p.id]).holdings) {
      if (h.quantity > BigInt(0)) (result[h.assetId] ??= []).push({ name: p.name, color: p.color })
    }
    return result
  }, [data])
  const filtered = transactions.filter(t => (!assetFilter || t.assetId === assetFilter) && (!typeFilter || t.type === typeFilter)).sort((a, b) => b.date.localeCompare(a.date))
  const currentPage = Math.min(page, Math.max(0, Math.ceil(filtered.length / 25) - 1))
  const assetHolding = summary.holdings.find(h => h.assetId === assetFilter)
  const name = data.portfolios.find(p => p.id === selectedId)?.name ?? 'All Portfolios'
  const selectPortfolio = (id: string | null) => { setSelection(id); setAssetFilter(''); setPage(0) }
  const openAdd = () => { setError(''); setEditingTx(null); setShowTxForm(true) }
  const create = () => {
    const p = addPortfolio(newName.trim())
    if (p) { setSelection(p.id); setNewName(''); setShowCreate(false) }
  }
  const money = (value: bigint | null) => privacyMode ? '••••' : value === null ? 'Unavailable' : `$${formatUnits(value, MONEY_SCALE, 2)}`

  if (!ready) return <p role="status">Loading portfolio…</p>
  return <div className="flex gap-6 min-h-0">
    <aside className="hidden lg:block w-56 shrink-0">
      <div className="sticky top-20 border rounded-lg bg-card max-h-[calc(100vh-6rem)] overflow-y-auto">
        <PortfolioSidebar selectedId={selectedId} onSelect={selectPortfolio} />
      </div>
    </aside>
    <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
      <SheetContent side="left" finalFocus={menuButton} className="max-w-80 overflow-y-auto">
        <SheetHeader><SheetTitle>Portfolios</SheetTitle></SheetHeader>
        <PortfolioSidebar selectedId={selectedId} onSelect={id => { selectPortfolio(id); setMobileMenuOpen(false) }} />
      </SheetContent>
    </Sheet>
    <section aria-label="Portfolio dashboard" className="flex-1 min-w-0 space-y-5">
      <Button ref={menuButton} className="lg:hidden" variant="outline" onClick={() => setMobileMenuOpen(true)} aria-label="Open portfolio menu">Portfolios</Button>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="text-sm text-muted-foreground">{notice}</p>}
      {blocked && <Button variant="outline" onClick={() => window.location.reload()}>Reload saved data</Button>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={blocked} onClick={() => { setError(''); setShowCreate(true) }}>Create Portfolio</Button>
        <PortfolioBackup />
      </div>
      {data.portfolios.length === 0 ? <p className="py-10 text-center text-muted-foreground">Create your first portfolio or restore a backup to start tracking assets.</p> : <>
        <PortfolioHeader summary={summary} portfolioName={name} privacyMode={privacyMode} />
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={blocked || privacyMode} onClick={openAdd}>Add Transaction</Button>
          <Button variant="outline" disabled={loading} onClick={() => { refresh(); setHistoryRefresh(n => n + 1) }}>Refresh</Button>
          <Button variant="outline" aria-label={privacyMode ? 'Show balances' : 'Hide balances'} onClick={() => setPrivacyMode(v => !v)}>{privacyMode ? 'Show balances' : 'Hide balances'}</Button>
          <span className="text-xs text-muted-foreground">{loading ? 'Updating…' : lastUpdated ? `Last fetched ${lastUpdated} · cached USD quotes` : 'Quotes unavailable'} · refreshes every 2 minutes while visible</span>
        </div>
        {quotesError && <p role="status" className="text-sm text-destructive">{quotesError}. Displayed quotes may be stale. Use Refresh to retry.</p>}
        {summary.missingPrices.length > 0 && <p role="status" className="text-sm text-muted-foreground">Missing quotes: {summary.missingPrices.join(', ')}. Totals are unavailable.</p>}
        <div className="grid gap-5 lg:grid-cols-5">
          <div className="lg:col-span-3 rounded-lg border bg-card p-4 min-w-0"><PortfolioHistoryChart transactions={transactions} assetIds={assetIds} privacyMode={privacyMode} refreshKey={historyRefresh} /></div>
          <div className="lg:col-span-2 rounded-lg border bg-card p-4"><PortfolioAllocation summary={summary} portfolioMode={selectedId === null} portfolioValues={portfolioValues} /></div>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <h2 className="text-sm font-semibold mb-3">Holdings</h2>
          <HoldingsTable summary={summary} coins={coins} showPortfolioColumn={selectedId === null} portfolioBreakdown={portfolioBreakdown} privacyMode={privacyMode} onSelectAsset={id => { setAssetFilter(id); setPage(0) }} />
        </div>
        <div className="rounded-lg border bg-card p-4 space-y-3" id="portfolio-transactions">
          <h2 className="text-sm font-semibold">{assetFilter ? `${coins[assetFilter]?.name ?? assetFilter} position and transactions` : 'Transactions'} ({filtered.length})</h2>
          <div className="flex flex-wrap gap-3">
            <label className="text-xs">Asset
              <select aria-label="Filter transactions by asset" className="block h-9 border rounded bg-background px-2" value={assetFilter} onChange={e => { setAssetFilter(e.target.value); setPage(0) }}>
                <option value="">All assets</option>{assetIds.map(id => <option key={id} value={id}>{coins[id]?.name ?? id}</option>)}
              </select>
            </label>
            <label className="text-xs">Transaction type
              <select aria-label="Filter transactions by type" className="block h-9 border rounded bg-background px-2" value={typeFilter} onChange={e => { setTypeFilter(e.target.value); setPage(0) }}>
                <option value="">All types</option>{[...new Set(transactions.map(t => t.type))].map(type => <option key={type} value={type}>{type.replaceAll('_', ' ')}</option>)}
              </select>
            </label>
          </div>
          {assetHolding && <div className="flex flex-wrap gap-3 text-sm">
            <span>Value: {money(assetHolding.marketValue)}</span><span>Average acquisition: {money(assetHolding.averageCost)}</span>
            <span>Total P&amp;L: {money(assetHolding.unrealized === null ? null : assetHolding.realized + assetHolding.unrealized)}</span>
            <Link className="underline" href={`/cryptocurrency/${encodeURIComponent(assetHolding.assetId)}`}>Public coin details</Link>
            <Button size="sm" variant="outline" disabled={blocked || privacyMode} onClick={openAdd}>Add {assetHolding.assetId} transaction</Button>
          </div>}
          {privacyMode ? <p className="text-sm text-muted-foreground">Transaction details hidden</p> : <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Portfolio transactions</caption>
              <thead><tr className="border-b text-left">{['Date', 'Portfolio', 'Asset', 'Type', 'Quantity', 'Price (USD)', 'Fee (USD)', 'Notes', 'Actions'].map(h => <th scope="col" key={h} className="px-2 py-2 whitespace-nowrap font-medium">{h}</th>)}</tr></thead>
              <tbody>{filtered.slice(currentPage * 25, (currentPage + 1) * 25).map(tx => <tr key={`${tx.portfolioId}:${tx.id}`} className="border-b">
                <td className="px-2 py-2 whitespace-nowrap">{new Date(tx.date).toLocaleString()}</td>
                <td className="px-2">{data.portfolios.find(p => p.id === tx.portfolioId)?.name}</td><td className="px-2">{tx.assetId}</td><td className="px-2 whitespace-nowrap">{tx.type.replaceAll('_', ' ')}</td>
                <td className="px-2 tabular-nums">{tx.quantity}</td><td className="px-2 tabular-nums">{tx.price}</td><td className="px-2 tabular-nums">{tx.fees}</td><td className="px-2 max-w-48 truncate" title={tx.notes}>{tx.notes || '—'}</td>
                <td className="px-2"><div className="flex gap-1">
                  <Button size="sm" variant="outline" disabled={blocked} aria-label={`Edit ${tx.type} ${tx.assetId} in ${data.portfolios.find(p => p.id === tx.portfolioId)?.name}`} onClick={() => { setError(''); setEditingTx(tx); setShowTxForm(true) }}>Edit</Button>
                  <Button size="sm" variant="outline" disabled={blocked} aria-label={`Delete ${tx.type} ${tx.assetId}`} onClick={() => { if (window.confirm(`Delete this ${tx.type} transaction?`)) removeTransaction(tx.portfolioId, tx.id) }}>Delete</Button>
                </div></td>
              </tr>)}</tbody>
            </table>
            {filtered.length === 0 && <p className="py-4 text-sm text-muted-foreground">No transactions match these filters.</p>}
          </div>}
          {filtered.length > 25 && <div className="flex gap-2 items-center text-sm"><Button variant="outline" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</Button><span>Page {currentPage + 1} of {Math.ceil(filtered.length / 25)}</span><Button variant="outline" disabled={(currentPage + 1) * 25 >= filtered.length} onClick={() => setPage(currentPage + 1)}>Next</Button></div>}
        </div>
      </>}
      <TransactionForm open={showTxForm} onClose={() => { setShowTxForm(false); setEditingTx(null) }} initialTx={editingTx} portfolios={data.portfolios} defaultPortfolioId={editingTx?.portfolioId ?? selectedId} defaultAssetId={assetFilter || undefined} saveError={error} onSave={(tx, pid) => editingTx ? updateTransaction(editingTx.portfolioId, tx) : addTransaction(pid, tx)} />
      <Dialog open={showCreate} onOpenChange={setShowCreate}>
        <DialogContent><DialogHeader><DialogTitle>Create Portfolio</DialogTitle></DialogHeader>
          <form onSubmit={e => { e.preventDefault(); create() }} className="space-y-3">
            <label className="text-sm">Portfolio name<Input value={newName} maxLength={100} onChange={e => setNewName(e.target.value)} autoFocus /></label>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <DialogFooter><Button type="button" variant="outline" onClick={() => setShowCreate(false)}>Cancel</Button><Button type="submit" disabled={blocked || !newName.trim()}>Create</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  </div>
}
