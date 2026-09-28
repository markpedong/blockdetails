'use client'

import { formatUnits, MONEY_SCALE, type PortfolioSummary } from '@/lib/portfolio'
import { cn } from '@/lib/cn'
import { TrendingUp, TrendingDown } from 'lucide-react'

type PortfolioHeaderProps = {
  summary: PortfolioSummary
  portfolioName: string
  privacyMode?: boolean
}

export function PortfolioHeader({ summary, portfolioName, privacyMode = false }: PortfolioHeaderProps) {
  const marketValue = summary.marketValue
  const unrealized = summary.unrealized
  const realized = summary.realized
  const totalProfit = summary.totalProfit

  // 24h change is not reliably available; show total P&L instead
  const isPositive = totalProfit !== null && totalProfit >= BigInt(0)
  const mask = (v: bigint | null) => v === null ? '—' : privacyMode ? '••••' : `$${formatUnits(v, MONEY_SCALE, 2)}`
  const maskSigned = (v: bigint | null) => v === null ? '—' : privacyMode ? '••••' : `${v >= BigInt(0) ? '+' : ''}${formatUnits(v, MONEY_SCALE, 2)}`

  const ranked = summary.holdings.filter(h => h.unrealized !== null).map(h => ({ id: h.assetId, profit: h.realized + h.unrealized! })).sort((a, b) => a.profit === b.profit ? 0 : a.profit > b.profit ? -1 : 1)
  return (
    <div className="space-y-1">
      <p className="text-sm text-muted-foreground">{portfolioName} (USD)</p>
      <div className="flex items-baseline gap-3">
        <span className="text-2xl font-bold tabular-nums">
          {marketValue !== null ? mask(marketValue) : '—'}
        </span>
      </div>
      {totalProfit !== null && (
        <div className={cn('flex items-center gap-1.5 text-sm', isPositive ? 'text-green-600 dark:text-green-500' : 'text-red-600 dark:text-red-500')}>
          {isPositive ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
          <span className="tabular-nums">
            {privacyMode ? '••••' : `${isPositive ? '+' : ''}${formatUnits(totalProfit, MONEY_SCALE, 2)}`}
          </span>
          <span className="text-muted-foreground ml-1">total P&amp;L</span>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>Realized: <span className={cn('tabular-nums', realized >= BigInt(0) ? 'text-green-600' : 'text-red-600')}>
          {privacyMode ? '••••' : `${realized >= BigInt(0) ? '+' : ''}${formatUnits(realized, MONEY_SCALE, 2)}`}
        </span></span>
        <span>Unrealized: <span className={cn('tabular-nums', (unrealized ?? BigInt(0)) >= BigInt(0) ? 'text-green-600' : 'text-red-600')}>
          {unrealized !== null ? maskSigned(unrealized) : '—'}
        </span></span>
      </div>
      <p className="text-xs text-muted-foreground">Total return: {privacyMode ? '••••' : summary.profitPercent === null ? 'Unavailable' : `${summary.profitPercent}%`} of tracked acquisition cost</p>
      {!privacyMode && ranked.length > 0 && summary.missingPrices.length === 0 && <p className="text-xs text-muted-foreground">Lifetime dollar P&amp;L — Best: {ranked[0].id} {maskSigned(ranked[0].profit)} · Worst: {ranked[ranked.length - 1].id} {maskSigned(ranked[ranked.length - 1].profit)}</p>}
    </div>
  )
}
