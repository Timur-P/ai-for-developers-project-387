import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import {
  createBooking,
  getConfirmation,
  getMeetingType,
  getMeetingTypes,
  getMeetingTypeSlots,
  OwnerApiError,
} from './client'
import type { MeetingType } from './meetingTypes'

vi.mock('./client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./client')>()
  return {
    ...actual,
    createBooking: vi.fn(),
    getConfirmation: vi.fn(),
    getMeetingType: vi.fn(),
    getMeetingTypes: vi.fn(),
    getMeetingTypeSlots: vi.fn(),
  }
})

const getConfirmationMock = vi.mocked(getConfirmation)
const createBookingMock = vi.mocked(createBooking)

const getMeetingTypeMock = vi.mocked(getMeetingType)
const getMeetingTypeSlotsMock = vi.mocked(getMeetingTypeSlots)

const getMeetingTypesMock = vi.mocked(getMeetingTypes)
const firstMeetingTypeId = '00000000-0000-4000-8000-000000000001'
const catalog: MeetingType[] = [
  {
    id: firstMeetingTypeId,
    name: 'Знакомство',
    description: 'Обсудим вашу задачу и ответим на вопросы.',
    durationMinutes: 30,
    createdAt: '2026-01-01T10:00:00.000Z',
    hasAvailableSlots: true,
  },
]

beforeEach(() => {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(
    function (this: Intl.DateTimeFormat) {
      return { ...original.call(this), timeZone: 'Europe/Moscow' }
    },
  )
  getConfirmationMock.mockResolvedValue({
    meetingType: {
      name: 'Знакомство',
      description: 'Обсудим вашу задачу и ответим на вопросы.',
      durationMinutes: 30,
    },
    startAt: '2027-01-01T09:00:00.000Z',
    endAt: '2027-01-01T09:30:00.000Z',
    status: 'confirmed',
  })
  getMeetingTypesMock.mockResolvedValue(catalog)
  getMeetingTypeMock.mockResolvedValue(catalog[0])
  getMeetingTypeSlotsMock.mockResolvedValue({
    timeZone: 'UTC',
    window: {
      startAt: '2027-01-01T00:00:00.000Z',
      endAt: '2027-01-15T00:00:00.000Z',
    },
    days: [],
  })
})

afterEach(() => {
  cleanup()
  sessionStorage.clear()
  getConfirmationMock.mockReset()
  createBookingMock.mockReset()
  getMeetingTypesMock.mockReset()
  getMeetingTypeMock.mockReset()
  getMeetingTypeSlotsMock.mockReset()
  vi.restoreAllMocks()
  window.history.replaceState({}, '', '/')
})

describe('Гостевой каталог', () => {
  it('показывает загрузку и безопасную ошибку, повторяет запрос без потери страницы', async () => {
    window.history.replaceState({}, '', '/')
    let rejectInitial!: (reason: Error) => void
    let resolveRetry!: (types: MeetingType[]) => void
    getMeetingTypesMock
      .mockImplementationOnce(
        () =>
          new Promise<MeetingType[]>((_resolve, reject) => {
            rejectInitial = reject
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise<MeetingType[]>((resolve) => {
            resolveRetry = resolve
          }),
      )
    render(<App />)

    expect(screen.getByText('Загрузка типов встреч…')).toBeTruthy()
    expect(screen.queryByText('Сейчас нет доступных типов встреч')).toBeNull()

    await act(async () => {
      rejectInitial(new Error('SQL details and stack trace must stay private'))
    })

    expect(
      await screen.findByText('Не удалось загрузить типы встреч'),
    ).toBeTruthy()
    expect(screen.queryByText(/SQL details/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))

    expect(screen.getByText('Загрузка типов встреч…')).toBeTruthy()
    expect(window.location.pathname).toBe('/')
    expect(window.location.search).toBe('')

    await act(async () => {
      resolveRetry(catalog)
    })

    expect(
      await screen.findByRole('heading', { name: 'Календарь звонков' }),
    ).toBeTruthy()
    expect(getMeetingTypesMock).toHaveBeenCalledTimes(2)
    expect(window.location.pathname).toBe('/')
    expect(window.location.search).toBe('')
  })

  it('показывает пустое состояние по ответу SDK-адаптера', async () => {
    getMeetingTypesMock.mockResolvedValue([])
    render(<App />)

    expect(
      await screen.findByText('Сейчас нет доступных типов встреч'),
    ).toBeTruthy()
    expect(getMeetingTypesMock).toHaveBeenCalledOnce()
  })
})

describe('Переход к записи', () => {
  it('открывает шаг «Время» через публичный GET выбранного типа', async () => {
    render(<App />)

    fireEvent.click(
      await screen.findByRole('button', { name: 'Выбрать время' }),
    )

    expect(
      await screen.findByRole('heading', { name: 'Запись: Знакомство' }),
    ).toBeTruthy()
    expect(
      await screen.findByText('На ближайшие 14 дней свободного времени нет'),
    ).toBeTruthy()
    expect(getMeetingTypeMock).toHaveBeenCalledWith(firstMeetingTypeId)
    expect(window.location.pathname).toBe('/booking')
    expect(window.location.search).toBe(`?type=${firstMeetingTypeId}`)
  })

  it('загружает активный тип по прямой ссылке независимо от каталога', async () => {
    window.history.replaceState({}, '', `/booking?type=${firstMeetingTypeId}`)
    getMeetingTypesMock.mockResolvedValue([])
    render(<App />)

    expect(
      await screen.findByRole('heading', { name: 'Запись: Знакомство' }),
    ).toBeTruthy()
    expect(getMeetingTypeMock).toHaveBeenCalledWith(firstMeetingTypeId)
    expect(getMeetingTypesMock).not.toHaveBeenCalled()
  })

  it('возвращает на главную при переходе назад в браузере', async () => {
    render(<App />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Выбрать время' }),
    )

    window.history.back()

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Календарь звонков' }),
      ).toBeTruthy()
    })
    expect(window.location.pathname).toBe('/')
  })
})

describe('Восстановление гостевого приложения', () => {
  beforeEach(() => {
    getMeetingTypeSlotsMock.mockResolvedValue({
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
          ],
        },
      ],
    })
  })

  async function openReview() {
    fireEvent.click(
      await screen.findByRole('button', { name: 'Выбрать время' }),
    )
    fireEvent.click(await screen.findByRole('button', { name: '12:00' }))
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
    fireEvent.change(screen.getByLabelText(/Имя/), {
      target: { value: 'Ада' },
    })
    fireEvent.change(screen.getByLabelText(/Телефон/), {
      target: { value: '+79991234567' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Далее' }))
  }

  it('после архивирования типа показывает объяснение в обновлённом каталоге', async () => {
    createBookingMock.mockRejectedValue(
      new OwnerApiError(
        409,
        'Этот тип встречи больше недоступен для записи',
        [],
        'MEETING_TYPE_UNAVAILABLE',
      ),
    )
    render(<App />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    expect(
      await screen.findByText(
        'Этот тип встречи больше недоступен для записи. Выберите другой тип',
      ),
    ).toBeTruthy()
    expect(
      screen.getByRole('heading', { name: 'Календарь звонков' }),
    ).toBeTruthy()
    await waitFor(() => expect(getMeetingTypesMock).toHaveBeenCalledTimes(2))
  })

  it('после конфликта принудительно обновляет и каталог, и слоты', async () => {
    createBookingMock.mockRejectedValue(
      new OwnerApiError(
        409,
        'Выбранное время больше недоступно. Выберите другое',
        [],
        'SLOT_CONFLICT',
      ),
    )
    render(<App />)
    await openReview()

    fireEvent.click(screen.getByRole('button', { name: 'Подтвердить запись' }))

    expect(
      await screen.findByText(
        'Выбранное время больше недоступно. Выберите другое',
      ),
    ).toBeTruthy()
    await waitFor(() => expect(getMeetingTypesMock).toHaveBeenCalledTimes(2))
    expect(getMeetingTypeSlotsMock).toHaveBeenCalledTimes(2)
  })
})

describe('Прямая ссылка подтверждения', () => {
  it('загружает запись после открытия страницы без обращения к каталогу', async () => {
    const token = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v'
    window.history.replaceState({}, '', `/confirmation/${token}`)
    getMeetingTypesMock.mockResolvedValue([])
    render(<App />)

    expect(
      await screen.findByRole('heading', { name: 'Запись подтверждена' }),
    ).toBeTruthy()
    expect(screen.getByText('Начало: 12:00')).toBeTruthy()
    expect(screen.getByText('Окончание: 12:30')).toBeTruthy()
    expect(getConfirmationMock).toHaveBeenCalledWith(token)
    expect(getMeetingTypesMock).not.toHaveBeenCalled()
  })
})
