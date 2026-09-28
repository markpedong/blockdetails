'use client'

import { useState, useEffect } from 'react'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { formatPrice } from '@/lib/utils'
import { ErrorState } from '@/components/error-state'
import { portfolioHistory, type PortfolioTransaction } from '@/lib/portfolio'

type RangeKey = '24h' | '7d' | '30d' | '90d' | '1y'
const RANGES: { label: string; key: RangeKey; days: number }[] = [
  { label: '24H', key: '24h', days: 1 },
  { label: '7D', key: '7d', days: 7 },
  { label: '30D', key: '30d', days: 30 },
  { label: '90D', key: '90d', days: 90 },
  { label: '1Y', key: '1y', days: 365 },
]

type ChartPoint = { date: string; value: number | null; timestamp: number }

type HistoryChartProps = {
  transactions: PortfolioTransaction[]
  assetIds: string[]
  privacyMode?: boolean
  refreshKey?: number
}

export function PortfolioHistoryChart({ transactions, assetIds, privacyMode = false, refreshKey = 0 }: HistoryChartProps) {
  const [range, setRange] = useState<RangeKey>('7d')
  const [data, setData] = useState<ChartPoint[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [retryKey, setRetryKey] = useState(0)

  const days = RANGES.find(r => r.key === range)?.days ?? 7

  useEffect(() => {
    if (assetIds.length === 0) { setData([]); setLoading(false); setError(''); return }
    const controller = new AbortController()
    setLoading(true)
    setError('')

    // Fetch historical prices for each asset
    const fetchHistory = async () => {
      try {
        const results = await Promise.allSettled(
          assetIds.map(async id => {
            const params = new URLSearchParams({ vs_currency: 'usd', days: String(days) })
            const res = await fetch(`/api/coins/${encodeURIComponent(id)}/market_chart?${params}`, { signal: controller.signal })
            if (!res.ok) throw new Error(`Failed chart for ${id}`)
            const json = await res.json()
            if (!Array.isArray(json.data?.prices)) throw new Error('Invalid chart')
            return { id, prices: json.data.prices as [number, number][] }
          })
        )

        const end = Date.now()
        const histories = Object.fromEntries(results.flatMap(r => r.status === 'fulfilled' ? [[r.value.id, r.value.prices]] : []))
        const points = portfolioHistory(transactions, histories, end - days * 86400_000, end, (days > 90 ? 48 : 2) * 3600_000).map(p => ({
          ...p, date: new Date(p.timestamp).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
        }))
        if (!controller.signal.aborted) setData(points)
      } catch (e) {
        if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Chart unavailable')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }

    fetchHistory()
    return () => controller.abort()
  }, [assetIds, transactions, days, retryKey, refreshKey])

  const first = data[0]?.value
  const last = data[data.length - 1]?.value
  const change = days === 1 && first != null && last != null ? last - first : null
  const missing = data.some(p => p.value === null)

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center justify-between">
        <h2 className="text-sm font-semibold">History</h2>
        <ToggleGroup
          value={[range]}
          onValueChange={v => v?.[0] && setRange(v[0] as RangeKey)}
          className="justify-start"
          aria-label="Chart time range"
        >
          {RANGES.map(r => (
            <ToggleGroupItem key={r.key} value={r.key} className="text-xs px-2.5 py-1 h-7">
              {r.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>

      <p className="text-xs text-muted-foreground">Asset balance history (USD), including purchases, sales and transfers; not investment return.</p>
      {days === 1 && !privacyMode && !loading && <p className="text-xs">24h balance change: {change === null ? 'Unavailable' : `${formatPrice(change, 'usd')}${first ? ` (${(change / first * 100).toFixed(2)}%)` : ''}`} (includes transactions)</p>}
      {privacyMode ? <p className="h-[250px] flex items-center justify-center text-sm text-muted-foreground">History hidden</p> : loading ? (
        <div className="h-[250px] flex items-center justify-center text-sm text-muted-foreground">
          Loading chart...
        </div>
      ) : error ? (
        <div className="h-[250px] flex items-center justify-center">
          <ErrorState message="History unavailable. Provider may restrict historical data." onRetry={() => setRetryKey(k => k + 1)} compact />
        </div>
      ) : data.length === 0 || data.every(p => p.value === null) ? (
        <div className="h-[250px] flex items-center justify-center text-sm text-muted-foreground">
          History unavailable for this range. Try a shorter range or refresh.
        </div>
      ) : (
        <ResponsiveContainer width="100%" height={250}>
          <AreaChart data={data} margin={{ top: 5, right: 5, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="portfolioChartGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={'var(--primary)'} stopOpacity={0.2} />
                <stop offset="95%" stopColor={'var(--primary)'} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
            <XAxis dataKey="date" stroke="var(--muted-foreground)" fontSize={10} tickLine={false} axisLine={false} />
            <YAxis stroke="var(--muted-foreground)" fontSize={10} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatPrice(v, 'usd')} width={70} />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload?.[0]) return null
                const p = payload[0].payload as ChartPoint
                return (
                  <div className="bg-card border border-border rounded-md px-3 py-2 text-xs shadow-sm">
                    <div className="text-muted-foreground">{p.date}</div>
                    <div className="font-semibold tabular-nums">{p.value === null ? 'Unavailable' : formatPrice(p.value, 'usd')}</div>
                  </div>
                )
              }}
            />
            <Area isAnimationActive={false} type="linear" connectNulls={false} dataKey="value" stroke={'var(--primary)'} strokeWidth={1.5} fill="url(#portfolioChartGrad)" />
          </AreaChart>
        </ResponsiveContainer>
      )}
      {!privacyMode && missing && !loading && <p role="status" className="text-xs text-muted-foreground">Gaps indicate missing or stale historical prices. No values are estimated across gaps.</p>}
    </div>
  )
}
