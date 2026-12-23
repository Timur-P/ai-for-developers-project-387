export function findLocalTimestampCandidates(
  localAsUtc,
  timeZone,
  offsetAt,
  partsAt,
  matches,
) {
  const offsets = new Set()
  for (let hours = -72; hours <= 72; hours += 6) {
    offsets.add(offsetAt(localAsUtc + hours * 3_600_000, timeZone))
  }

  const candidates = []
  for (const offsetMinutes of offsets) {
    const timestamp = localAsUtc - offsetMinutes * 60_000
    if (matches(partsAt(timestamp, timeZone))) {
      candidates.push({ timestamp, offsetMinutes })
    }
  }
  return candidates.sort((left, right) => left.timestamp - right.timestamp)
}
