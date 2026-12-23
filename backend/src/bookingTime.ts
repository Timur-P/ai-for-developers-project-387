export interface NumericInterval {
  start: number
  end: number
}

export function intervalsOverlap(
  existing: NumericInterval,
  candidate: NumericInterval,
) {
  return existing.start < candidate.end && existing.end > candidate.start
}
