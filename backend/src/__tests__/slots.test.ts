import { describe, expect, it } from 'vitest'
import { calculateAvailableSlots } from '../slots.js'

const emptyAvailability = {
  timeZone: 'UTC',
  weeklyWorkingHours: [],
  unavailabilityPeriods: [],
}

describe('calculateAvailableSlots', () => {
  it('строит 15-минутные начала внутри календарного окна владельца', () => {
    const result = calculateAvailableSlots({
      now: Date.parse('2027-01-01T00:00:00.000Z'),
      durationMinutes: 30,
      guestTimeZone: 'UTC',
      availability: {
        ...emptyAvailability,
        weeklyWorkingHours: [{ weekday: 5, startMinute: 540, endMinute: 630 }],
      },
      bookings: [],
    })

    expect(result).toEqual({
      timeZone: 'UTC',
      window: {
        startAt: '2027-01-01T00:00:00.000Z',
        endAt: '2027-01-15T00:00:00.000Z',
      },
      days: [
        {
          date: '2027-01-01',
          slots: [
            {
              startAt: '2027-01-01T09:00:00.000Z',
              endAt: '2027-01-01T09:30:00.000Z',
            },
            {
              startAt: '2027-01-01T09:15:00.000Z',
              endAt: '2027-01-01T09:45:00.000Z',
            },
            {
              startAt: '2027-01-01T09:30:00.000Z',
              endAt: '2027-01-01T10:00:00.000Z',
            },
            {
              startAt: '2027-01-01T09:45:00.000Z',
              endAt: '2027-01-01T10:15:00.000Z',
            },
            {
              startAt: '2027-01-01T10:00:00.000Z',
              endAt: '2027-01-01T10:30:00.000Z',
            },
          ],
        },
        {
          date: '2027-01-08',
          slots: [
            {
              startAt: '2027-01-08T09:00:00.000Z',
              endAt: '2027-01-08T09:30:00.000Z',
            },
            {
              startAt: '2027-01-08T09:15:00.000Z',
              endAt: '2027-01-08T09:45:00.000Z',
            },
            {
              startAt: '2027-01-08T09:30:00.000Z',
              endAt: '2027-01-08T10:00:00.000Z',
            },
            {
              startAt: '2027-01-08T09:45:00.000Z',
              endAt: '2027-01-08T10:15:00.000Z',
            },
            {
              startAt: '2027-01-08T10:00:00.000Z',
              endAt: '2027-01-08T10:30:00.000Z',
            },
          ],
        },
      ],
    })
  })

  it('вычитает объединённую недоступность и бронирования из целой длительности', () => {
    const result = calculateAvailableSlots({
      now: Date.parse('2027-01-01T00:00:00.000Z'),
      durationMinutes: 30,
      guestTimeZone: 'UTC',
      availability: {
        ...emptyAvailability,
        weeklyWorkingHours: [{ weekday: 5, startMinute: 540, endMinute: 720 }],
        unavailabilityPeriods: [
          {
            startAt: '2027-01-01T09:15:00.000Z',
            endAt: '2027-01-01T10:00:00.000Z',
          },
          {
            startAt: '2027-01-01T09:45:00.000Z',
            endAt: '2027-01-01T10:30:00.000Z',
          },
        ],
      },
      bookings: [
        {
          startAt: '2027-01-01T11:00:00.000Z',
          endAt: '2027-01-01T11:30:00.000Z',
        },
      ],
    })

    expect(result.days[0]?.slots).toEqual([
      {
        startAt: '2027-01-01T10:30:00.000Z',
        endAt: '2027-01-01T11:00:00.000Z',
      },
      {
        startAt: '2027-01-01T11:30:00.000Z',
        endAt: '2027-01-01T12:00:00.000Z',
      },
    ])
  })

  it.each([
    { now: '2027-01-01T08:00:00.000Z', expectedSlots: 1 },
    { now: '2027-01-01T08:00:01.000Z', expectedSlots: 0 },
  ])(
    'применяет уведомление ровно 60 минут для now=$now',
    ({ now, expectedSlots }) => {
      const result = calculateAvailableSlots({
        now: Date.parse(now),
        durationMinutes: 30,
        guestTimeZone: 'UTC',
        availability: {
          ...emptyAvailability,
          weeklyWorkingHours: [
            { weekday: 5, startMinute: 540, endMinute: 570 },
          ],
        },
        bookings: [],
      })

      const slots =
        result.days.find((day) => day.date === '2027-01-01')?.slots ?? []
      expect(slots).toHaveLength(expectedSlots)
      if (expectedSlots === 1) {
        expect(slots[0]?.startAt).toBe('2027-01-01T09:00:00.000Z')
      }
    },
  )

  it('использует локальную полночь и сетку Europe/Moscow', () => {
    const result = calculateAvailableSlots({
      now: Date.parse('2027-01-01T00:00:00.000Z'),
      durationMinutes: 30,
      guestTimeZone: 'Europe/Moscow',
      availability: {
        ...emptyAvailability,
        timeZone: 'Europe/Moscow',
        weeklyWorkingHours: [{ weekday: 5, startMinute: 240, endMinute: 300 }],
      },
      bookings: [],
    })

    expect(result.window).toEqual({
      startAt: '2026-12-31T21:00:00.000Z',
      endAt: '2027-01-14T21:00:00.000Z',
    })
    expect(result.days.find((day) => day.date === '2027-01-01')?.slots).toEqual(
      [
        {
          startAt: '2027-01-01T01:00:00.000Z',
          endAt: '2027-01-01T01:30:00.000Z',
        },
        {
          startAt: '2027-01-01T01:15:00.000Z',
          endAt: '2027-01-01T01:45:00.000Z',
        },
        {
          startAt: '2027-01-01T01:30:00.000Z',
          endAt: '2027-01-01T02:00:00.000Z',
        },
      ],
    )
  })

  it('пропускает несуществующие старты America/New_York при переходе вперёд', () => {
    const result = calculateAvailableSlots({
      now: Date.parse('2027-03-13T12:00:00.000Z'),
      durationMinutes: 30,
      guestTimeZone: 'America/New_York',
      availability: {
        ...emptyAvailability,
        timeZone: 'America/New_York',
        weeklyWorkingHours: [{ weekday: 0, startMinute: 0, endMinute: 240 }],
      },
      bookings: [],
    })

    const starts = result.days
      .find((day) => day.date === '2027-03-14')
      ?.slots.map((slot) => slot.startAt)
    expect(starts).toEqual([
      '2027-03-14T05:00:00.000Z',
      '2027-03-14T05:15:00.000Z',
      '2027-03-14T05:30:00.000Z',
      '2027-03-14T05:45:00.000Z',
      '2027-03-14T06:00:00.000Z',
      '2027-03-14T06:15:00.000Z',
      '2027-03-14T06:30:00.000Z',
      '2027-03-14T06:45:00.000Z',
      '2027-03-14T07:00:00.000Z',
      '2027-03-14T07:15:00.000Z',
      '2027-03-14T07:30:00.000Z',
    ])
  })

  it('сохраняет повторённые старты America/New_York с разными UTC без дубликатов', () => {
    const result = calculateAvailableSlots({
      now: Date.parse('2027-11-06T12:00:00.000Z'),
      durationMinutes: 30,
      guestTimeZone: 'America/New_York',
      availability: {
        ...emptyAvailability,
        timeZone: 'America/New_York',
        weeklyWorkingHours: [{ weekday: 0, startMinute: 30, endMinute: 180 }],
      },
      bookings: [],
    })

    const starts = result.days
      .find((day) => day.date === '2027-11-07')
      ?.slots.map((slot) => slot.startAt)
    expect(starts).toEqual([
      '2027-11-07T04:30:00.000Z',
      '2027-11-07T04:45:00.000Z',
      '2027-11-07T05:00:00.000Z',
      '2027-11-07T05:15:00.000Z',
      '2027-11-07T05:30:00.000Z',
      '2027-11-07T05:45:00.000Z',
      '2027-11-07T06:00:00.000Z',
      '2027-11-07T06:15:00.000Z',
      '2027-11-07T06:30:00.000Z',
      '2027-11-07T06:45:00.000Z',
      '2027-11-07T07:00:00.000Z',
      '2027-11-07T07:15:00.000Z',
      '2027-11-07T07:30:00.000Z',
    ])
    expect(new Set(starts).size).toBe(starts?.length)
  })

  it('пропускает несуществующую сетку получасового перехода Australia/Lord_Howe', () => {
    const result = calculateAvailableSlots({
      now: Date.parse('2027-10-02T12:00:00.000Z'),
      durationMinutes: 30,
      guestTimeZone: 'Australia/Lord_Howe',
      availability: {
        ...emptyAvailability,
        timeZone: 'Australia/Lord_Howe',
        weeklyWorkingHours: [{ weekday: 0, startMinute: 90, endMinute: 210 }],
      },
      bookings: [],
    })

    const starts = result.days
      .find((day) => day.date === '2027-10-03')
      ?.slots.map((slot) => slot.startAt)
    expect(starts).toEqual([
      '2027-10-02T15:00:00.000Z',
      '2027-10-02T15:15:00.000Z',
      '2027-10-02T15:30:00.000Z',
      '2027-10-02T15:45:00.000Z',
      '2027-10-02T16:00:00.000Z',
    ])
  })

  it('сохраняет сетку от локальной полуночи Asia/Kathmandu со смещением 5:45', () => {
    const result = calculateAvailableSlots({
      now: Date.parse('2026-12-31T17:00:00.000Z'),
      durationMinutes: 15,
      guestTimeZone: 'Asia/Kathmandu',
      availability: {
        ...emptyAvailability,
        timeZone: 'Asia/Kathmandu',
        weeklyWorkingHours: [{ weekday: 5, startMinute: 360, endMinute: 420 }],
      },
      bookings: [],
    })

    expect(result.window.startAt).toBe('2026-12-30T18:15:00.000Z')
    expect(
      result.days
        .find((day) => day.date === '2027-01-01')
        ?.slots.map((slot) => slot.startAt),
    ).toEqual([
      '2027-01-01T00:15:00.000Z',
      '2027-01-01T00:30:00.000Z',
      '2027-01-01T00:45:00.000Z',
      '2027-01-01T01:00:00.000Z',
    ])
  })

  it('группирует 14 дат владельца максимум в 15 дат устройства гостя', () => {
    const result = calculateAvailableSlots({
      now: Date.parse('2027-01-01T00:00:00.000Z'),
      durationMinutes: 15,
      guestTimeZone: 'Pacific/Kiritimati',
      availability: {
        ...emptyAvailability,
        weeklyWorkingHours: Array.from({ length: 7 }, (_, day) => ({
          weekday: day,
          startMinute: 0,
          endMinute: 1440,
        })),
      },
      bookings: [],
    })

    expect(result.window).toEqual({
      startAt: '2027-01-01T00:00:00.000Z',
      endAt: '2027-01-15T00:00:00.000Z',
    })
    expect(result.days).toHaveLength(15)
    expect(result.days[0]?.date).toBe('2027-01-01')
    expect(result.days.at(-1)?.date).toBe('2027-01-15')
    expect(result.days.at(-1)?.slots.at(-1)).toEqual({
      startAt: '2027-01-14T23:45:00.000Z',
      endAt: '2027-01-15T00:00:00.000Z',
    })
  })

  it.each([
    { extraMinutes: 0, expectedStarts: ['2027-01-14T23:45:00.000Z'] },
    { extraMinutes: 1 / 60_000, expectedStarts: [] },
  ])(
    'требует окончания внутри окна с дополнительной длительностью $extraMinutes',
    ({ extraMinutes, expectedStarts }) => {
      const result = calculateAvailableSlots({
        now: Date.parse('2027-01-01T00:00:00.000Z'),
        durationMinutes: 15 + extraMinutes,
        guestTimeZone: 'UTC',
        availability: {
          ...emptyAvailability,
          weeklyWorkingHours: [
            { weekday: 4, startMinute: 1425, endMinute: 1440 },
          ],
        },
        bookings: [],
      })

      expect(
        result.days
          .find((day) => day.date === '2027-01-14')
          ?.slots.map((slot) => slot.startAt) ?? [],
      ).toEqual(expectedStarts)
    },
  )

  it('объединяет соседние рабочие интервалы для целой длительности', () => {
    const result = calculateAvailableSlots({
      now: Date.parse('2027-01-01T00:00:00.000Z'),
      durationMinutes: 60,
      guestTimeZone: 'UTC',
      availability: {
        ...emptyAvailability,
        weeklyWorkingHours: [
          { weekday: 5, startMinute: 540, endMinute: 600 },
          { weekday: 5, startMinute: 600, endMinute: 660 },
        ],
      },
      bookings: [],
    })

    expect(
      result.days
        .find((day) => day.date === '2027-01-01')
        ?.slots.map((slot) => slot.startAt),
    ).toEqual([
      '2027-01-01T09:00:00.000Z',
      '2027-01-01T09:15:00.000Z',
      '2027-01-01T09:30:00.000Z',
      '2027-01-01T09:45:00.000Z',
      '2027-01-01T10:00:00.000Z',
    ])
  })
})
