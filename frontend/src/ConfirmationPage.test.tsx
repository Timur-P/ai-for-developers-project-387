import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ConfirmationPage from './ConfirmationPage'
import { getConfirmation, OwnerApiError } from './client'
import type { PublicBooking } from './client'

vi.mock('./client', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./client')>()
  return { ...actual, getConfirmation: vi.fn() }
})

const getConfirmationMock = vi.mocked(getConfirmation)
const token = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8S9t0U1v'
const booking: PublicBooking = {
  meetingType: {
    name: 'Знакомство',
    description: 'Обсудим задачу.',
    durationMinutes: 30,
  },
  startAt: '2027-01-01T09:00:00.000Z',
  endAt: '2027-01-01T09:30:00.000Z',
  status: 'confirmed',
}

beforeEach(() => {
  const original = Intl.DateTimeFormat.prototype.resolvedOptions
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(
    function (this: Intl.DateTimeFormat) {
      return { ...original.call(this), timeZone: 'Europe/Moscow' }
    },
  )
})

afterEach(() => {
  cleanup()
  getConfirmationMock.mockReset()
  vi.restoreAllMocks()
})

describe('Read-only подтверждение записи', () => {
  it('загружает серверный снимок при открытии и повторном монтировании без приватных полей', async () => {
    getConfirmationMock.mockResolvedValue(booking)
    const first = render(<ConfirmationPage token={token} />)

    expect(screen.getByText('Загрузка подтверждения…')).toBeTruthy()
    expect(
      await screen.findByRole('heading', { name: 'Запись подтверждена' }),
    ).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Знакомство' })).toBeTruthy()
    expect(screen.getByText('Обсудим задачу.')).toBeTruthy()
    expect(screen.getByText('Дата: 1 января 2027 г.')).toBeTruthy()
    expect(screen.getByText('Начало: 12:00')).toBeTruthy()
    expect(screen.getByText('Окончание: 12:30')).toBeTruthy()
    expect(screen.getByText('Длительность: 30 минут')).toBeTruthy()
    expect(screen.getByText('Статус: подтверждена')).toBeTruthy()
    expect(
      screen.getByText('Часовой пояс устройства: Europe/Moscow'),
    ).toBeTruthy()
    expect(getConfirmationMock).toHaveBeenCalledWith(token)

    for (const privateValue of [
      '00000000-0000-4000-8000-000000000001',
      'Ада Лавлейс',
      '+79991234567',
      'ada@example.com',
      'Секретный комментарий',
      'idempotency',
    ]) {
      expect(first.container.innerHTML).not.toContain(privateValue)
    }

    first.unmount()
    render(<ConfirmationPage token={token} />)
    expect(
      await screen.findByRole('heading', { name: 'Запись подтверждена' }),
    ).toBeTruthy()
    expect(getConfirmationMock).toHaveBeenCalledTimes(2)
  })

  it('показывает безопасное состояние для неверного токена', async () => {
    getConfirmationMock.mockRejectedValue(
      new OwnerApiError(
        404,
        'Подтверждение записи не найдено',
        [],
        'CONFIRMATION_NOT_FOUND',
      ),
    )
    render(<ConfirmationPage token="wrong-token" />)

    expect(
      await screen.findByRole('heading', {
        name: 'Подтверждение не найдено',
      }),
    ).toBeTruthy()
    expect(
      screen.getByText('Ссылка недействительна или запись не существует'),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: 'В каталог' })).toHaveProperty(
      'href',
      'http://localhost:3000/',
    )
    expect(screen.queryByText('Знакомство')).toBeNull()
  })

  it('копирует абсолютную read-only ссылку и возвращает в каталог', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    const onBackToCatalog = vi.fn()
    getConfirmationMock.mockResolvedValue(booking)
    render(<ConfirmationPage token={token} onBackToCatalog={onBackToCatalog} />)

    fireEvent.click(
      await screen.findByRole('button', { name: 'Скопировать ссылку' }),
    )
    expect(writeText).toHaveBeenCalledWith(
      `http://localhost:3000/confirmation/${token}`,
    )
    expect(await screen.findByText('Ссылка скопирована')).toBeTruthy()

    fireEvent.click(screen.getByRole('link', { name: 'В каталог' }))
    expect(onBackToCatalog).toHaveBeenCalledOnce()
  })
})
