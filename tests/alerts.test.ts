import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluateAlerts, nextDeliveryAttempt, parseAlertRule, type AlertRule, type AlertSample, type AlertState } from '../lib/alerts.ts'

const price: AlertRule = { id: 'r1', ownerId: 'u1', kind: 'price', assetId: 'bitcoin', direction: 'above', threshold: 100,
  cooldownMs: 60_000 }
const sample = (kind: AlertSample['kind'], targetId: string, value: number, observedAt: number): AlertSample =>
  ({ kind, targetId, value, observedAt })
const run = (rules: AlertRule[], samples: AlertSample[], states: AlertState[] = [], now = 10_000, extra = {}) =>
  evaluateAlerts({ ownerId: 'u1', rules, samples, states, now, maxAgeMs: 3_000,
    watchlistAssetIds: ['bitcoin', 'ethereum'], portfolioIds: ['p1'], ...extra })

test('validates rule targets and numeric thresholds at the boundary', () => {
  assert.deepEqual(parseAlertRule(price), price)
  assert.throws(() => parseAlertRule({ ...price, id: 2 }))
  assert.throws(() => parseAlertRule({ ...price, threshold: Infinity }))
  assert.throws(() => parseAlertRule({ ...price, threshold: 0 }))
  assert.throws(() => parseAlertRule({ ...price, portfolioId: 'p1' }))
  assert.throws(() => parseAlertRule({ ...price, cooldownMs: -1 }))
})

test('fires on a fresh crossing once, with stable event ID and cooldown', () => {
  const initial = run([price], [sample('price', 'bitcoin', 90, 8_000)])
  assert.equal(initial.events.length, 0)
  const crossed = run([price], [sample('price', 'bitcoin', 100, 9_000)], initial.states)
  assert.equal(crossed.events.length, 1)
  assert.equal(crossed.events[0].ownerId, 'u1')
  assert.deepEqual(run([price], [sample('price', 'bitcoin', 100, 9_000)], crossed.states).events, [])
  assert.equal(run([price], [sample('price', 'bitcoin', 100, 9_000)], initial.states).events[0].id, crossed.events[0].id)
  const reset = run([price], [sample('price', 'bitcoin', 90, 10_000)], crossed.states, 10_000)
  assert.deepEqual(run([price], [sample('price', 'bitcoin', 110, 11_000)], reset.states, 11_000).events, [])
  const cooled = run([price], [sample('price', 'bitcoin', 90, 70_000)], reset.states, 70_000)
  assert.equal(run([price], [sample('price', 'bitcoin', 110, 71_000)], cooled.states, 71_000).events.length, 1)
})

test('percentage, watchlist and portfolio value rules use their own targets and directions', () => {
  const percent: AlertRule = { ...price, id: 'pct', kind: 'percent_movement', direction: 'below', threshold: -5 }
  const watchlist: AlertRule = { ...price, id: 'watch', kind: 'watchlist_movement', assetId: undefined, threshold: 5 }
  const portfolio: AlertRule = { ...price, id: 'portfolio', kind: 'portfolio_value', assetId: undefined, portfolioId: 'p1', threshold: 1000 }
  const rules = [percent, watchlist, portfolio]
  const before = run(rules, [sample('percent_movement', 'bitcoin', -4, 8_000), sample('watchlist_movement', 'bitcoin', 4, 8_000),
    sample('watchlist_movement', 'ethereum', 4, 8_000), sample('portfolio_value', 'p1', 900, 8_000)])
  const after = run(rules, [sample('percent_movement', 'bitcoin', -5, 9_000), sample('watchlist_movement', 'bitcoin', 6, 9_000),
    sample('watchlist_movement', 'ethereum', 6, 9_000), sample('portfolio_value', 'p1', 1000, 9_000)], before.states)
  assert.deepEqual(after.events.map(e => [e.ruleId, e.targetId]), [['pct', 'bitcoin'], ['watch', 'bitcoin'], ['watch', 'ethereum'], ['portfolio', 'p1']])
})

test('stale, failed, missing and out-of-order provider data never fire or alter state', () => {
  const before = run([price], [sample('price', 'bitcoin', 90, 8_000)])
  for (const bad of [[], [sample('price', 'bitcoin', 110, 6_000)], [sample('price', 'bitcoin', NaN, 9_000)],
    [sample('price', 'bitcoin', 110, 11_000)], [sample('price', 'bitcoin', 110, 8_000)]]) {
    const result = run([price], bad, before.states)
    assert.deepEqual(result.events, [])
    assert.deepEqual(result.states, before.states)
  }
  const afterOutage = run([price], [sample('price', 'bitcoin', 110, 20_000)], before.states, 20_000)
  assert.deepEqual(afterOutage.events, [])
  assert.equal(afterOutage.states[0].lastValue, 110)
})

test('rejects unauthorized alert and portfolio ownership before evaluation', () => {
  assert.throws(() => run([{ ...price, ownerId: 'u2' }], []), /owner/)
  assert.throws(() => run([{ ...price, kind: 'portfolio_value', assetId: undefined, portfolioId: 'p2' }], []), /owner/)
})

test('delivery retries are bounded and deterministic', () => {
  assert.equal(nextDeliveryAttempt(1000, 1, true), 61_000)
  assert.equal(nextDeliveryAttempt(1000, 2, true), 121_000)
  assert.equal(nextDeliveryAttempt(1000, 5, true), 961_000)
  assert.equal(nextDeliveryAttempt(1000, 6, true), null)
  assert.equal(nextDeliveryAttempt(1000, 1, false), null)
})
