/** Pure alert decisions. The caller must persist rules, samples, state and events atomically. */
export type AlertKind = 'price' | 'percent_movement' | 'watchlist_movement' | 'portfolio_value'
export type AlertDirection = 'above' | 'below'

export type AlertRule = {
  id: string
  ownerId: string
  kind: AlertKind
  direction: AlertDirection
  threshold: number
  assetId?: string
  portfolioId?: string
  cooldownMs: number
}

export type AlertSample = {
  kind: AlertKind
  targetId: string
  value: number
  observedAt: number
}

export type AlertState = {
  ruleId: string
  targetId: string
  lastValue: number
  lastObservedAt: number
  lastTriggeredAt: number | null
}

export type AlertEvent = {
  id: string
  ownerId: string
  ruleId: string
  targetId: string
  value: number
  observedAt: number
}

const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,199}$/
const kinds: AlertKind[] = ['price', 'percent_movement', 'watchlist_movement', 'portfolio_value']
const directions: AlertDirection[] = ['above', 'below']

export function parseAlertRule(input: unknown): AlertRule {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Invalid alert rule')
  const rule = input as Record<string, unknown>
  if (typeof rule.id !== 'string' || !idPattern.test(rule.id) || typeof rule.ownerId !== 'string' || !idPattern.test(rule.ownerId) ||
    !kinds.includes(rule.kind as AlertKind) || !directions.includes(rule.direction as AlertDirection) ||
    typeof rule.threshold !== 'number' || !Number.isFinite(rule.threshold) ||
    typeof rule.cooldownMs !== 'number' || !Number.isSafeInteger(rule.cooldownMs) || rule.cooldownMs < 0) {
    throw new Error('Invalid alert rule')
  }
  if (['price', 'portfolio_value'].includes(rule.kind as string) && rule.threshold <= 0) throw new Error('Threshold must be positive')
  if (rule.kind === 'watchlist_movement') {
    if (rule.assetId !== undefined || rule.portfolioId !== undefined) throw new Error('Invalid watchlist rule target')
  } else if (rule.kind === 'portfolio_value') {
    if (typeof rule.portfolioId !== 'string' || !idPattern.test(rule.portfolioId) || rule.assetId !== undefined) throw new Error('Invalid portfolio rule target')
  } else if (typeof rule.assetId !== 'string' || !idPattern.test(rule.assetId) || rule.portfolioId !== undefined) {
    throw new Error('Invalid asset rule target')
  }
  return rule as AlertRule
}

export function evaluateAlerts(input: {
  ownerId: string
  rules: AlertRule[]
  samples: AlertSample[]
  states: AlertState[]
  watchlistAssetIds: string[]
  portfolioIds: string[]
  now: number
  maxAgeMs: number
}): { states: AlertState[]; events: AlertEvent[] } {
  const { ownerId, rules, samples, states, watchlistAssetIds, portfolioIds, now, maxAgeMs } = input
  if (!idPattern.test(ownerId) || !Number.isSafeInteger(now) || !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0) throw new Error('Invalid evaluation context')
  const keyOf = (ruleId: string, targetId: string) => JSON.stringify([ruleId, targetId])
  const next = new Map(states.map(state => [keyOf(state.ruleId, state.targetId), state]))
  const events: AlertEvent[] = []
  for (const rawRule of rules) {
    const rule = parseAlertRule(rawRule)
    if (rule.ownerId !== ownerId) throw new Error('Alert owner mismatch')
    if (rule.kind === 'portfolio_value' && !portfolioIds.includes(rule.portfolioId!)) throw new Error('Portfolio owner mismatch')
    const targets = rule.kind === 'watchlist_movement' ? watchlistAssetIds : [rule.kind === 'portfolio_value' ? rule.portfolioId! : rule.assetId!]
    for (const targetId of new Set(targets)) {
      if (!idPattern.test(targetId)) throw new Error('Invalid target ID')
      const sample = samples.find(item => item.kind === rule.kind && item.targetId === targetId)
      if (!sample || !Number.isFinite(sample.value) || (['price', 'portfolio_value'].includes(rule.kind) && sample.value < 0) ||
        !Number.isSafeInteger(sample.observedAt) || sample.observedAt > now || now - sample.observedAt > maxAgeMs) continue
      const key = keyOf(rule.id, targetId)
      const previous = next.get(key)
      if (previous && sample.observedAt <= previous.lastObservedAt) continue
      const crossed = previous && sample.observedAt - previous.lastObservedAt <= maxAgeMs && (rule.direction === 'above'
        ? previous.lastValue < rule.threshold && sample.value >= rule.threshold
        : previous.lastValue > rule.threshold && sample.value <= rule.threshold)
      const fire = crossed && (previous.lastTriggeredAt === null || now - previous.lastTriggeredAt >= rule.cooldownMs)
      next.set(key, { ruleId: rule.id, targetId, lastValue: sample.value, lastObservedAt: sample.observedAt,
        lastTriggeredAt: fire ? now : previous?.lastTriggeredAt ?? null })
      if (fire) events.push({ id: JSON.stringify([rule.id, targetId, sample.observedAt]), ownerId, ruleId: rule.id,
        targetId, value: sample.value, observedAt: sample.observedAt })
    }
  }
  return { states: [...next.values()], events }
}

/** Retry only transient delivery failures; the event ID remains the delivery idempotency key. */
export function nextDeliveryAttempt(now: number, attempts: number, retryable: boolean): number | null {
  if (!retryable || !Number.isSafeInteger(now) || !Number.isSafeInteger(attempts) || attempts < 1 || attempts >= 6) return null
  return now + Math.min(60_000 * 2 ** (attempts - 1), 3_600_000)
}
