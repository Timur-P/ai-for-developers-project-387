import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import {
  canCountRunWithoutJobHistory,
  evaluatePrBudget,
  prRunName,
} from './kimi-pr-budget.mjs'

const fixtures = JSON.parse(
  readFileSync(
    new URL('./fixtures/kimi-pr-budget-runs.json', import.meta.url),
    'utf8',
  ),
)

test('a new PR without history spends only the current attempt', () => {
  const result = evaluatePrBudget({
    runs: fixtures.noHistory,
    prNumber: 42,
    currentRunId: 100,
    currentRunAttempt: 1,
  })

  assert.equal(result.used, 1)
  assert.equal(result.remaining, 2)
  assert.equal(result.allowed, true)
})

test('another PR and an ordinary Issue do not spend the PR budget', () => {
  const result = evaluatePrBudget({
    runs: fixtures.differentPrAndIssue,
    prNumber: 42,
    currentRunId: 100,
    currentRunAttempt: 1,
  })

  assert.equal(result.used, 1)
  assert.equal(prRunName(42), 'kimi-pr#42')
})

test('a re-run contributes the maximum run_attempt once per run id', () => {
  const result = evaluatePrBudget({
    runs: fixtures.rerun,
    prNumber: 42,
  })

  assert.equal(result.used, 3)
  assert.equal(result.allowed, true)
})

test('cancelled and timed out runs consume attempts', () => {
  const result = evaluatePrBudget({
    runs: fixtures.cancelledAndTimedOut,
    prNumber: 42,
  })

  assert.equal(result.used, 2)
})

test('the current attempt is included and deduplicated by run id', () => {
  const result = evaluatePrBudget({
    runs: fixtures.currentAttempt,
    prNumber: 42,
    currentRunId: 30,
    currentRunAttempt: 2,
  })

  assert.equal(result.used, 3)
  assert.equal(result.allowed, true)
})

test('exactly three attempts are admitted', () => {
  const result = evaluatePrBudget({
    runs: fixtures.limitReached,
    prNumber: 42,
  })

  assert.equal(result.used, 3)
  assert.equal(result.remaining, 0)
  assert.equal(result.allowed, true)
  assert.equal(result.reason, null)
})

test('the fourth attempt is rejected with limit_exhausted', () => {
  const result = evaluatePrBudget({
    runs: fixtures.limitExceeded,
    prNumber: 42,
    currentRunId: 52,
    currentRunAttempt: 1,
  })

  assert.equal(result.used, 4)
  assert.equal(result.remaining, 0)
  assert.equal(result.allowed, false)
  assert.equal(result.reason, 'limit_exhausted')
})

test('each new PR number starts with an independent budget', () => {
  const result = evaluatePrBudget({
    runs: fixtures.limitExceeded,
    prNumber: 43,
    currentRunId: 60,
    currentRunAttempt: 1,
  })

  assert.equal(result.used, 1)
  assert.equal(result.remaining, 2)
  assert.equal(result.allowed, true)
})

test('a cancelled run remains countable when its job history is unavailable', () => {
  assert.equal(canCountRunWithoutJobHistory({ conclusion: 'cancelled' }), true)
})

test('missing job history remains an error for non-cancelled runs', () => {
  assert.equal(canCountRunWithoutJobHistory({ conclusion: 'success' }), false)
  assert.equal(canCountRunWithoutJobHistory({ conclusion: 'failure' }), false)
})
