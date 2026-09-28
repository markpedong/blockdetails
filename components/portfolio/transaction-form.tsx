'use client'

import { useState, useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { TRANSACTION_TYPES, transactionTotal, formatUnits, MONEY_SCALE, type Portfolio, type PortfolioTransaction, type TransactionType } from '@/lib/portfolio'
import { SearchIcon } from 'lucide-react'
import Image from 'next/image'

const label = (type: string) => type.replaceAll('_', ' ')
const localDate = (date: Date) => new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 23)

type SearchResult = { id: string; name: string; symbol: string; image: string | null }

type TransactionFormProps = {
  open: boolean
  onClose: () => void
  onSave: (tx: PortfolioTransaction, portfolioId: string) => boolean
  portfolios: Portfolio[]
  defaultPortfolioId: string | null
  saveError: string
  initialTx?: PortfolioTransaction | null
  defaultAssetId?: string
}

export function TransactionForm({ open, onClose, onSave, initialTx, defaultAssetId, portfolios, defaultPortfolioId, saveError }: TransactionFormProps) {
  const [assetId, setAssetId] = useState(initialTx?.assetId ?? defaultAssetId ?? 'bitcoin')
  const [type, setType] = useState<TransactionType>(initialTx?.type ?? 'BUY')
  const [quantity, setQuantity] = useState(initialTx?.quantity ?? '')
  const [price, setPrice] = useState(initialTx?.price ?? '')
  const [fees, setFees] = useState(initialTx?.fees ?? '0')
  const [date, setDate] = useState(initialTx?.date ? localDate(new Date(initialTx.date)) : localDate(new Date()))
  const [notes, setNotes] = useState(initialTx?.notes ?? '')
  const [error, setError] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<SearchResult[]>([])
  const [searchLoading, setSearchLoading] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [portfolioId, setPortfolioId] = useState(defaultPortfolioId ?? '')
  const [quoteId, setQuoteId] = useState('')
  const [autofilled, setAutofilled] = useState(false)
  const [priceTouched, setPriceTouched] = useState(false)

  // Reset form when dialog opens with a different transaction
  useEffect(() => {
    if (open) {
      setAssetId(initialTx?.assetId ?? defaultAssetId ?? 'bitcoin')
      setType(initialTx?.type ?? 'BUY')
      setQuantity(initialTx?.quantity ?? '')
      setPrice(initialTx?.price ?? '')
      setFees(initialTx?.fees ?? '0')
      setDate(initialTx?.date ? localDate(new Date(initialTx.date)) : localDate(new Date()))
      setNotes(initialTx?.notes ?? '')
      setError('')
      setSearchQuery('')
      setSearchResults([])
      setPriceTouched(Boolean(initialTx))
      setPortfolioId(defaultPortfolioId ?? (portfolios.length === 1 ? portfolios[0].id : ''))
      setQuoteId(initialTx ? '' : defaultAssetId ?? 'bitcoin')
      setAutofilled(false)
    }
  }, [open, initialTx, defaultAssetId, defaultPortfolioId, portfolios])

  useEffect(() => {
    if (!open || searchQuery.trim().length < 2) { setSearchResults([]); return }
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setSearchLoading(true)
      setSearchError('')
      try {
        const res = await fetch(`/api/coins/search?q=${encodeURIComponent(searchQuery.trim())}`, { signal: controller.signal })
        if (!res.ok) throw new Error('Search unavailable. You can enter the canonical coin ID manually.')
        const json = await res.json()
        if (!controller.signal.aborted) setSearchResults(Array.isArray(json.data) ? json.data : [])
      } catch (e) {
        if (!controller.signal.aborted) { setSearchResults([]); setSearchError(e instanceof Error ? e.message : 'Search unavailable.') }
      } finally { if (!controller.signal.aborted) setSearchLoading(false) }
    }, 250)
    return () => { clearTimeout(timer); controller.abort(); setSearchLoading(false) }
  }, [searchQuery, open])

  useEffect(() => {
    if (!open || !quoteId || priceTouched) return
    const controller = new AbortController()
    fetch(`/api/coins/${encodeURIComponent(quoteId)}?vs_currency=usd`, { signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(json => {
        if (!controller.signal.aborted && typeof json?.data?.current_price === 'number') {
          // Avoid scientific notation, which the decimal ledger deliberately rejects.
          setPrice(json.data.current_price.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 18 }))
          setAutofilled(true)
        }
      }).catch(() => { /* Manual prices remain available when quotes are unavailable. */ })
    return () => controller.abort()
  }, [quoteId, open, priceTouched])

  const selectAsset = (id: string) => {
    setAssetId(id)
    setSearchQuery('')
    setSearchResults([])
    setQuoteId(id)
    if (!priceTouched) { setPrice(''); setAutofilled(false) }
  }

  const needsPrice = ['BUY', 'SELL', 'TRANSFER_IN'].includes(type)

  const totalPreview = (() => {
    try { return formatUnits(transactionTotal(type, quantity, needsPrice ? price : '0', fees), MONEY_SCALE, 2) }
    catch { return null }
  })()

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (!portfolios.some(p => p.id === portfolioId)) { setError('Choose a destination portfolio.'); return }
    try {
      if (!date || !Number.isFinite(new Date(date).getTime())) throw new Error('Enter a valid transaction date and time.')
      const tx: PortfolioTransaction = {
        id: initialTx?.id ?? crypto.randomUUID(), assetId: assetId.trim().toLowerCase(),
        type, quantity, price: needsPrice ? price : '0', fees,
        date: new Date(date).toISOString(), notes,
      }
      if (onSave(tx, portfolioId)) onClose()
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to save transaction.') }
  }

  return (
    <Dialog open={open} onOpenChange={open ? onClose : () => {}}>
      <DialogContent className="max-w-md max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{initialTx ? 'Edit Transaction' : 'Add Transaction'}</DialogTitle></DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs sm:col-span-2">
              Portfolio
              <select aria-label="Destination portfolio" value={portfolioId} disabled={Boolean(initialTx)} onChange={e => setPortfolioId(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2">
                <option value="">Choose portfolio</option>
                {portfolios.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs sm:col-span-2">
              Asset
              <div className="relative">
                <SearchIcon className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input
                  value={assetId}
                  maxLength={100}
                  placeholder="Search or enter asset ID (e.g. bitcoin)"
                  onChange={e => { setAssetId(e.target.value); setSearchQuery(e.target.value); setQuoteId(''); setAutofilled(false); if (!priceTouched) setPrice('') }}
                  className="pl-8"
                />
              </div>
              {searchLoading && <span role="status">Searching…</span>}
              {searchError && <span role="status">{searchError}</span>}
              {searchResults.length > 0 && (
                <div className="border border-border rounded-md max-h-32 overflow-y-auto">
                  {searchResults.slice(0, 5).map(coin => (
                    <button
                      key={coin.id}
                      type="button"
                      onClick={() => selectAsset(coin.id)}
                      className="flex items-center gap-2 w-full px-2 py-1.5 text-xs hover:bg-muted/50 text-left"
                    >
                      {coin.image && <Image src={coin.image} alt="" width={14} height={14} unoptimized className="w-3.5 h-3.5 rounded-full" />}
                      <span className="font-medium">{coin.name}</span>
                      <span className="text-muted-foreground">/{coin.symbol?.toUpperCase()}</span>
                      <span className="text-muted-foreground ml-auto">{coin.id}</span>
                    </button>
                  ))}
                </div>
              )}
              <span className="block text-muted-foreground">Use the ID from the coin URL (bitcoin, not BTC).</span>
            </label>
            <label className="space-y-1 text-xs">
              Type
              <select
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                aria-label="Transaction type"
                value={type}
                onChange={e => { setType(e.target.value as TransactionType) }}
              >
                {TRANSACTION_TYPES.map(t => <option key={t} value={t}>{label(t)}</option>)}
              </select>
            </label>
            <label className="space-y-1 text-xs">
              Quantity
              <Input value={quantity} placeholder="0.00" onChange={e => setQuantity(e.target.value)} />
            </label>
            <label className="space-y-1 text-xs">
              {needsPrice ? 'Price per unit (USD)' : 'Price per unit (USD, zero basis)'}
              <Input
                value={needsPrice ? price : '0'}
                placeholder="0.00"
                disabled={!needsPrice}
                onChange={e => { setPrice(e.target.value); setPriceTouched(true); setAutofilled(false) }}
              />
              {needsPrice && autofilled && price && (
                <span className="block text-muted-foreground">Current market price (not historical)</span>
              )}
            </label>
            <label className="space-y-1 text-xs">
              Total fee (USD)
              <Input value={fees} onChange={e => setFees(e.target.value)} />
            </label>
            <label className="space-y-1 text-xs">
              Date and time (local)
              <Input type="datetime-local" step="any" value={date} onChange={e => setDate(e.target.value)} />
            </label>
            <label className="space-y-1 text-xs sm:col-span-2">
              Notes (optional)
              <Input value={notes} maxLength={1000} onChange={e => setNotes(e.target.value)} />
            </label>
          </div>
          {totalPreview !== null && (
            <p className="text-xs text-muted-foreground">
              Transaction total: <span className="font-medium text-foreground">${totalPreview}</span>
              {type === 'SELL' ? ' net proceeds (quantity × price − fees)' : needsPrice ? ' (quantity × price + fees)' : ' (fees only)'}
            </p>
          )}
          {(error || saveError) && <p className="text-sm text-destructive" role="alert">{error || saveError}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit">{initialTx ? 'Save Changes' : 'Add Transaction'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
