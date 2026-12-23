export const PR_BUDGET_LIMIT = 3

const countedEvents = new Set(['issue_comment', 'pull_request_review_comment'])

function positiveInteger(value, name) {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1) {
    throw new TypeError(`${name} must be a positive integer`)
  }
  return number
}

export function prRunName(prNumber) {
  return `kimi-pr#${positiveInteger(prNumber, 'prNumber')}`
}

export function canCountRunWithoutJobHistory(run) {
  return run.conclusion === 'cancelled'
}

export function evaluatePrBudget({
  runs,
  prNumber,
  currentRunId,
  currentRunAttempt,
  limit = PR_BUDGET_LIMIT,
}) {
  const expectedName = prRunName(prNumber)
  const budgetLimit = positiveInteger(limit, 'limit')
  const attemptsByRun = new Map()

  for (const run of runs) {
    if (!countedEvents.has(run.event) || run.name !== expectedName) continue
    if (run.id === undefined || run.id === null) {
      throw new TypeError('A matching workflow run is missing id')
    }
    const id = String(run.id)
    const attempt = positiveInteger(run.run_attempt ?? 1, 'run_attempt')
    attemptsByRun.set(id, Math.max(attemptsByRun.get(id) ?? 0, attempt))
  }

  if (currentRunId !== undefined && currentRunId !== null) {
    const id = String(currentRunId)
    const attempt = positiveInteger(currentRunAttempt, 'currentRunAttempt')
    attemptsByRun.set(id, Math.max(attemptsByRun.get(id) ?? 0, attempt))
  }

  const used = [...attemptsByRun.values()].reduce(
    (total, attempt) => total + attempt,
    0,
  )
  const allowed = used <= budgetLimit

  return {
    limit: budgetLimit,
    used,
    remaining: Math.max(0, budgetLimit - used),
    allowed,
    reason: allowed ? null : 'limit_exhausted',
  }
}
