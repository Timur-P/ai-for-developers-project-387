import { afterEach, describe, expect, it, vi } from 'vitest'

const input = {
  meetingTypeId: '00000000-0000-4000-8000-000000000001',
  startAt: '2027-01-01T09:00:00.000Z',
  expectedDurationMinutes: 30,
  guest: { name: 'Ада', phone: '+79991234567' },
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('booking SDK adapter', () => {
  it('передаёт Idempotency-Key и сохраняет Retry-After в публичной ошибке', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'RATE_LIMITED',
            message: 'Слишком много попыток записи. Повторите позже',
          },
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': '7',
          },
        },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)
    vi.resetModules()
    const { createBooking } = await import('./client')

    await expect(createBooking('recovery-key', input)).rejects.toMatchObject({
      status: 429,
      code: 'RATE_LIMITED',
      retryAfter: 7,
    })
    const request = fetchMock.mock.calls[0][0] as Request
    expect(request.headers.get('Idempotency-Key')).toBe('recovery-key')
  })
})
