'use client'

import { useRef, useState } from 'react'
import { usePortfolio } from '@/components/portfolio-provider'
import { MAX_BACKUP_BYTES, parsePortfolioData, serializePortfolioData } from '@/lib/portfolio'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'

export function PortfolioBackup() {
  const { data, raw, error, restore, setError } = usePortfolio()
  const input = useRef<HTMLInputElement>(null)
  const [backup, setBackup] = useState<string | null>(null)
  const [expectedRaw, setExpectedRaw] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [policy, setPolicy] = useState(false)
  const download = (text: string, name: string) => {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url; a.download = name; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  return <>
    <Button size="sm" variant="outline" onClick={() => {
      try { download(raw ?? serializePortfolioData(data), 'blockdetails-backup.json') }
      catch (e) { setError(e instanceof Error ? e.message : 'Export failed.') }
    }}>Backup</Button>
    <Button size="sm" variant="outline" onClick={() => input.current?.click()}>Restore</Button>
    <Button size="sm" variant="outline" onClick={() => setPolicy(true)}>Accounting policy</Button>
    <input ref={input} type="file" accept=".json,application/json" aria-label="Restore backup file" className="hidden" onChange={async e => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (!file) return
      setMessage('')
      try {
        if (file.size > MAX_BACKUP_BYTES) throw new Error('Backup is too large (8 MB maximum).')
        const text = await file.text()
        parsePortfolioData(text)
        setExpectedRaw(raw)
        setBackup(text)
      } catch (err) { setMessage(err instanceof Error ? err.message : 'Could not read backup.') }
    }} />
    {message && <p role="alert" className="w-full text-sm text-destructive">{message}</p>}
    <Dialog open={backup !== null} onOpenChange={open => !open && setBackup(null)}>
      <DialogContent>
        <DialogHeader><DialogTitle>Restore portfolio backup</DialogTitle></DialogHeader>
        <p className="text-sm">This replaces all portfolios and transactions in this browser. Download a backup first to keep the current records.</p>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button variant="outline" onClick={() => setBackup(null)}>Cancel</Button>
          <Button variant="destructive" onClick={() => {
            if (backup !== null && restore(backup, expectedRaw)) setBackup(null)
          }}>Replace All Data</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog open={policy} onOpenChange={setPolicy}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Accounting policy</DialogTitle></DialogHeader>
        <div className="space-y-2 text-sm text-muted-foreground">
          <p>Records live only in this browser. Export backups before clearing browser storage. There is no account or cloud sync.</p>
          <p>All accounting is USD, regardless of the global display currency. Each portfolio uses its own weighted-average cost basis; Overview sums the results.</p>
          <p>Buy fees increase basis; sell fees reduce proceeds. Incoming transfers use the acquisition price you supply. Outgoing transfers remove average basis and expense fees; they are not sales. Record transfers between portfolios on both sides using the same carried basis.</p>
          <p>Rewards use zero purchase basis plus fees. P&amp;L includes realized gains and remaining unrealized gains. Return percentage divides total P&amp;L by tracked acquisition cost; zero-cost returns are undefined.</p>
          <p>Best and worst performers rank lifetime dollar P&amp;L, including closed positions. History tracks asset balances, not cash or investment returns. Purchases, sales and transfers affect balance changes. 24h balance change includes these flows.</p>
          <p>Missing or stale history produces gaps, not zero prices. Chart rendering uses numeric values after exact quantity calculations. Provider prices are cached snapshots, not streaming quotes.</p>
          <p>This is a portfolio tracker, not a tax engine.</p>
        </div>
      </DialogContent>
    </Dialog>
  </>
}
