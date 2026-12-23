import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import {
  archiveOwnerMeetingType,
  createOwnerMeetingType,
  deleteOwnerMeetingType,
  getOwnerBookings,
  getOwnerMeetingType,
  getOwnerMeetingTypes,
  getOwnerSession,
  OwnerApiError,
  type OwnerSession,
  restoreOwnerMeetingType,
  updateOwnerMeetingType,
} from './client'
import type { OwnerMeetingType } from './meetingTypes'

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  archiveOwnerMeetingType: vi.fn(),
  createOwnerMeetingType: vi.fn(),
  deleteOwnerMeetingType: vi.fn(),
  getOwnerBookings: vi.fn(),
  getOwnerMeetingType: vi.fn(),
  getOwnerMeetingTypes: vi.fn(),
  getOwnerSession: vi.fn(),
  restoreOwnerMeetingType: vi.fn(),
  updateOwnerMeetingType: vi.fn(),
}))

const getOwnerMeetingTypesMock = vi.mocked(getOwnerMeetingTypes)
const archiveOwnerMeetingTypeMock = vi.mocked(archiveOwnerMeetingType)
const restoreOwnerMeetingTypeMock = vi.mocked(restoreOwnerMeetingType)
const getOwnerMeetingTypeMock = vi.mocked(getOwnerMeetingType)
const createOwnerMeetingTypeMock = vi.mocked(createOwnerMeetingType)
const deleteOwnerMeetingTypeMock = vi.mocked(deleteOwnerMeetingType)
const getOwnerBookingsMock = vi.mocked(getOwnerBookings)
const getOwnerSessionMock = vi.mocked(getOwnerSession)
const updateOwnerMeetingTypeMock = vi.mocked(updateOwnerMeetingType)
const session: OwnerSession = {
  login: 'owner',
  csrfToken: 'a'.repeat(64),
}
const activeType: OwnerMeetingType = {
  id: '00000000-0000-4000-8000-000000000001',
  name: 'Знакомство',
  description: 'Полное описание встречи для владельца.',
  durationMinutes: 30,
  status: 'active',
  createdAt: '2026-01-01T00:00:00.000Z',
}
const archivedType: OwnerMeetingType = {
  ...activeType,
  id: '00000000-0000-4000-8000-000000000002',
  name: 'Старый формат',
  status: 'archived',
}

beforeEach(() => {
  window.history.replaceState({}, '', '/owner/meeting-types')
  getOwnerSessionMock.mockResolvedValue(session)
  getOwnerMeetingTypesMock.mockResolvedValue([])
  getOwnerBookingsMock.mockResolvedValue({ items: [], nextCursor: null })
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  window.history.replaceState({}, '', '/')
})

describe('Каталог типов владельца', () => {
  it('показывает загрузку, карточки активных типов и отдельный архив с пустым состоянием', async () => {
    let resolveActive!: (types: OwnerMeetingType[]) => void
    getOwnerMeetingTypesMock.mockImplementationOnce(
      () =>
        new Promise<OwnerMeetingType[]>((resolve) => {
          resolveActive = resolve
        }),
    )
    render(<App />)

    expect(await screen.findByText('Загрузка типов встреч…')).toBeTruthy()
    expect(screen.queryByText(activeType.name)).toBeNull()

    await act(async () => {
      resolveActive([activeType])
    })

    expect(
      await screen.findByRole('heading', { name: activeType.name }),
    ).toBeTruthy()
    expect(screen.getByText(activeType.description)).toBeTruthy()
    expect(screen.getByText('30 минут')).toBeTruthy()
    expect(getOwnerMeetingTypesMock).toHaveBeenCalledWith('active')

    getOwnerMeetingTypesMock.mockResolvedValueOnce([])
    fireEvent.click(screen.getByRole('tab', { name: 'Архив' }))

    expect(await screen.findByText('Архив пуст')).toBeTruthy()
    expect(screen.queryByText(activeType.name)).toBeNull()
    expect(getOwnerMeetingTypesMock).toHaveBeenLastCalledWith('archived')
  })

  it('по кнопке «Назад» возвращается в кабинет владельца', async () => {
    render(<App />)

    expect(await screen.findByText('Нет активных типов встреч')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Назад' }))

    expect(window.location.pathname).toBe('/owner')
    expect(
      await screen.findByRole('heading', {
        name: 'Защищённый раздел владельца',
      }),
    ).toBeTruthy()
    expect(getOwnerBookingsMock).toHaveBeenCalledWith('upcoming')
  })

  it('показывает пустые активные типы и карточку архивного типа', async () => {
    getOwnerMeetingTypesMock
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([archivedType])
    render(<App />)

    expect(await screen.findByText('Нет активных типов встреч')).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Создать тип встречи' }),
    ).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'Архив' }))
    expect(
      await screen.findByRole('heading', { name: archivedType.name }),
    ).toBeTruthy()
  })

  it('открывает отдельную форму активного типа и загружает его серверные значения', async () => {
    getOwnerMeetingTypesMock.mockResolvedValueOnce([activeType])
    getOwnerMeetingTypeMock.mockResolvedValueOnce(activeType)
    render(<App />)

    fireEvent.click(
      await screen.findByRole('button', { name: 'Редактировать' }),
    )

    expect(window.location.pathname).toBe(
      `/owner/meeting-types/${activeType.id}/edit`,
    )
    expect(getOwnerMeetingTypeMock).toHaveBeenCalledWith(activeType.id)
    expect(
      await screen.findByRole('heading', {
        name: 'Редактирование типа встречи',
      }),
    ).toBeTruthy()
    expect(screen.getByLabelText(/^Название/)).toHaveProperty(
      'value',
      activeType.name,
    )
    expect(screen.getByLabelText(/^Описание/)).toHaveProperty(
      'value',
      activeType.description,
    )
    expect(screen.getByLabelText(/^Длительность/)).toHaveProperty('value', '30')
    expect(
      screen.getByText(
        'Изменения применяются только к новым бронированиям. Существующие встречи и их условия не изменятся.',
      ),
    ).toBeTruthy()
  })

  it('сохраняет через PATCH, блокирует кнопку и возвращается к свежему серверному списку', async () => {
    window.history.replaceState(
      {},
      '',
      `/owner/meeting-types/${activeType.id}/edit`,
    )
    getOwnerMeetingTypeMock.mockResolvedValueOnce(activeType)
    let resolveUpdate!: (meetingType: OwnerMeetingType) => void
    updateOwnerMeetingTypeMock.mockImplementationOnce(
      () =>
        new Promise<OwnerMeetingType>((resolve) => {
          resolveUpdate = resolve
        }),
    )
    render(<App />)

    fireEvent.change(await screen.findByLabelText(/^Название/), {
      target: { value: '  Новое название  ' },
    })
    fireEvent.change(screen.getByLabelText(/^Описание/), {
      target: { value: '  Новое описание  ' },
    })
    fireEvent.change(screen.getByLabelText(/^Длительность/), {
      target: { value: '45' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))

    expect(updateOwnerMeetingTypeMock).toHaveBeenCalledWith(
      activeType.id,
      {
        name: 'Новое название',
        description: 'Новое описание',
        durationMinutes: 45,
      },
      session.csrfToken,
    )
    expect(
      screen
        .getByRole('button', { name: 'Сохраняем…' })
        .hasAttribute('disabled'),
    ).toBe(true)

    const updated = {
      ...activeType,
      name: 'Название от сервера',
      description: 'Описание от сервера',
      durationMinutes: 45,
    }
    getOwnerMeetingTypesMock.mockResolvedValueOnce([updated])
    await act(async () => {
      resolveUpdate(updated)
    })

    expect(window.location.pathname).toBe('/owner/meeting-types')
    expect(
      await screen.findByRole('heading', { name: updated.name }),
    ).toBeTruthy()
    expect(screen.getByText(updated.description)).toBeTruthy()
    expect(getOwnerMeetingTypesMock).toHaveBeenLastCalledWith('active')
    expect(updateOwnerMeetingTypeMock).toHaveBeenCalledOnce()
    expect(screen.getByText('Изменения типа встречи сохранены')).toBeTruthy()
  })

  it('показывает ограничения полей редактирования и не отправляет невалидный PATCH', async () => {
    window.history.replaceState(
      {},
      '',
      `/owner/meeting-types/${activeType.id}/edit`,
    )
    getOwnerMeetingTypeMock.mockResolvedValueOnce(activeType)
    render(<App />)

    fireEvent.change(await screen.findByLabelText(/^Название/), {
      target: { value: '   ' },
    })
    fireEvent.change(screen.getByLabelText(/^Длительность/), {
      target: { value: '4.5' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))

    expect(
      await screen.findByText('Введите название длиной от 1 до 100 символов'),
    ).toBeTruthy()
    expect(
      screen.getByText('Введите целую длительность от 5 до 480 минут'),
    ).toBeTruthy()
    expect(updateOwnerMeetingTypeMock).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/^Название/)).toHaveProperty('value', '   ')
    expect(screen.getByLabelText(/^Длительность/)).toHaveProperty(
      'value',
      '4.5',
    )
  })

  it('показывает серверные ошибки полей редактирования и сохраняет черновик', async () => {
    window.history.replaceState(
      {},
      '',
      `/owner/meeting-types/${activeType.id}/edit`,
    )
    getOwnerMeetingTypeMock.mockResolvedValueOnce(activeType)
    updateOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(422, 'Проверьте поля формы', [
        { field: 'name', message: 'Название не принято сервером' },
      ]),
    )
    render(<App />)

    fireEvent.change(await screen.findByLabelText(/^Название/), {
      target: { value: 'Черновик' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))

    expect(await screen.findByText('Название не принято сервером')).toBeTruthy()
    expect(screen.getByLabelText(/^Название/)).toHaveProperty(
      'value',
      'Черновик',
    )
    expect(screen.getByLabelText(/^Описание/)).toHaveProperty(
      'value',
      activeType.description,
    )
    expect(screen.getByRole('alert').textContent).toBe('Проверьте поля формы')
  })

  it('при архивировании во время редактирования открывает свежий архивный список', async () => {
    window.history.replaceState(
      {},
      '',
      `/owner/meeting-types/${activeType.id}/edit`,
    )
    getOwnerMeetingTypeMock.mockResolvedValueOnce(activeType)
    updateOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(409, 'Архивный тип встречи нельзя редактировать'),
    )
    getOwnerMeetingTypesMock.mockResolvedValueOnce([archivedType])
    render(<App />)

    fireEvent.click(
      await screen.findByRole('button', { name: 'Сохранить изменения' }),
    )

    expect(
      await screen.findByRole('heading', { name: archivedType.name }),
    ).toBeTruthy()
    expect(window.location.pathname).toBe('/owner/meeting-types')
    expect(window.location.search).toBe('?status=archived')
    expect(getOwnerMeetingTypesMock).toHaveBeenLastCalledWith('archived')
    expect(screen.queryByRole('button', { name: 'Редактировать' })).toBeNull()
  })

  it('сохраняет черновик редактирования при сетевой ошибке и не повторяет PATCH автоматически', async () => {
    window.history.replaceState(
      {},
      '',
      `/owner/meeting-types/${activeType.id}/edit`,
    )
    getOwnerMeetingTypeMock.mockResolvedValueOnce(activeType)
    updateOwnerMeetingTypeMock.mockRejectedValueOnce(new Error('network down'))
    render(<App />)

    fireEvent.change(await screen.findByLabelText(/^Название/), {
      target: { value: 'Несохранённое название' },
    })
    fireEvent.change(screen.getByLabelText(/^Описание/), {
      target: { value: 'Несохранённое описание' },
    })
    fireEvent.change(screen.getByLabelText(/^Длительность/), {
      target: { value: '60' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))

    expect(
      await screen.findByText(
        'Не удалось сохранить изменения. Повторите попытку',
      ),
    ).toBeTruthy()
    expect(screen.getByLabelText(/^Название/)).toHaveProperty(
      'value',
      'Несохранённое название',
    )
    expect(screen.getByLabelText(/^Описание/)).toHaveProperty(
      'value',
      'Несохранённое описание',
    )
    expect(screen.getByLabelText(/^Длительность/)).toHaveProperty('value', '60')
    expect(
      screen
        .getByRole('button', { name: 'Сохранить изменения' })
        .hasAttribute('disabled'),
    ).toBe(false)
    expect(updateOwnerMeetingTypeMock).toHaveBeenCalledOnce()
    expect(window.location.pathname).toBe(
      `/owner/meeting-types/${activeType.id}/edit`,
    )
  })

  it('создаёт тип на отдельной странице и после 201 возвращается к свежему активному списку', async () => {
    getOwnerMeetingTypesMock.mockResolvedValueOnce([])
    let resolveCreation!: (meetingType: OwnerMeetingType) => void
    createOwnerMeetingTypeMock.mockImplementationOnce(
      () =>
        new Promise<OwnerMeetingType>((resolve) => {
          resolveCreation = resolve
        }),
    )
    render(<App />)

    fireEvent.click(
      await screen.findByRole('button', { name: 'Создать тип встречи' }),
    )
    expect(window.location.pathname).toBe('/owner/meeting-types/new')
    expect(
      screen.getByRole('heading', { name: 'Новый тип встречи' }),
    ).toBeTruthy()

    fireEvent.change(screen.getByLabelText(/^Название/), {
      target: { value: '  Знакомство  ' },
    })
    fireEvent.change(screen.getByLabelText(/^Описание/), {
      target: { value: '  Обсудим задачу.  ' },
    })
    fireEvent.change(screen.getByLabelText(/^Длительность/), {
      target: { value: '45' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать тип' }))

    expect(createOwnerMeetingTypeMock).toHaveBeenCalledWith(
      {
        name: 'Знакомство',
        description: 'Обсудим задачу.',
        durationMinutes: 45,
      },
      session.csrfToken,
    )
    expect(
      screen
        .getByRole('button', { name: 'Сохраняем…' })
        .hasAttribute('disabled'),
    ).toBe(true)

    getOwnerMeetingTypesMock.mockResolvedValueOnce([
      { ...activeType, name: 'Знакомство', durationMinutes: 45 },
    ])
    await act(async () => {
      resolveCreation({
        ...activeType,
        name: 'Знакомство',
        durationMinutes: 45,
      })
    })

    expect(window.location.pathname).toBe('/owner/meeting-types')
    expect(
      await screen.findByRole('heading', { name: 'Знакомство' }),
    ).toBeTruthy()
    expect(createOwnerMeetingTypeMock).toHaveBeenCalledOnce()
    expect(getOwnerMeetingTypesMock).toHaveBeenLastCalledWith('active')
    expect(screen.getByText('Тип встречи создан')).toBeTruthy()
  })

  it('показывает границы полей у формы и не отправляет невалидные значения', async () => {
    window.history.replaceState({}, '', '/owner/meeting-types/new')
    render(<App />)

    fireEvent.change(await screen.findByLabelText(/^Название/), {
      target: { value: '   ' },
    })
    fireEvent.change(screen.getByLabelText(/^Описание/), {
      target: { value: 'Описание' },
    })
    fireEvent.change(screen.getByLabelText(/^Длительность/), {
      target: { value: '4.5' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать тип' }))

    expect(
      await screen.findByText('Введите название длиной от 1 до 100 символов'),
    ).toBeTruthy()
    expect(
      screen.getByText('Введите целую длительность от 5 до 480 минут'),
    ).toBeTruthy()
    expect(createOwnerMeetingTypeMock).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/^Название/)).toHaveProperty('value', '   ')
    expect(screen.getByLabelText(/^Длительность/)).toHaveProperty(
      'value',
      '4.5',
    )
  })

  it('показывает серверные fieldErrors у полей и сохраняет форму', async () => {
    window.history.replaceState({}, '', '/owner/meeting-types/new')
    createOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(422, 'Проверьте поля формы', [
        { field: 'name', message: 'Название не принято сервером' },
      ]),
    )
    render(<App />)

    fireEvent.change(await screen.findByLabelText(/^Название/), {
      target: { value: 'Звонок' },
    })
    fireEvent.change(screen.getByLabelText(/^Описание/), {
      target: { value: 'Описание звонка' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать тип' }))

    expect(await screen.findByText('Название не принято сервером')).toBeTruthy()
    expect(screen.getByLabelText(/^Название/)).toHaveProperty('value', 'Звонок')
    expect(screen.getByLabelText(/^Описание/)).toHaveProperty(
      'value',
      'Описание звонка',
    )
    expect(createOwnerMeetingTypeMock).toHaveBeenCalledOnce()
  })

  it('сохраняет значения при неизвестном результате и не повторяет создание автоматически', async () => {
    window.history.replaceState({}, '', '/owner/meeting-types/new')
    createOwnerMeetingTypeMock.mockRejectedValueOnce(new Error('network down'))
    render(<App />)

    fireEvent.change(await screen.findByLabelText(/^Название/), {
      target: { value: 'Длинное знакомство' },
    })
    fireEvent.change(screen.getByLabelText(/^Описание/), {
      target: { value: 'Введённое описание должно сохраниться.' },
    })
    fireEvent.change(screen.getByLabelText(/^Длительность/), {
      target: { value: '60' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать тип' }))

    expect(
      await screen.findByText(
        'Не удалось создать тип встречи. Проверьте список перед повторной попыткой',
      ),
    ).toBeTruthy()
    expect(screen.getByLabelText(/^Название/)).toHaveProperty(
      'value',
      'Длинное знакомство',
    )
    expect(screen.getByLabelText(/^Описание/)).toHaveProperty(
      'value',
      'Введённое описание должно сохраниться.',
    )
    expect(screen.getByLabelText(/^Длительность/)).toHaveProperty('value', '60')
    expect(createOwnerMeetingTypeMock).toHaveBeenCalledOnce()
    expect(window.location.pathname).toBe('/owner/meeting-types/new')
    expect(
      screen
        .getByRole('button', { name: 'Создать тип' })
        .hasAttribute('disabled'),
    ).toBe(false)
  })
})

describe('Ошибки загрузки формы редактирования', () => {
  it('сообщает об отсутствии типа и обновляет список', async () => {
    window.history.replaceState(
      {},
      '',
      `/owner/meeting-types/${activeType.id}/edit`,
    )
    getOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(404, 'Тип встречи не найден'),
    )
    getOwnerMeetingTypesMock.mockResolvedValueOnce([])
    render(<App />)

    expect(await screen.findByText('Тип встречи не найден')).toBeTruthy()
    expect(window.location.pathname).toBe('/owner/meeting-types')
    expect(getOwnerMeetingTypesMock).toHaveBeenLastCalledWith('active')
  })
})

describe('Архивирование типа встречи', () => {
  it('объясняет последствия и только после ответа убирает карточку, блокируя лишь её действия', async () => {
    const otherType = {
      ...activeType,
      id: '00000000-0000-4000-8000-000000000003',
      name: 'Другой тип',
    }
    getOwnerMeetingTypesMock.mockResolvedValueOnce([activeType, otherType])
    let resolveArchive!: (meetingType: OwnerMeetingType) => void
    archiveOwnerMeetingTypeMock.mockImplementationOnce(
      () =>
        new Promise<OwnerMeetingType>((resolve) => {
          resolveArchive = resolve
        }),
    )
    render(<App />)

    const targetCard = (
      await screen.findByRole('heading', { name: activeType.name })
    ).closest('article') as HTMLElement
    const otherCard = screen
      .getByRole('heading', { name: otherType.name })
      .closest('article') as HTMLElement
    fireEvent.click(
      within(targetCard).getByRole('button', { name: 'Архивировать' }),
    )

    const dialog = screen.getByRole('dialog', {
      name: 'Архивирование типа встречи',
    })
    expect(
      within(dialog).getByText(
        'Тип исчезнет из гостевого каталога и станет недоступен для новых записей.',
      ),
    ).toBeTruthy()
    expect(
      within(dialog).getByText(
        'Существующие встречи и их условия не изменятся. Тип можно будет восстановить.',
      ),
    ).toBeTruthy()
    expect(archiveOwnerMeetingTypeMock).not.toHaveBeenCalled()

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Архивировать' }),
    )
    expect(archiveOwnerMeetingTypeMock).toHaveBeenCalledWith(
      activeType.id,
      session.csrfToken,
    )
    expect(targetCard.isConnected).toBe(true)
    expect(targetCard.textContent).toContain(activeType.name)
    expect(
      within(targetCard)
        .getByRole('button', { name: 'Редактировать', hidden: true })
        .hasAttribute('disabled'),
    ).toBe(true)
    expect(
      within(otherCard)
        .getByRole('button', { name: 'Редактировать', hidden: true })
        .hasAttribute('disabled'),
    ).toBe(false)
    expect(
      within(otherCard)
        .getByRole('button', { name: 'Архивировать', hidden: true })
        .hasAttribute('disabled'),
    ).toBe(false)

    await act(async () => {
      resolveArchive({ ...activeType, status: 'archived' })
    })

    expect(screen.queryByRole('heading', { name: activeType.name })).toBeNull()
    expect(
      await screen.findByRole('heading', { name: otherType.name }),
    ).toBeTruthy()
    expect(screen.getByText('Тип встречи архивирован')).toBeTruthy()
    expect(
      screen
        .getByRole('tab', { name: 'Активные' })
        .getAttribute('aria-selected'),
    ).toBe('true')
    expect(archiveOwnerMeetingTypeMock).toHaveBeenCalledOnce()
  })

  it('при сетевой ошибке сохраняет карточку и предлагает повторить из диалога', async () => {
    getOwnerMeetingTypesMock.mockResolvedValueOnce([activeType])
    archiveOwnerMeetingTypeMock.mockRejectedValueOnce(new Error('network down'))
    render(<App />)

    const card = (
      await screen.findByRole('heading', { name: activeType.name })
    ).closest('article') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'Архивировать' }))
    const dialog = screen.getByRole('dialog', {
      name: 'Архивирование типа встречи',
    })
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Архивировать' }),
    )

    expect(
      await within(dialog).findByText(
        'Не удалось архивировать тип встречи. Повторите попытку',
      ),
    ).toBeTruthy()
    expect(card.isConnected).toBe(true)
    expect(card.textContent).toContain(activeType.name)
    expect(within(dialog).queryByText('network down')).toBeNull()
    expect(
      within(dialog)
        .getByRole('button', { name: 'Архивировать' })
        .hasAttribute('disabled'),
    ).toBe(false)
    expect(archiveOwnerMeetingTypeMock).toHaveBeenCalledOnce()
  })
})

describe('Удаление типа встречи', () => {
  it('показывает последствия и только после успешного DELETE убирает карточку без смены вкладки', async () => {
    const otherType = {
      ...activeType,
      id: '00000000-0000-4000-8000-000000000004',
      name: 'Другой тип',
    }
    getOwnerMeetingTypesMock.mockResolvedValueOnce([activeType, otherType])
    let resolveDelete!: () => void
    deleteOwnerMeetingTypeMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve
        }),
    )
    render(<App />)

    const targetCard = (
      await screen.findByRole('heading', { name: activeType.name })
    ).closest('article') as HTMLElement
    const otherCard = screen
      .getByRole('heading', { name: otherType.name })
      .closest('article') as HTMLElement
    fireEvent.click(within(targetCard).getByRole('button', { name: 'Удалить' }))

    const dialog = screen.getByRole('dialog', {
      name: 'Удаление типа встречи',
    })
    expect(
      within(dialog).getByText('Удаление «Знакомство» необратимо.'),
    ).toBeTruthy()
    expect(
      within(dialog).getByText(
        'Старые ссылки на этот тип встречи перестанут работать.',
      ),
    ).toBeTruthy()
    expect(
      within(dialog).getByText(
        'Удалить можно только тип без бронирований. Использованный тип можно архивировать, сохранив историю встреч.',
      ),
    ).toBeTruthy()
    expect(deleteOwnerMeetingTypeMock).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByRole('button', { name: 'Удалить' }))
    expect(deleteOwnerMeetingTypeMock).toHaveBeenCalledWith(
      activeType.id,
      session.csrfToken,
    )
    expect(targetCard.isConnected).toBe(true)
    expect(
      within(targetCard)
        .getByRole('button', { name: 'Редактировать', hidden: true })
        .hasAttribute('disabled'),
    ).toBe(true)
    expect(
      within(otherCard)
        .getByRole('button', { name: 'Удалить', hidden: true })
        .hasAttribute('disabled'),
    ).toBe(false)

    await act(async () => {
      resolveDelete()
    })

    expect(screen.queryByRole('heading', { name: activeType.name })).toBeNull()
    expect(
      await screen.findByRole('heading', { name: otherType.name }),
    ).toBeTruthy()
    expect(screen.getByText('Тип встречи удалён')).toBeTruthy()
    expect(
      screen
        .getByRole('tab', { name: 'Активные', hidden: true })
        .getAttribute('aria-selected'),
    ).toBe('true')
    expect(deleteOwnerMeetingTypeMock).toHaveBeenCalledOnce()
  })

  it('при 409 сохраняет активный тип и предлагает отдельное архивирование через обычный диалог', async () => {
    getOwnerMeetingTypesMock.mockResolvedValueOnce([activeType])
    deleteOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(
        409,
        'Нельзя удалить тип встречи с бронированиями',
        [],
        'MEETING_TYPE_HAS_BOOKINGS',
      ),
    )
    archiveOwnerMeetingTypeMock.mockResolvedValueOnce({
      ...activeType,
      status: 'archived',
    })
    render(<App />)

    const card = (
      await screen.findByRole('heading', { name: activeType.name })
    ).closest('article') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'Удалить' }))
    const deleteDialog = screen.getByRole('dialog', {
      name: 'Удаление типа встречи',
    })
    fireEvent.click(
      within(deleteDialog).getByRole('button', { name: 'Удалить' }),
    )

    expect(
      await within(deleteDialog).findByText(
        'Нельзя удалить тип встречи: у него есть бронирования.',
      ),
    ).toBeTruthy()
    expect(
      within(deleteDialog).getByText(
        'Чтобы скрыть тип от новых записей, архивируйте его отдельно. История встреч сохранится.',
      ),
    ).toBeTruthy()
    expect(card.isConnected).toBe(true)
    expect(card.textContent).toContain(activeType.name)
    expect(archiveOwnerMeetingTypeMock).not.toHaveBeenCalled()
    expect(deleteOwnerMeetingTypeMock).toHaveBeenCalledOnce()

    fireEvent.click(
      within(deleteDialog).getByRole('button', { name: 'Архивировать' }),
    )
    const archiveDialog = screen.getByRole('dialog', {
      name: 'Архивирование типа встречи',
    })
    expect(archiveOwnerMeetingTypeMock).not.toHaveBeenCalled()
    expect(
      within(archiveDialog).getByText(
        'Существующие встречи и их условия не изменятся. Тип можно будет восстановить.',
      ),
    ).toBeTruthy()

    fireEvent.click(
      within(archiveDialog).getByRole('button', { name: 'Архивировать' }),
    )
    expect(archiveOwnerMeetingTypeMock).toHaveBeenCalledWith(
      activeType.id,
      session.csrfToken,
    )
    expect(await screen.findByText('Тип встречи архивирован')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: activeType.name })).toBeNull()
    expect(
      screen
        .getByRole('tab', { name: 'Активные', hidden: true })
        .getAttribute('aria-selected'),
    ).toBe('true')
  })

  it('при 409 оставляет архивный тип в архиве и не предлагает повторное архивирование', async () => {
    window.history.replaceState({}, '', '/owner/meeting-types?status=archived')
    getOwnerMeetingTypesMock.mockResolvedValueOnce([archivedType])
    deleteOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(
        409,
        'Нельзя удалить тип встречи с бронированиями',
        [],
        'MEETING_TYPE_HAS_BOOKINGS',
      ),
    )
    render(<App />)

    const card = (
      await screen.findByRole('heading', { name: archivedType.name })
    ).closest('article') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'Удалить' }))
    const dialog = screen.getByRole('dialog', {
      name: 'Удаление типа встречи',
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Удалить' }))

    expect(
      await within(dialog).findByText(
        'Нельзя удалить тип встречи: у него есть бронирования.',
      ),
    ).toBeTruthy()
    expect(
      within(dialog).getByText(
        'Тип останется в архиве вместе с историей встреч.',
      ),
    ).toBeTruthy()
    expect(
      within(dialog).queryByRole('button', { name: 'Архивировать' }),
    ).toBeNull()
    expect(archiveOwnerMeetingTypeMock).not.toHaveBeenCalled()
    expect(card.isConnected).toBe(true)
    expect(card.textContent).toContain(archivedType.name)

    fireEvent.click(within(dialog).getByRole('button', { name: 'Закрыть' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(
      screen.getByRole('heading', { name: archivedType.name }),
    ).toBeTruthy()
    expect(
      screen.getByRole('tab', { name: 'Архив' }).getAttribute('aria-selected'),
    ).toBe('true')
  })

  it('при MEETING_TYPE_NOT_FOUND закрывает диалог и обновляет список', async () => {
    getOwnerMeetingTypesMock
      .mockResolvedValueOnce([activeType])
      .mockResolvedValueOnce([])
    deleteOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(
        404,
        'Тип встречи не найден',
        [],
        'MEETING_TYPE_NOT_FOUND',
      ),
    )
    render(<App />)

    const card = (
      await screen.findByRole('heading', { name: activeType.name })
    ).closest('article') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'Удалить' }))
    const dialog = screen.getByRole('dialog', {
      name: 'Удаление типа встречи',
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Удалить' }))

    expect(await screen.findByText('Тип встречи уже удалён')).toBeTruthy()
    expect(await screen.findByText('Нет активных типов встреч')).toBeTruthy()
    expect(getOwnerMeetingTypesMock).toHaveBeenCalledTimes(2)
    expect(getOwnerMeetingTypesMock).toHaveBeenLastCalledWith('active')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('Восстановление типа встречи', () => {
  it('выполняется без диалога, после ответа убирает карточку из архива и не переключает вкладку', async () => {
    window.history.replaceState({}, '', '/owner/meeting-types?status=archived')
    const otherType = {
      ...archivedType,
      id: '00000000-0000-4000-8000-000000000003',
      name: 'Другой архивный тип',
    }
    getOwnerMeetingTypesMock.mockResolvedValueOnce([archivedType, otherType])
    let resolveRestore!: (meetingType: OwnerMeetingType) => void
    restoreOwnerMeetingTypeMock.mockImplementationOnce(
      () =>
        new Promise<OwnerMeetingType>((resolve) => {
          resolveRestore = resolve
        }),
    )
    render(<App />)

    const targetCard = (
      await screen.findByRole('heading', { name: archivedType.name })
    ).closest('article') as HTMLElement
    const otherCard = screen
      .getByRole('heading', { name: otherType.name })
      .closest('article') as HTMLElement
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(
      within(targetCard).getByRole('button', { name: 'Восстановить' }),
    )

    expect(restoreOwnerMeetingTypeMock).toHaveBeenCalledWith(
      archivedType.id,
      session.csrfToken,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(targetCard.isConnected).toBe(true)
    expect(
      within(targetCard)
        .getByRole('button', { name: 'Восстановление…' })
        .hasAttribute('disabled'),
    ).toBe(true)
    expect(
      within(otherCard)
        .getByRole('button', { name: 'Восстановить' })
        .hasAttribute('disabled'),
    ).toBe(false)

    await act(async () => {
      resolveRestore({ ...archivedType, status: 'active' })
    })

    expect(
      await screen.findByRole('heading', { name: otherType.name }),
    ).toBeTruthy()
    expect(
      screen.queryByRole('heading', { name: archivedType.name }),
    ).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(
      screen.getByText(
        'Тип встречи восстановлен и возвращён в гостевой каталог на прежнюю позицию.',
      ),
    ).toBeTruthy()
    expect(
      screen.getByRole('tab', { name: 'Архив' }).getAttribute('aria-selected'),
    ).toBe('true')
    expect(restoreOwnerMeetingTypeMock).toHaveBeenCalledOnce()
  })

  it('при ошибке сохраняет архивную карточку и безопасно предлагает повторить', async () => {
    window.history.replaceState({}, '', '/owner/meeting-types?status=archived')
    getOwnerMeetingTypesMock.mockResolvedValueOnce([archivedType])
    restoreOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(500, 'Внутренняя ошибка сервера'),
    )
    render(<App />)

    const card = (
      await screen.findByRole('heading', { name: archivedType.name })
    ).closest('article') as HTMLElement
    fireEvent.click(within(card).getByRole('button', { name: 'Восстановить' }))

    expect(
      await screen.findByText(
        'Не удалось восстановить тип встречи. Повторите попытку',
      ),
    ).toBeTruthy()
    expect(
      screen.getByRole('heading', { name: archivedType.name }),
    ).toBeTruthy()
    expect(
      within(card)
        .getByRole('button', { name: 'Восстановить' })
        .hasAttribute('disabled'),
    ).toBe(false)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.queryByText('Внутренняя ошибка сервера')).toBeNull()
    expect(restoreOwnerMeetingTypeMock).toHaveBeenCalledOnce()
  })
})

describe('Истечение сессии при управлении типами', () => {
  function mockExpiredLogin() {
    getOwnerSessionMock
      .mockResolvedValueOnce(session)
      .mockRejectedValue(new OwnerApiError(401, 'Требуется вход владельца'))
  }

  async function expectLoginWithExpiryMessage() {
    await waitFor(() => expect(window.location.pathname).toBe('/login'))
    expect(window.location.search).toContain('expired=1')
    expect(
      await screen.findByText('Сессия истекла. Войдите снова.'),
    ).toBeTruthy()
    expect(screen.queryByRole('heading', { name: 'Типы встреч' })).toBeNull()
  }

  it('обрабатывает 401 первой загрузки списка', async () => {
    mockExpiredLogin()
    getOwnerMeetingTypesMock.mockRejectedValueOnce(
      new OwnerApiError(401, 'Требуется вход владельца'),
    )
    render(<App />)

    await expectLoginWithExpiryMessage()
  })

  it('обрабатывает 401 архивирования', async () => {
    mockExpiredLogin()
    getOwnerMeetingTypesMock.mockResolvedValueOnce([activeType])
    archiveOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(401, 'Требуется вход владельца'),
    )
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Архивировать' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Архивировать' }),
    )

    await expectLoginWithExpiryMessage()
  })

  it('обрабатывает 401 восстановления', async () => {
    window.history.replaceState({}, '', '/owner/meeting-types?status=archived')
    mockExpiredLogin()
    getOwnerMeetingTypesMock.mockResolvedValueOnce([archivedType])
    restoreOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(401, 'Требуется вход владельца'),
    )
    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: 'Восстановить' }))

    await expectLoginWithExpiryMessage()
  })

  it('обрабатывает 401 создания', async () => {
    window.history.replaceState({}, '', '/owner/meeting-types/new')
    mockExpiredLogin()
    createOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(401, 'Требуется вход владельца'),
    )
    render(<App />)

    fireEvent.change(await screen.findByLabelText(/^Название/), {
      target: { value: 'Новый тип' },
    })
    fireEvent.change(screen.getByLabelText(/^Описание/), {
      target: { value: 'Описание' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Создать тип' }))

    await expectLoginWithExpiryMessage()
  })

  it('обрабатывает 401 загрузки и сохранения редактирования', async () => {
    window.history.replaceState(
      {},
      '',
      `/owner/meeting-types/${activeType.id}/edit`,
    )
    mockExpiredLogin()
    getOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(401, 'Требуется вход владельца'),
    )
    const firstRender = render(<App />)
    await expectLoginWithExpiryMessage()
    firstRender.unmount()

    window.history.replaceState(
      {},
      '',
      `/owner/meeting-types/${activeType.id}/edit`,
    )
    mockExpiredLogin()
    getOwnerMeetingTypeMock.mockResolvedValueOnce(activeType)
    updateOwnerMeetingTypeMock.mockRejectedValueOnce(
      new OwnerApiError(401, 'Требуется вход владельца'),
    )
    render(<App />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Сохранить изменения' }),
    )

    await expectLoginWithExpiryMessage()
  })
})
