import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import BookingPage from './BookingPage'
import {
  getMeetingTypeSlots,
  getMeetingType,
  createBooking,
  OwnerApiError,
} from './client'
import type { MeetingType } from './meetingTypes'
import type { components } from './client/api'

vi.mock('./client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./client')>()
  return {
    ...actual,
    getMeetingTypeSlots: vi.fn(),
    getMeetingType: vi.fn(),
    createBooking: vi.fn(),
  }
})

type AvailableSlots = components['schemas']['AvailableSlots']

const getMeetingTypeSlotsMock = vi.mocked(getMeetingTypeSlots)
const getMeetingTypeMock = vi.mocked(getMeetingType)
const createBookingMock = vi.mocked(createBooking)
const meetingType: MeetingType = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Знакомство',
  description: 'Обсудим задачу.',
  durationMinutes: 30,
  createdAt: '2026-01-01T00:00:00.000Z',
  hasAvailableSlots: true,
}
const availableSlots: AvailableSlots = {
  timeZone: 'Europe/Moscow',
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
          startAt: '2027-01-01T09:30:00.000Z',
          endAt: '2027-01-01T10:00:00.000Z',
        },
      ],
    },
    {
      date: '2027-01-02',
      slots: [
        {
          startAt: '2027-01-02T10:00:00.000Z',
          endAt: '2027-01-02T10:30:00.000Z',
        },
      ],
    },
  ],
}

const confirmation: components['schemas']['BookingConfirmation'] = {
  booking: {
    meetingType: {
      name: 'Знакомство',
      description: 'Обсудим задачу.',
      durationMinutes: 30,
    },
    startAt: '2027-01-01T09:00:00.000Z',
    endAt: '2027-01-01T09:30:00.000Z',
    status: 'confirmed',
  },
  confirmationToken: 'test-confirmation-token',
}

let resolveSlots!: (slots: AvailableSlots) => void

beforeEach(() => {
  getMeetingTypeMock.mockResolvedValue(meetingType)
  const original = Intl.DateTimeFormat.prototype.resolvedOptions
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(
    function (this: Intl.DateTimeFormat) {
      return { ...original.call(this), timeZone: 'Europe/Moscow' }
    },
  )
  getMeetingTypeSlotsMock.mockImplementation(
    () =>
      new Promise<AvailableSlots>((resolve) => {
        resolveSlots = resolve
      }),
  )
})

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  getMeetingTypeSlotsMock.mockReset()
  getMeetingTypeMock.mockReset()
  createBookingMock.mockReset()
  vi.restoreAllMocks()
})

describe('Шаг «Время» гостевого мастера', () => {
  it('показывает загрузку, затем даты и готовые серверные слоты в зоне устройства', async () => {
    render(<BookingPage meetingType={meetingType} />)

    expect(
      screen.getByRole('progressbar', { name: 'Загрузка свободного времени' }),
    ).toBeTruthy()
    expect(screen.queryByText(/свободного времени нет/)).toBeNull()

    await act(async () => {
      resolveSlots(availableSlots)
    })

    expect(
      await screen.findByRole('heading', { name: 'Выберите дату и время' }),
    ).toBeTruthy()
    expect(
      screen.getByText('Часовой пояс устройства: Europe/Moscow'),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: /1 января/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: /2 января/ })).toBeTruthy()
    expect(screen.getByRole('button', { name: '12:00' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '12:30' })).toBeTruthy()
    expect(getMeetingTypeSlotsMock).toHaveBeenCalledWith(
      meetingType.id,
      'Europe/Moscow',
    )
  })

  it('показывает отдельное пустое состояние при days=[]', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue({ ...availableSlots, days: [] })
    render(<BookingPage meetingType={meetingType} />)

    expect(
      await screen.findByText('На ближайшие 14 дней свободного времени нет'),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: /1 января/ })).toBeNull()
    expect(screen.getByRole('button', { name: 'В каталог' })).toBeTruthy()
  })

  it('показывает безопасную ошибку и повторяет загрузку', async () => {
    let rejectInitial!: (reason: Error) => void
    getMeetingTypeSlotsMock
      .mockImplementationOnce(
        () =>
          new Promise<AvailableSlots>((_resolve, reject) => {
            rejectInitial = reject
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<AvailableSlots>((resolve) => {
            resolveSlots = resolve
          }),
      )
    render(<BookingPage meetingType={meetingType} />)

    await act(async () => {
      rejectInitial(new Error('private SQL details'))
    })
    expect(
      await screen.findByText('Не удалось загрузить свободное время'),
    ).toBeTruthy()
    expect(screen.queryByText(/private SQL details/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))
    expect(
      screen.getByRole('progressbar', { name: 'Загрузка свободного времени' }),
    ).toBeTruthy()
    await act(async () => {
      resolveSlots(availableSlots)
    })
    expect(await screen.findByRole('button', { name: '12:00' })).toBeTruthy()
    expect(getMeetingTypeSlotsMock).toHaveBeenCalledTimes(2)
  })

  it('сбрасывает выбранный слот при смене даты и сохраняет выбор даты', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    render(<BookingPage meetingType={meetingType} />)

    const firstSlot = await screen.findByRole('button', { name: '12:00' })
    fireEvent.click(firstSlot)
    expect(firstSlot.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: /2 января/ }))
    expect(getMeetingTypeSlotsMock).toHaveBeenCalledTimes(2)
    expect(await screen.findByRole('button', { name: '13:00' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: '12:00' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /1 января/ }))
    expect(
      (await screen.findByRole('button', { name: '12:00' })).getAttribute(
        'aria-pressed',
      ),
    ).toBe('false')
    expect(
      screen
        .getByRole('button', { name: /1 января/ })
        .getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('перезагружает слоты при активации вкладки и сохраняет дату, потерявшую слоты', async () => {
    getMeetingTypeSlotsMock
      .mockResolvedValueOnce(availableSlots)
      .mockResolvedValueOnce(availableSlots)
    render(<BookingPage meetingType={meetingType} />)
    fireEvent.click(await screen.findByRole('button', { name: /2 января/ }))
    expect(await screen.findByRole('button', { name: '13:00' })).toBeTruthy()

    getMeetingTypeSlotsMock.mockImplementationOnce(
      () =>
        new Promise<AvailableSlots>((resolve) => {
          resolveSlots = resolve
        }),
    )
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(getMeetingTypeSlotsMock).toHaveBeenCalledTimes(3)
    expect(
      screen.getByRole('progressbar', { name: 'Загрузка свободного времени' }),
    ).toBeTruthy()

    await act(async () => {
      resolveSlots({ ...availableSlots, days: [availableSlots.days[0]] })
    })
    expect(
      await screen.findByText('В этот день нет свободного времени'),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: /1 января/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /2 января/ })).toBeNull()
    expect(
      screen.getByRole('heading', { name: 'Запись: Знакомство' }),
    ).toBeTruthy()
  })
})

describe('Шаги «Данные → Проверка»', () => {
  it('сохраняет контакты и слот при навигации, блокирует подтверждение и показывает успех без контактов', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    let resolveBooking!: (
      value: components['schemas']['BookingConfirmation'],
    ) => void
    createBookingMock.mockImplementation(
      () =>
        new Promise<components['schemas']['BookingConfirmation']>((resolve) => {
          resolveBooking = resolve
        }),
    )
    render(<BookingPage meetingType={meetingType} />)

    fireEvent.click(await screen.findByRole('button', { name: '12:00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.change(screen.getByLabelText(/Имя/), {
      target: { value: 'Ада Лавлейс' },
    })
    fireEvent.change(screen.getByLabelText(/Телефон/), {
      target: { value: '+7 (999) 123-45-67' },
    })
    fireEvent.change(screen.getByLabelText('Email'), {
      target: { value: 'ada@example.com' },
    })
    fireEvent.change(screen.getByLabelText('Комментарий'), {
      target: { value: 'Обсудить проект' },
    })
    fireEvent.change(screen.getByLabelText('Тема звонка'), {
      target: { value: 'Обсудить план' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))

    expect(
      screen.getByRole('heading', { name: 'Проверьте запись' }),
    ).toBeTruthy()
    expect(screen.getByText(/1 января 2027/)).toBeTruthy()
    expect(screen.getByText('12:00–12:30')).toBeTruthy()
    expect(screen.getByText('30 минут')).toBeTruthy()
    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()
    expect(screen.getByText('ada@example.com')).toBeTruthy()
    expect(screen.getByText('Обсудить план')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }))
    expect(screen.getByLabelText(/Имя/)).toHaveProperty('value', 'Ада Лавлейс')
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    const pendingButton = screen.getByRole('button', {
      name: 'Подтверждаем…',
    }) as HTMLButtonElement
    expect(pendingButton.disabled).toBe(true)
    expect(createBookingMock).toHaveBeenCalledWith(expect.any(String), {
      meetingTypeId: meetingType.id,
      startAt: '2027-01-01T09:00:00.000Z',
      expectedDurationMinutes: 30,
      guest: {
        name: 'Ада Лавлейс',
        phone: '+7 (999) 123-45-67',
        email: 'ada@example.com',
        comment: 'Обсудить проект',
        topic: 'Обсудить план',
      },
    })

    await act(async () => {
      resolveBooking({
        booking: {
          meetingType: {
            name: 'Знакомство',
            description: 'Обсудим задачу.',
            durationMinutes: 30,
          },
          startAt: '2027-01-01T09:00:00.000Z',
          endAt: '2027-01-01T09:30:00.000Z',
          status: 'confirmed',
        },
        confirmationToken: 'test-confirmation-token',
      })
    })

    expect(
      await screen.findByRole('heading', { name: 'Запись подтверждена' }),
    ).toBeTruthy()
    expect(screen.getByText('Обсудим задачу.')).toBeTruthy()
    expect(screen.getByText('Начало: 12:00')).toBeTruthy()
    expect(screen.getByText('Окончание: 12:30')).toBeTruthy()
    expect(screen.getByText('Длительность: 30 минут')).toBeTruthy()
    expect(screen.queryByText('Ада Лавлейс')).toBeNull()
    expect(screen.queryByText('ada@example.com')).toBeNull()

    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Скопировать ссылку' }))
    expect(writeText).toHaveBeenCalledWith(
      'http://localhost:3000/confirmation/test-confirmation-token',
    )
    expect(await screen.findByText('Ссылка скопирована')).toBeTruthy()
    expect(window.location.pathname).toBe(
      '/confirmation/test-confirmation-token',
    )
  })
  it('отправляет topic: null, когда гость не указал тему', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock.mockResolvedValue(confirmation)
    render(<BookingPage meetingType={meetingType} />)

    fireEvent.click(await screen.findByRole('button', { name: '12:00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.change(screen.getByLabelText(/Имя/), {
      target: { value: 'Ада Лавлейс' },
    })
    fireEvent.change(screen.getByLabelText(/Телефон/), {
      target: { value: '+79991234567' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))

    expect(
      screen.getByRole('heading', { name: 'Проверьте запись' }),
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    await screen.findByRole('heading', { name: 'Запись подтверждена' })
    expect(createBookingMock.mock.calls[0][1].guest.topic).toBeNull()
  })
})

describe('Восстановление после ошибок создания', () => {
  async function openReview(name = 'Ада', phone = '+79991234567') {
    fireEvent.click(await screen.findByRole('button', { name: '12:00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.change(screen.getByLabelText(/Имя/), { target: { value: name } })
    fireEvent.change(screen.getByLabelText(/Телефон/), {
      target: { value: phone },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
  }

  it('при VALIDATION_ERROR возвращает к полям без потери значений и слота', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock.mockRejectedValue(
      new OwnerApiError(
        422,
        'Проверьте данные гостя',
        [
          { field: 'guest.name', message: 'Введите имя' },
          { field: 'guest.phone', message: 'Введите телефон E.164' },
        ],
        'VALIDATION_ERROR',
      ),
    )
    render(<BookingPage meetingType={meetingType} />)
    await openReview(' ', '999')

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    expect(await screen.findByText('Введите имя')).toBeTruthy()
    expect(screen.getByText('Введите телефон E.164')).toBeTruthy()
    expect(screen.getByLabelText(/Имя/)).toHaveProperty('value', ' ')
    expect(screen.getByLabelText(/Телефон/)).toHaveProperty('value', '999')
    expect(sessionStorage.length).toBe(0)

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }))
    expect(
      screen
        .getByRole('button', { name: '12:00' })
        .getAttribute('aria-pressed'),
    ).toBe('true')
  })

  it('при IDEMPOTENCY_KEY_CONFLICT не подменяет ключ и требует явной проверки данных', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock.mockRejectedValue(
      new OwnerApiError(
        409,
        'Ключ идемпотентности уже использован для другого запроса',
        [],
        'IDEMPOTENCY_KEY_CONFLICT',
      ),
    )
    render(<BookingPage meetingType={meetingType} />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    expect(
      await screen.findByText(
        'Не удалось безопасно повторить запрос. Обновите страницу или измените данные перед новой попыткой',
      ),
    ).toBeTruthy()
    expect(sessionStorage.length).toBe(0)
    expect(
      (
        screen.getByRole('button', {
          name: 'Подтвердить запись',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    expect(
      screen.getByRole('button', { name: 'Обновить страницу' }),
    ).toBeTruthy()
    expect(createBookingMock).toHaveBeenCalledOnce()
  })

  it.each([
    [
      409,
      'MEETING_TYPE_UNAVAILABLE',
      'Этот тип встречи больше недоступен для записи. Выберите другой тип',
    ],
    [
      404,
      'MEETING_TYPE_NOT_FOUND',
      'Тип встречи не найден. Выберите другой тип',
    ],
  ] as const)(
    'при %s возвращает в каталог с объяснением',
    async (status, code, message) => {
      getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
      createBookingMock.mockRejectedValue(
        new OwnerApiError(status, message, [], code),
      )
      const onBackToCatalog = vi.fn()
      render(
        <BookingPage
          meetingType={meetingType}
          onBackToCatalog={onBackToCatalog}
        />,
      )
      await openReview()

      fireEvent.click(
        screen.getByRole('button', { name: 'Подтвердить запись' }),
      )

      await waitFor(() => expect(onBackToCatalog).toHaveBeenCalledWith(message))
      expect(sessionStorage.length).toBe(0)
    },
  )

  it('при MEETING_TYPE_CHANGED обновляет тип и длительность и возвращает к выбору времени', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    getMeetingTypeMock.mockResolvedValue({
      ...meetingType,
      durationMinutes: 45,
    })
    createBookingMock.mockRejectedValueOnce(
      new OwnerApiError(
        409,
        'Длительность выбранного типа встречи изменилась',
        [],
        'MEETING_TYPE_CHANGED',
      ),
    )
    render(<BookingPage meetingType={meetingType} />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    expect(
      await screen.findByText(
        'Условия выбранного типа встречи изменились. Выберите время снова',
      ),
    ).toBeTruthy()
    expect(getMeetingTypeMock).toHaveBeenCalledWith(meetingType.id)
    await waitFor(() =>
      expect(getMeetingTypeSlotsMock).toHaveBeenCalledTimes(2),
    )
    expect(sessionStorage.length).toBe(0)

    fireEvent.click(await screen.findByRole('button', { name: '12:00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(screen.getByLabelText(/Имя/)).toHaveProperty('value', 'Ада')
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(screen.getByText('45 минут')).toBeTruthy()
  })

  it.each(['SLOT_CONFLICT', 'SLOT_UNAVAILABLE'] as const)(
    'при %s очищает pending, принудительно обновляет каталог и слоты, сбрасывает время и сохраняет контакты',
    async (code) => {
      getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
      createBookingMock.mockRejectedValue(
        new OwnerApiError(
          409,
          'Выбранное время больше недоступно. Выберите другое',
          [],
          code,
        ),
      )
      const onCatalogRefresh = vi.fn()
      render(
        <BookingPage
          meetingType={meetingType}
          onCatalogRefresh={onCatalogRefresh}
        />,
      )
      await openReview()

      fireEvent.click(
        screen.getByRole('button', { name: 'Подтвердить запись' }),
      )
      expect(
        await screen.findByText(
          'Выбранное время больше недоступно. Выберите другое',
        ),
      ).toBeTruthy()
      expect(sessionStorage.length).toBe(0)
      expect(onCatalogRefresh).toHaveBeenCalledOnce()
      await waitFor(() =>
        expect(getMeetingTypeSlotsMock).toHaveBeenCalledTimes(2),
      )
      expect(
        (await screen.findByRole('button', { name: '12:00' })).getAttribute(
          'aria-pressed',
        ),
      ).toBe('false')

      fireEvent.click(screen.getByRole('button', { name: '12:30' }))
      fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
      expect(screen.getByLabelText(/Имя/)).toHaveProperty('value', 'Ада')
      expect(screen.getByLabelText(/Телефон/)).toHaveProperty(
        'value',
        '+79991234567',
      )
    },
  )

  it('восстанавливает после перезагрузки ключ, контакты и обзор, даже если исходный слот исчез из доступности', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock.mockRejectedValueOnce(new TypeError('response lost'))
    const firstRender = render(<BookingPage meetingType={meetingType} />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    await screen.findByText('Не удалось создать запись. Повторите попытку')
    const firstKey = createBookingMock.mock.calls[0][0]
    const firstInput = createBookingMock.mock.calls[0][1]
    firstRender.unmount()

    getMeetingTypeSlotsMock.mockResolvedValue({
      ...availableSlots,
      days: [availableSlots.days[1]],
    })
    createBookingMock.mockResolvedValueOnce(confirmation)
    render(<BookingPage meetingType={meetingType} />)

    expect(
      await screen.findByRole('heading', { name: 'Проверьте запись' }),
    ).toBeTruthy()
    expect(screen.getByText('Ада')).toBeTruthy()
    expect(screen.getByText('+79991234567')).toBeTruthy()
    expect(screen.getByText('12:00–12:30')).toBeTruthy()
    expect(
      screen.getByText(
        'Предыдущий запрос мог быть принят. Повторите его с тем же ключом',
      ),
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    await screen.findByRole('heading', { name: 'Запись подтверждена' })
    expect(createBookingMock).toHaveBeenCalledTimes(2)
    expect(createBookingMock.mock.calls[1][0]).toBe(firstKey)
    expect(createBookingMock.mock.calls[1][1]).toEqual(firstInput)
  })

  it('при активации вкладки обновляет доступность без потери pending и ключа', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock
      .mockRejectedValueOnce(new TypeError('response lost'))
      .mockResolvedValueOnce(confirmation)
    render(<BookingPage meetingType={meetingType} />)
    await openReview()
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    await screen.findByText('Не удалось создать запись. Повторите попытку')
    const firstKey = createBookingMock.mock.calls[0][0]

    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    expect(
      await screen.findByRole('heading', { name: 'Проверьте запись' }),
    ).toBeTruthy()
    expect(getMeetingTypeSlotsMock).toHaveBeenCalledTimes(2)
    expect(sessionStorage.length).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    await screen.findByRole('heading', { name: 'Запись подтверждена' })
    expect(createBookingMock.mock.calls[1][0]).toBe(firstKey)
  })

  it('перезагружает слоты при смене даты без потери контактов и pending recovery', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock.mockRejectedValueOnce(new TypeError('response lost'))
    render(<BookingPage meetingType={meetingType} />)
    await openReview()
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    await screen.findByText('Не удалось создать запись. Повторите попытку')
    expect(sessionStorage.length).toBe(1)

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }))
    fireEvent.click(screen.getByRole('button', { name: 'Назад' }))
    fireEvent.click(screen.getByRole('button', { name: /2 января/ }))

    expect(getMeetingTypeSlotsMock).toHaveBeenCalledTimes(2)
    expect(sessionStorage.length).toBe(1)
    fireEvent.click(await screen.findByRole('button', { name: '13:00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    expect(screen.getByLabelText(/Имя/)).toHaveProperty('value', 'Ада')
    expect(screen.getByLabelText(/Телефон/)).toHaveProperty(
      'value',
      '+79991234567',
    )
  })

  it('после явного редактирования отбрасывает сохранённый запрос и создаёт новый ключ', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock
      .mockRejectedValueOnce(new TypeError('network down'))
      .mockResolvedValueOnce(confirmation)
    render(<BookingPage meetingType={meetingType} />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    await screen.findByText('Не удалось создать запись. Повторите попытку')
    const firstKey = createBookingMock.mock.calls[0][0]

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }))
    fireEvent.change(screen.getByLabelText(/Имя/), {
      target: { value: 'Грейс Хоппер' },
    })
    expect(sessionStorage.length).toBe(0)
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    await screen.findByRole('heading', { name: 'Запись подтверждена' })
    expect(createBookingMock.mock.calls[1][0]).not.toBe(firstKey)
    expect(createBookingMock.mock.calls[1][1].guest.name).toBe('Грейс Хоппер')
  })

  it('после исчерпания retry 503 оставляет ручной повтор с тем же ключом', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    const unavailable = new OwnerApiError(
      503,
      'Хранилище временно недоступно. Повторите попытку',
      [],
      'TEMPORARY_UNAVAILABLE',
      0,
    )
    createBookingMock
      .mockRejectedValueOnce(unavailable)
      .mockRejectedValueOnce(unavailable)
      .mockResolvedValueOnce(confirmation)
    render(<BookingPage meetingType={meetingType} />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    expect(
      await screen.findByText(
        'Хранилище временно недоступно. Повторите через 0 сек.',
      ),
    ).toBeTruthy()
    expect(createBookingMock).toHaveBeenCalledTimes(2)
    expect(sessionStorage.length).toBe(1)
    const firstKey = createBookingMock.mock.calls[0][0]

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    await screen.findByRole('heading', { name: 'Запись подтверждена' })
    expect(createBookingMock).toHaveBeenCalledTimes(3)
    expect(createBookingMock.mock.calls[2][0]).toBe(firstKey)
  })

  it.each([500, 502])(
    'при неизвестном результате %s сохраняет ключ для повтора',
    async (status) => {
      getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
      createBookingMock
        .mockRejectedValueOnce(
          new OwnerApiError(
            status,
            'Не удалось выполнить запрос',
            [],
            status === 500 ? 'INTERNAL_ERROR' : undefined,
          ),
        )
        .mockResolvedValueOnce(confirmation)
      render(<BookingPage meetingType={meetingType} />)
      await openReview()

      fireEvent.click(
        screen.getByRole('button', { name: 'Подтвердить запись' }),
      )
      await screen.findByText('Не удалось выполнить запрос')
      expect(sessionStorage.length).toBe(1)
      const firstKey = createBookingMock.mock.calls[0][0]

      fireEvent.click(
        screen.getByRole('button', { name: 'Подтвердить запись' }),
      )
      await screen.findByRole('heading', { name: 'Запись подтверждена' })
      expect(createBookingMock.mock.calls[1][0]).toBe(firstKey)
    },
  )

  it('при 503 один раз автоматически повторяет после Retry-After с тем же ключом', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock
      .mockRejectedValueOnce(
        new OwnerApiError(
          503,
          'Хранилище временно недоступно. Повторите попытку',
          [],
          'TEMPORARY_UNAVAILABLE',
          0,
        ),
      )
      .mockResolvedValueOnce(confirmation)
    render(<BookingPage meetingType={meetingType} />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    expect(
      await screen.findByRole('heading', { name: 'Запись подтверждена' }),
    ).toBeTruthy()
    expect(createBookingMock).toHaveBeenCalledTimes(2)
    expect(createBookingMock.mock.calls[1][0]).toBe(
      createBookingMock.mock.calls[0][0],
    )
    expect(createBookingMock.mock.calls[1][1]).toEqual(
      createBookingMock.mock.calls[0][1],
    )
  })

  it('при 429 показывает Retry-After и повторяет вручную с тем же ключом', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock
      .mockRejectedValueOnce(
        new OwnerApiError(
          429,
          'Слишком много попыток записи. Повторите позже',
          [],
          'RATE_LIMITED',
          7,
        ),
      )
      .mockResolvedValueOnce(confirmation)
    render(<BookingPage meetingType={meetingType} />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    expect(
      await screen.findByText(
        'Слишком много попыток записи. Повторите через 7 сек.',
      ),
    ).toBeTruthy()
    expect(sessionStorage.length).toBe(1)
    const firstKey = createBookingMock.mock.calls[0][0]

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    await screen.findByRole('heading', { name: 'Запись подтверждена' })
    expect(createBookingMock.mock.calls[1][0]).toBe(firstKey)
  })

  it('сохраняет ключ и payload в sessionStorage при сетевом сбое и повторяет с тем же ключом', async () => {
    getMeetingTypeSlotsMock.mockResolvedValue(availableSlots)
    createBookingMock
      .mockRejectedValueOnce(new TypeError('network down'))
      .mockResolvedValueOnce(confirmation)
    render(<BookingPage meetingType={meetingType} />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))
    expect(
      await screen.findByText('Не удалось создать запись. Повторите попытку'),
    ).toBeTruthy()
    expect(sessionStorage.length).toBe(1)
    const firstKey = createBookingMock.mock.calls[0][0]
    const stored = sessionStorage.getItem(sessionStorage.key(0)!)
    expect(stored).toContain(firstKey)
    expect(stored).toContain('+79991234567')

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    expect(
      await screen.findByRole('heading', { name: 'Запись подтверждена' }),
    ).toBeTruthy()
    expect(createBookingMock).toHaveBeenCalledTimes(2)
    expect(createBookingMock.mock.calls[1][0]).toBe(firstKey)
    expect(createBookingMock.mock.calls[1][1]).toEqual(
      createBookingMock.mock.calls[0][1],
    )
    expect(sessionStorage.length).toBe(0)
  })
})
