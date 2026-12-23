import { describe, expect, it } from 'vitest'
import {
  decodeOwnerBookingCursor,
  encodeOwnerBookingCursor,
  InvalidOwnerBookingCursor,
} from '../ownerBookingCursor.js'

const id = '00000000-0000-4000-8000-000000000001'
const startAt = Date.parse('2027-01-16T00:00:00.000Z')

describe('курсор списка встреч владельца', () => {
  it.each(['upcoming', 'past'] as const)(
    'сохраняет view и ключ сортировки при roundtrip для %s',
    (view) => {
      const cursor = encodeOwnerBookingCursor({ view, startAt, id })

      expect(decodeOwnerBookingCursor(cursor, view)).toEqual({
        view,
        startAt,
        id,
      })
    },
  )

  it('отклоняет курсор другого view', () => {
    const cursor = encodeOwnerBookingCursor({ view: 'upcoming', startAt, id })

    expect(() => decodeOwnerBookingCursor(cursor, 'past')).toThrow(
      InvalidOwnerBookingCursor,
    )
  })

  it('отклоняет повреждённую base64url-форму даже при читаемом JSON', () => {
    const cursor = encodeOwnerBookingCursor({ view: 'past', startAt, id })

    expect(() => decodeOwnerBookingCursor(`${cursor}!`, 'past')).toThrow(
      InvalidOwnerBookingCursor,
    )
  })

  it('отклоняет направление, несовместимое с view', () => {
    const cursor = Buffer.from(
      JSON.stringify({
        version: 1,
        view: 'upcoming',
        direction: 'DESC',
        startAt,
        id,
      }),
    ).toString('base64url')

    expect(() => decodeOwnerBookingCursor(cursor, 'upcoming')).toThrow(
      InvalidOwnerBookingCursor,
    )
  })
})
