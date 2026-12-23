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
  getMeetingTypes,
  getOwnerAvailability,
  getOwnerBookings,
  getOwnerSession,
  changeOwnerPassword,
  loginOwner,
  logoutOwner,
  OwnerApiError,
  type OwnerSession,
} from './client'

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  getMeetingTypes: vi.fn(),
  getOwnerAvailability: vi.fn(),
  getOwnerBookings: vi.fn(),
  getOwnerSession: vi.fn(),
  changeOwnerPassword: vi.fn(),
  loginOwner: vi.fn(),
  logoutOwner: vi.fn(),
}))

const getMeetingTypesMock = vi.mocked(getMeetingTypes)
const getOwnerAvailabilityMock = vi.mocked(getOwnerAvailability)
const getOwnerBookingsMock = vi.mocked(getOwnerBookings)
const getOwnerSessionMock = vi.mocked(getOwnerSession)
const changeOwnerPasswordMock = vi.mocked(changeOwnerPassword)
const loginOwnerMock = vi.mocked(loginOwner)
const logoutOwnerMock = vi.mocked(logoutOwner)
const session: OwnerSession = {
  login: 'owner',
  csrfToken: 'a'.repeat(64),
}

beforeEach(() => {
  getMeetingTypesMock.mockResolvedValue([])
  getOwnerAvailabilityMock.mockResolvedValue({
    timeZone: 'UTC',
    weeklyWorkingHours: [],
    unavailabilityPeriods: [],
  })
  getOwnerBookingsMock.mockResolvedValue({ items: [], nextCursor: null })
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.restoreAllMocks()
  window.history.replaceState({}, '', '/')
})

describe('Защищённый раздел владельца', () => {
  it('не показывает защищённое содержимое до ответа сервера', async () => {
    window.history.replaceState({}, '', '/owner')
    let resolveSession!: (value: OwnerSession) => void
    getOwnerSessionMock.mockImplementation(
      () =>
        new Promise<OwnerSession>((resolve) => {
          resolveSession = resolve
        }),
    )
    render(<App />)

    expect(screen.getByText('Проверка сессии…')).toBeTruthy()
    expect(screen.queryByText('Защищённый раздел владельца')).toBeNull()
    expect(getMeetingTypesMock).not.toHaveBeenCalled()
    expect(getOwnerBookingsMock).not.toHaveBeenCalled()

    await act(async () => {
      resolveSession(session)
    })

    expect(
      await screen.findByRole('heading', {
        name: 'Защищённый раздел владельца',
      }),
    ).toBeTruthy()
    expect(screen.getByText('Вошли как owner')).toBeTruthy()
    expect(await screen.findByText('Нет предстоящих встреч')).toBeTruthy()
    expect(getOwnerBookingsMock).toHaveBeenCalledWith('upcoming')
    expect(
      screen.getByRole('button', { name: 'Активные типы встреч' }),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Архив типов встреч' }),
    ).toBeTruthy()
  })

  it('очищает защищённое состояние при 401 и сохраняет локальный return URL', async () => {
    window.history.replaceState({}, '', '/owner/settings?tab=schedule')
    getOwnerSessionMock.mockRejectedValue(
      new OwnerApiError(401, 'Требуется вход владельца'),
    )
    render(<App />)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login')
    })
    expect(window.location.search).toBe(
      `?returnUrl=${encodeURIComponent('/owner/settings?tab=schedule')}&expired=1`,
    )
    expect(
      await screen.findByText('Сессия истекла. Войдите снова.'),
    ).toBeTruthy()
    expect(screen.queryByText('Защищённый раздел владельца')).toBeNull()
  })

  it('выходит с CSRF-токеном и очищает защищённое состояние', async () => {
    window.history.replaceState({}, '', '/owner')
    getOwnerSessionMock
      .mockResolvedValueOnce(session)
      .mockRejectedValueOnce(new OwnerApiError(401, 'Требуется вход'))
    logoutOwnerMock.mockResolvedValue()
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Выйти' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login')
    })
    expect(logoutOwnerMock).toHaveBeenCalledWith(session.csrfToken)
    expect(screen.queryByText('Защищённый раздел владельца')).toBeNull()
    expect(screen.queryByText('Вошли как owner')).toBeNull()
  })

  it('открывает редактор доступности через SDK после проверки сессии', async () => {
    window.history.replaceState({}, '', '/owner/availability')
    getOwnerSessionMock.mockResolvedValue(session)
    render(<App />)

    expect(
      await screen.findByRole('heading', { name: 'Настройки доступности' }),
    ).toBeTruthy()
    expect(getOwnerAvailabilityMock).toHaveBeenCalledOnce()
    expect(getMeetingTypesMock).not.toHaveBeenCalled()
  })

  it('не покидает редактор по кнопке браузера Назад при отказе в подтверждении', async () => {
    window.history.replaceState({}, '', '/')
    window.history.pushState({}, '', '/owner/availability')
    getOwnerSessionMock.mockResolvedValue(session)
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<App />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Добавить первый интервал' }),
    )

    window.history.back()

    await waitFor(() => expect(confirm).toHaveBeenCalled())
    expect(window.location.pathname).toBe('/owner/availability')
    expect(
      screen.getByRole('heading', { name: 'Настройки доступности' }),
    ).toBeTruthy()
    expect(getMeetingTypesMock).not.toHaveBeenCalled()
  })
})

describe('Смена пароля владельца', () => {
  it('блокирует форму, очищает пароли после успеха и продолжает работу с новым CSRF', async () => {
    window.history.replaceState({}, '', '/owner')
    getOwnerSessionMock
      .mockResolvedValueOnce(session)
      .mockRejectedValue(new OwnerApiError(401, 'Требуется вход'))
    let resolvePassword!: (value: { csrfToken: string }) => void
    changeOwnerPasswordMock.mockImplementation(
      () =>
        new Promise<{ csrfToken: string }>((resolve) => {
          resolvePassword = resolve
        }),
    )
    logoutOwnerMock.mockResolvedValue()
    render(<App />)

    const currentPassword = (await screen.findByLabelText(
      /^Текущий пароль/,
    )) as HTMLInputElement
    const newPassword = screen.getByLabelText(
      /^Новый пароль/,
    ) as HTMLInputElement
    fireEvent.change(currentPassword, { target: { value: 'old password' } })
    fireEvent.change(newPassword, { target: { value: 'new password 123' } })
    const submit = screen.getByRole('button', {
      name: 'Сменить пароль',
    }) as HTMLButtonElement
    fireEvent.click(submit)

    expect(submit.disabled).toBe(true)
    expect(currentPassword.disabled).toBe(true)
    expect(newPassword.disabled).toBe(true)
    expect(changeOwnerPasswordMock).toHaveBeenCalledWith(
      'old password',
      'new password 123',
      session.csrfToken,
    )

    const nextCsrfToken = 'b'.repeat(64)
    await act(async () => {
      resolvePassword({ csrfToken: nextCsrfToken })
    })

    expect(
      await screen.findByText('Пароль изменён. Другие сессии отозваны.'),
    ).toBeTruthy()
    expect(currentPassword.value).toBe('')
    expect(newPassword.value).toBe('')
    expect(submit.disabled).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: 'Выйти' }))
    await waitFor(() => {
      expect(logoutOwnerMock).toHaveBeenCalledWith(nextCsrfToken)
    })
  })

  it('сохраняет безопасное состояние формы при ошибке текущего пароля', async () => {
    window.history.replaceState({}, '', '/owner')
    getOwnerSessionMock.mockResolvedValue(session)
    changeOwnerPasswordMock.mockRejectedValue(
      new OwnerApiError(403, 'Неверный текущий пароль'),
    )
    render(<App />)

    const currentPassword = (await screen.findByLabelText(
      /^Текущий пароль/,
    )) as HTMLInputElement
    const newPassword = screen.getByLabelText(
      /^Новый пароль/,
    ) as HTMLInputElement
    fireEvent.change(currentPassword, { target: { value: 'wrong password' } })
    fireEvent.change(newPassword, { target: { value: 'new password 123' } })
    const submit = screen.getByRole('button', {
      name: 'Сменить пароль',
    }) as HTMLButtonElement
    fireEvent.click(submit)

    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Неверный текущий пароль',
    )
    expect(currentPassword.value).toBe('wrong password')
    expect(newPassword.value).toBe('new password 123')
    expect(currentPassword.disabled).toBe(false)
    expect(newPassword.disabled).toBe(false)
    expect(submit.disabled).toBe(false)
    expect(
      screen.getByRole('heading', { name: 'Защищённый раздел владельца' }),
    ).toBeTruthy()
    expect(logoutOwnerMock).not.toHaveBeenCalled()
  })
})

describe('Вход владельца', () => {
  it.each([
    ['/owner/settings?tab=schedule', '/owner/settings', '?tab=schedule'],
    ['https://attacker.example/steal', '/owner', ''],
  ])(
    'входит через SDK и безопасно применяет return URL %s',
    async (returnUrl, expectedPathname, expectedSearch) => {
      window.history.replaceState(
        {},
        '',
        `/login?returnUrl=${encodeURIComponent(returnUrl)}`,
      )
      getOwnerSessionMock
        .mockRejectedValueOnce(new OwnerApiError(401, 'Требуется вход'))
        .mockResolvedValue(session)
      loginOwnerMock.mockResolvedValue(session)
      render(<App />)

      fireEvent.change(await screen.findByLabelText(/^Логин/), {
        target: { value: 'owner' },
      })
      fireEvent.change(screen.getByLabelText(/^Пароль/), {
        target: { value: 'secret password' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Войти' }))

      await waitFor(() => {
        expect(window.location.pathname).toBe(expectedPathname)
      })
      expect(window.location.search).toBe(expectedSearch)
      expect(loginOwnerMock).toHaveBeenCalledWith('owner', 'secret password')
      expect(window.location.origin).toBe('http://localhost:3000')
    },
  )
})
