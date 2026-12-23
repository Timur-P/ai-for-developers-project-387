import { describe, expect, it } from 'vitest'
import { createBookingRequestHash } from '../bookingRequest.js'

const request = {
  meetingTypeId: '00000000-0000-4000-8000-000000000001',
  startAt: '2027-01-01T09:00:00.000Z',
  expectedDurationMinutes: 30,
  guest: {
    name: ' Ада Лавлейс ',
    phone: '+7 (999) 123-45-67',
  },
}

describe('createBookingRequestHash', () => {
  it('вычисляет известный SHA-256 по канонической нормализованной структуре', () => {
    expect(createBookingRequestHash(request)).toBe(
      '0f8ee466035e1e99788ae728b2668c39c9fb02022b8ad2604d7e7163eba29d90',
    )
  })

  it('не зависит от порядка JSON-полей и приводит отсутствующие поля к явным null', () => {
    const reordered = {
      guest: {
        comment: null,
        email: null,
        phone: '+79991234567',
        name: 'Ада Лавлейс',
      },
      expectedDurationMinutes: 30,
      startAt: '2027-01-01T09:00:00.000Z',
      meetingTypeId: '00000000-0000-4000-8000-000000000001',
    }

    expect(createBookingRequestHash(reordered)).toBe(
      createBookingRequestHash(request),
    )
    expect(
      createBookingRequestHash({
        ...request,
        guest: { ...request.guest, email: '', comment: ' ' },
      }),
    ).toBe(createBookingRequestHash(request))
  })
})
