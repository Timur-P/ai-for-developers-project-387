import { createHash } from 'node:crypto'
import { normalizeGuest, type GuestInput } from './guest.js'

export interface CreateBookingRequest {
  meetingTypeId: string
  startAt: string
  expectedDurationMinutes: number
  guest: GuestInput
}

export function createBookingRequestHash(input: CreateBookingRequest) {
  const guest = normalizeGuest(input.guest).value
  return createHash('sha256')
    .update(
      JSON.stringify({
        meetingTypeId: input.meetingTypeId,
        startAt: input.startAt,
        expectedDurationMinutes: input.expectedDurationMinutes,
        guest: {
          name: guest.name,
          phone: guest.phone,
          email: guest.email,
          comment: guest.comment,
          topic: guest.topic,
        },
      }),
    )
    .digest('hex')
}
