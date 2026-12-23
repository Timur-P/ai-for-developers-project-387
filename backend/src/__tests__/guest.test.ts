import { describe, expect, it } from 'vitest'
import { normalizeGuest } from '../guest.js'
import { createBookingRequestHash } from '../bookingRequest.js'

describe('Нормализация данных гостя', () => {
  it('удаляет краевые Unicode-пробелы, нормализует телефон и приводит пустые optional-поля к null', () => {
    expect(
      normalizeGuest({
        name: '\u00a0 Ада Лавлейс \u3000',
        phone: ' +7 (999) 123-45-67 ',
        email: ' ADA@example.com ',
        comment: '  Обсудить проект  ',
        topic: '  Обсудить план  ',
      }),
    ).toEqual({
      value: {
        name: 'Ада Лавлейс',
        phone: '+79991234567',
        email: 'ADA@example.com',
        comment: 'Обсудить проект',
        topic: 'Обсудить план',
      },
      fieldErrors: [],
    })

    expect(
      normalizeGuest({
        name: 'Ада',
        phone: '+79991234567',
        email: null,
      }),
    ).toEqual({
      value: {
        name: 'Ада',
        phone: '+79991234567',
        email: null,
        comment: null,
        topic: null,
      },
      fieldErrors: [],
    })

    expect(
      normalizeGuest({
        name: 'Ада',
        phone: '+79991234567',
        topic: '   ',
      }).value.topic,
    ).toBeNull()
    expect(
      normalizeGuest({
        name: 'Ада',
        phone: '+79991234567',
        topic: '',
      }).value.topic,
    ).toBeNull()
  })

  it('отклоняет тему длиннее 200 символов после обрезки пробелов', () => {
    const result = normalizeGuest({
      name: 'Ада',
      phone: '+79991234567',
      topic: `  ${'т'.repeat(201)}  `,
    })

    expect(result.value.topic).toBe('т'.repeat(201))
    expect(result.fieldErrors).toEqual([
      {
        field: 'guest.topic',
        message: 'Тема звонка не должна превышать 200 символов',
      },
    ])
    expect(
      normalizeGuest({
        name: 'Ада',
        phone: '+79991234567',
        topic: 'т'.repeat(200),
      }).fieldErrors,
    ).toEqual([])
  })

  it('возвращает ошибки конкретных полей после нормализации', () => {
    const result = normalizeGuest({
      name: ' ',
      phone: '999',
      email: 'not-an-email',
      comment: 'я'.repeat(1001),
    })

    expect(result.fieldErrors).toEqual([
      { field: 'guest.name', message: expect.any(String) },
      { field: 'guest.phone', message: expect.any(String) },
      { field: 'guest.email', message: expect.any(String) },
      { field: 'guest.comment', message: expect.any(String) },
    ])
    expect(
      normalizeGuest({ name: 'я'.repeat(101), phone: '+79991234567' })
        .fieldErrors,
    ).toEqual([{ field: 'guest.name', message: expect.any(String) }])
  })

  it('строит одинаковый SHA-256 отпечаток для null и отсутствующих optional-полей', () => {
    const base = {
      meetingTypeId: '00000000-0000-4000-8000-000000000001',
      startAt: '2027-01-01T09:00:00.000Z',
      expectedDurationMinutes: 30,
      guest: {
        name: ' Ада ',
        phone: '+7 (999) 123-45-67',
        email: null,
      },
    }
    const equivalent = {
      ...base,
      guest: {
        name: 'Ада',
        phone: '+79991234567',
        comment: null,
        topic: null,
      },
    }

    expect(createBookingRequestHash(base)).toBe(
      createBookingRequestHash(equivalent),
    )
    expect(createBookingRequestHash(base)).toMatch(/^[a-f0-9]{64}$/)
    expect(
      createBookingRequestHash({
        ...equivalent,
        expectedDurationMinutes: 45,
      }),
    ).not.toBe(createBookingRequestHash(base))
    expect(
      createBookingRequestHash({
        ...equivalent,
        guest: { ...equivalent.guest, topic: 'Обсудить план' },
      }),
    ).not.toBe(createBookingRequestHash(base))
  })
})
