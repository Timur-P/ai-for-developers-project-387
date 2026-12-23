export interface LocalTimestampCandidate {
  timestamp: number
  offsetMinutes: number
}

export declare function findLocalTimestampCandidates<Parts>(
  localAsUtc: number,
  timeZone: string,
  offsetAt: (timestamp: number, timeZone: string) => number,
  partsAt: (timestamp: number, timeZone: string) => Parts,
  matches: (parts: Parts) => boolean,
): LocalTimestampCandidate[]
