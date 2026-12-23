export type OwnerBookingView = 'upcoming' | 'past'

export interface OwnerBookingCursor {
  view: OwnerBookingView
  startAt: number
  id: string
}

export class InvalidOwnerBookingCursor extends Error {}

export function encodeOwnerBookingCursor(cursor: OwnerBookingCursor) {
  return Buffer.from(
    JSON.stringify({
      version: 1,
      view: cursor.view,
      direction: cursor.view === 'upcoming' ? 'ASC' : 'DESC',
      startAt: cursor.startAt,
      id: cursor.id,
    }),
  ).toString('base64url')
}

export function decodeOwnerBookingCursor(
  value: string,
  view: OwnerBookingView,
): OwnerBookingCursor {
  try {
    const decoded = Buffer.from(value, 'base64url')
    if (decoded.toString('base64url') !== value) {
      throw new InvalidOwnerBookingCursor()
    }
    const parsed: unknown = JSON.parse(decoded.toString())
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !('version' in parsed) ||
      parsed.version !== 1 ||
      !('view' in parsed) ||
      parsed.view !== view ||
      !('direction' in parsed) ||
      parsed.direction !== (view === 'upcoming' ? 'ASC' : 'DESC') ||
      !('startAt' in parsed) ||
      typeof parsed.startAt !== 'number' ||
      !Number.isSafeInteger(parsed.startAt) ||
      parsed.startAt < 0 ||
      !('id' in parsed) ||
      typeof parsed.id !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        parsed.id,
      )
    ) {
      throw new InvalidOwnerBookingCursor()
    }
    return { view, startAt: parsed.startAt, id: parsed.id }
  } catch {
    throw new InvalidOwnerBookingCursor()
  }
}
