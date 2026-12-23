import {
  cleanup,
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import OwnerBookingsPage from './OwnerBookingsPage'
import {
  getOwnerAvailability,
  getOwnerBookings,
  OwnerApiError,
  type Availability,
  type OwnerBooking,
} from './client'

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  getOwnerAvailability: vi.fn(),
  getOwnerBookings: vi.fn(),
}))

const getOwnerAvailabilityMock = vi.mocked(getOwnerAvailability)
const getOwnerBookingsMock = vi.mocked(getOwnerBookings)
const availability: Availability = {
  timeZone: 'Europe/Moscow',
  weeklyWorkingHours: [],
  unavailabilityPeriods: [],
}
const booking: OwnerBooking = {
  id: '00000000-0000-4000-8000-000000000101',
  meetingType: {
    id: '00000000-0000-4000-8000-000000000001',
    status: 'archived',
  },
  meetingTypeSnapshot: {
    name: 'Название при записи',
    description: 'Полное описание на момент записи',
    durationMinutes: 45,
  },
  guest: {
    name: 'Ада Лавлейс',
    phone: '+79991234567',
    email: 'ada@example.test',
    comment: 'Подготовить отчёт',
    topic: 'Обсудить план',
  },
  startAt: '2027-01-15T09:00:00.000Z',
  endAt: '2027-01-15T09:45:00.000Z',
  createdAt: '2027-01-01T09:00:00.000Z',
  status: 'confirmed',
}

beforeEach(() => {
  getOwnerAvailabilityMock.mockResolvedValue(availability)
  getOwnerBookingsMock.mockResolvedValue({ items: [booking], nextCursor: null })
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  window.history.replaceState({}, '', '/')
})

describe('Встречи владельца', () => {
  it('показывает карточку и раскрываемые детали в часовом поясе владельца', async () => {
    render(<OwnerBookingsPage />)

    expect(screen.getByText('Загрузка встреч…')).toBeTruthy()
    expect(await screen.findByText('Название при записи')).toBeTruthy()
    expect(getOwnerBookingsMock).toHaveBeenCalledWith('upcoming')
    expect(screen.getByText('Часовой пояс: Europe/Moscow')).toBeTruthy()
    expect(screen.getByText(/15 января 2027/)).toBeTruthy()
    expect(screen.getByText('12:00–12:45')).toBeTruthy()
    expect(screen.getByText('45 минут')).toBeTruthy()
    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()
    expect(screen.getByRole('link', { name: '+79991234567' })).toHaveProperty(
      'href',
      'tel:+79991234567',
    )
    expect(screen.getByText('Обсудить план')).toBeTruthy()

    fireEvent.click(screen.getByText('Детали встречи'))

    expect(screen.getByText('Полное описание на момент записи')).toBeTruthy()
    expect(
      screen.getByRole('link', { name: 'ada@example.test' }),
    ).toHaveProperty('href', 'mailto:ada@example.test')
    expect(screen.getByText('Подготовить отчёт')).toBeTruthy()
    expect(screen.getByText('Тип встречи архивирован')).toBeTruthy()
    expect(screen.queryByText(booking.id)).toBeNull()
    expect(screen.queryByText(booking.createdAt)).toBeNull()
    expect(screen.queryByText('confirmed')).toBeNull()
  })

  it('показывает карточку без заглушки темы, когда гость её не указал', async () => {
    getOwnerBookingsMock.mockResolvedValue({
      items: [{ ...booking, guest: { ...booking.guest, topic: null } }],
      nextCursor: null,
    })
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Название при записи')).toBeTruthy()
    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()
    expect(screen.queryByText(/Тема/)).toBeNull()
  })

  it('переключает upcoming/past и показывает отдельные пустые состояния', async () => {
    getOwnerBookingsMock.mockResolvedValue({ items: [], nextCursor: null })
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Нет предстоящих встреч')).toBeTruthy()
    expect(
      screen.getByRole('tab', { name: 'Предстоящие', selected: true }),
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'Прошедшие' }))

    expect(await screen.findByText('Нет прошедших встреч')).toBeTruthy()
    expect(getOwnerBookingsMock).toHaveBeenLastCalledWith('past')
    expect(screen.queryByText('Нет предстоящих встреч')).toBeNull()
  })

  it('показывает безопасную ошибку первой страницы и повторяет загрузку', async () => {
    getOwnerBookingsMock
      .mockRejectedValueOnce(new Error('SQL details must stay private'))
      .mockResolvedValueOnce({ items: [booking], nextCursor: null })
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Не удалось загрузить встречи')).toBeTruthy()
    expect(screen.queryByText(/SQL details/)).toBeNull()
    expect(screen.queryByText('Название при записи')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))

    expect(await screen.findByText('Название при записи')).toBeTruthy()
    expect(getOwnerBookingsMock).toHaveBeenCalledTimes(2)
  })

  it('догружает следующую страницу по курсору и сохраняет прежние карточки', async () => {
    const nextBooking = {
      ...booking,
      id: '00000000-0000-4000-8000-000000000102',
      guest: { ...booking.guest, name: 'Гость следующей страницы' },
    }
    getOwnerBookingsMock
      .mockResolvedValueOnce({ items: [booking], nextCursor: 'cursor-1' })
      .mockResolvedValueOnce({ items: [nextBooking], nextCursor: null })
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Ада Лавлейс')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }))

    expect(await screen.findByText('Гость следующей страницы')).toBeTruthy()
    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()
    expect(getOwnerBookingsMock).toHaveBeenLastCalledWith(
      'upcoming',
      'cursor-1',
    )
    expect(screen.queryByRole('button', { name: 'Показать ещё' })).toBeNull()
  })

  it('показывает видимый индикатор во время загрузки следующей страницы', async () => {
    let resolveNext!: (value: {
      items: OwnerBooking[]
      nextCursor: string | null
    }) => void
    getOwnerBookingsMock
      .mockResolvedValueOnce({ items: [booking], nextCursor: 'cursor-1' })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveNext = resolve
          }),
      )
    render(<OwnerBookingsPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Показать ещё' }))
    expect(
      screen.getByRole('progressbar', {
        name: 'Загрузка следующей страницы',
      }),
    ).toBeTruthy()
    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()

    await act(async () => {
      resolveNext({ items: [], nextCursor: null })
    })
  })

  it('сохраняет карточки при ошибке догрузки и повторяет тот же курсор', async () => {
    getOwnerBookingsMock
      .mockResolvedValueOnce({ items: [booking], nextCursor: 'cursor-1' })
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ items: [], nextCursor: null })
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Ада Лавлейс')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }))
    expect(screen.getByRole('button', { name: 'Показать ещё' })).toHaveProperty(
      'disabled',
      true,
    )

    expect(await screen.findByText('Не удалось загрузить встречи')).toBeTruthy()
    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))

    await waitFor(() =>
      expect(getOwnerBookingsMock).toHaveBeenLastCalledWith(
        'upcoming',
        'cursor-1',
      ),
    )
    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()
  })

  it('обновляет активную выборку с первой страницы, сохраняя карточки до ответа', async () => {
    const refreshedBooking = {
      ...booking,
      guest: { ...booking.guest, name: 'Обновлённый гость' },
    }
    getOwnerBookingsMock
      .mockResolvedValueOnce({ items: [booking], nextCursor: 'old-cursor' })
      .mockResolvedValueOnce({ items: [refreshedBooking], nextCursor: null })
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Ада Лавлейс')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Обновить' }))

    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()
    expect(await screen.findByText('Обновлённый гость')).toBeTruthy()
    expect(screen.queryByText('Ада Лавлейс')).toBeNull()
    expect(getOwnerBookingsMock).toHaveBeenLastCalledWith('upcoming')
  })

  it('сохраняет список при ошибке обновления и повторяет первую страницу', async () => {
    getOwnerBookingsMock
      .mockResolvedValueOnce({ items: [booking], nextCursor: 'old-cursor' })
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ items: [booking], nextCursor: null })
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Ада Лавлейс')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Обновить' }))

    expect(await screen.findByText('Не удалось загрузить встречи')).toBeTruthy()
    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))

    await waitFor(() =>
      expect(getOwnerBookingsMock).toHaveBeenLastCalledWith('upcoming'),
    )
    expect(screen.getByText('Ада Лавлейс')).toBeTruthy()
    expect(screen.queryByText('Не удалось загрузить встречи')).toBeNull()
  })

  it('перезагружает активную выборку при активации вкладки браузера', async () => {
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Ада Лавлейс')).toBeTruthy()
    expect(getOwnerBookingsMock).toHaveBeenCalledTimes(1)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await waitFor(() => expect(getOwnerBookingsMock).toHaveBeenCalledTimes(2))
    expect(getOwnerBookingsMock).toHaveBeenLastCalledWith('upcoming')
  })

  it('не смешивает ответы и курсоры независимых вкладок', async () => {
    const pastBooking = {
      ...booking,
      id: '00000000-0000-4000-8000-000000000103',
      guest: { ...booking.guest, name: 'Прошедший гость' },
    }
    const nextUpcomingBooking = {
      ...booking,
      id: '00000000-0000-4000-8000-000000000102',
      guest: { ...booking.guest, name: 'Следующий предстоящий гость' },
    }
    let resolveNext!: (value: {
      items: OwnerBooking[]
      nextCursor: string | null
    }) => void
    getOwnerBookingsMock.mockImplementation((view, cursor) => {
      if (view === 'upcoming' && !cursor) {
        return Promise.resolve({ items: [booking], nextCursor: 'upcoming-1' })
      }
      if (view === 'upcoming') {
        return new Promise((resolve) => {
          resolveNext = resolve
        })
      }
      return Promise.resolve({ items: [pastBooking], nextCursor: 'past-1' })
    })
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Ада Лавлейс')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Прошедшие' }))
    expect(await screen.findByText('Прошедший гость')).toBeTruthy()

    await act(async () => {
      resolveNext({ items: [nextUpcomingBooking], nextCursor: null })
      await Promise.resolve()
    })

    expect(screen.getByText('Прошедший гость')).toBeTruthy()
    expect(screen.queryByText('Следующий предстоящий гость')).toBeNull()
    expect(getOwnerBookingsMock).toHaveBeenCalledWith('past')
    expect(getOwnerBookingsMock).not.toHaveBeenCalledWith('past', 'upcoming-1')
  })

  it('игнорирует завершившуюся догрузку после ручного обновления', async () => {
    const refreshedBooking = {
      ...booking,
      id: '00000000-0000-4000-8000-000000000104',
      guest: { ...booking.guest, name: 'Гость обновлённой страницы' },
    }
    const staleBooking = {
      ...booking,
      id: '00000000-0000-4000-8000-000000000102',
      guest: { ...booking.guest, name: 'Устаревший следующий гость' },
    }
    let resolveNext!: (value: {
      items: OwnerBooking[]
      nextCursor: string | null
    }) => void
    getOwnerBookingsMock
      .mockResolvedValueOnce({ items: [booking], nextCursor: 'cursor-1' })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveNext = resolve
        }),
      )
      .mockResolvedValueOnce({ items: [refreshedBooking], nextCursor: null })
    render(<OwnerBookingsPage />)

    expect(await screen.findByText('Ада Лавлейс')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Показать ещё' }))
    fireEvent.click(screen.getByRole('button', { name: 'Обновить' }))
    expect(await screen.findByText('Гость обновлённой страницы')).toBeTruthy()

    await act(async () => {
      resolveNext({ items: [staleBooking], nextCursor: null })
      await Promise.resolve()
    })

    expect(screen.getByText('Гость обновлённой страницы')).toBeTruthy()
    expect(screen.queryByText('Устаревший следующий гость')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Показать ещё' })).toBeNull()
  })

  it('сообщает владельцу об истёкшей сессии без показа данных гостя', async () => {
    const onSessionExpired = vi.fn()
    getOwnerBookingsMock.mockRejectedValue(
      new OwnerApiError(401, 'Требуется вход владельца'),
    )
    render(<OwnerBookingsPage onSessionExpired={onSessionExpired} />)

    await waitFor(() => expect(onSessionExpired).toHaveBeenCalledOnce())
    expect(screen.queryByText('Ада Лавлейс')).toBeNull()
    expect(screen.queryByText('Не удалось загрузить встречи')).toBeNull()
  })
})
