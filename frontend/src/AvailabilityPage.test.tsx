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
import AvailabilityPage from './AvailabilityPage'
import { navigate } from './navigation'
import {
  getOwnerAvailability,
  replaceOwnerAvailability,
  OwnerApiError,
  type Availability,
} from './client'

vi.mock('./client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./client')>()),
  getOwnerAvailability: vi.fn(),
  replaceOwnerAvailability: vi.fn(),
}))

const getOwnerAvailabilityMock = vi.mocked(getOwnerAvailability)
const replaceOwnerAvailabilityMock = vi.mocked(replaceOwnerAvailability)
const csrfToken = 'a'.repeat(64)
const emptyAvailability: Availability = {
  timeZone: 'UTC',
  weeklyWorkingHours: [],
  unavailabilityPeriods: [],
}

interface PeriodValues {
  startDate: string
  startTime: string
  endDate: string
  endTime: string
}

async function addPeriod(values: PeriodValues) {
  fireEvent.click(
    await screen.findByRole('button', {
      name: 'Добавить период недоступности',
    }),
  )
  const groups = screen.getAllByRole('group', {
    name: /Период недоступности \d+/,
  })
  const period = groups[groups.length - 1]
  const fields = [
    ['Дата начала', values.startDate],
    ['Время начала', values.startTime],
    ['Дата окончания', values.endDate],
    ['Время окончания', values.endTime],
  ] as const
  for (const [label, value] of fields) {
    fireEvent.change(within(period).getByLabelText(label), {
      target: { value },
    })
  }
  return period
}

async function selectTimeZone(timeZone: string) {
  const input = await screen.findByLabelText('Часовой пояс IANA')
  fireEvent.mouseDown(input)
  fireEvent.click(await screen.findByRole('option', { name: timeZone }))
}

function selectOffset(period: HTMLElement, label: string, offset: string) {
  fireEvent.mouseDown(within(period).getByRole('combobox', { name: label }))
  fireEvent.click(screen.getByRole('option', { name: offset }))
}

beforeEach(() => {
  getOwnerAvailabilityMock.mockResolvedValue(emptyAvailability)
})

afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.restoreAllMocks()
  window.history.replaceState({}, '', '/')
})

describe('Настройки доступности', () => {
  it('загружает пустой черновик и показывает дни с понедельника по воскресенье', async () => {
    render(<AvailabilityPage csrfToken={csrfToken} />)

    expect(
      await screen.findByRole('heading', { name: 'Настройки доступности' }),
    ).toBeTruthy()
    expect(
      screen.getByText(
        'Рабочее расписание не настроено. Гостям пока недоступно время для записи',
      ),
    ).toBeTruthy()
    expect(
      screen.getByRole('combobox', { name: 'Часовой пояс IANA' }),
    ).toHaveProperty('value', 'UTC')
    const days = screen
      .getAllByRole('heading', { level: 3 })
      .map((day) => day.textContent)
    expect(days).toEqual([
      'Понедельник',
      'Вторник',
      'Среда',
      'Четверг',
      'Пятница',
      'Суббота',
      'Воскресенье',
    ])
    expect(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    ).toHaveProperty('disabled', true)
  })

  it('редактирует общий черновик с 00:00, отдельным 24:00 и несколькими строками', async () => {
    getOwnerAvailabilityMock.mockResolvedValue({
      timeZone: 'Europe/Moscow',
      weeklyWorkingHours: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          weekday: 1,
          startMinute: 540,
          endMinute: 780,
        },
      ],
      unavailabilityPeriods: [],
    })
    render(<AvailabilityPage csrfToken={csrfToken} />)

    const start = await screen.findByLabelText('Начало')
    expect(start).toHaveProperty('value', '09:00')
    expect(screen.getByLabelText('Окончание')).toHaveProperty('value', '13:00')
    fireEvent.change(start, { target: { value: '00:00' } })
    fireEvent.click(screen.getByLabelText('До конца суток (24:00)'))
    fireEvent.click(
      screen.getByRole('button', { name: 'Добавить интервал: Вторник' }),
    )

    expect(start).toHaveProperty('value', '00:00')
    const monday = screen.getByRole('group', {
      name: 'Понедельник, интервал 1',
    })
    expect(within(monday).getByLabelText('Окончание')).toHaveProperty(
      'disabled',
      true,
    )
    const tuesday = screen.getByRole('group', {
      name: 'Вторник, интервал 1',
    })
    expect(within(tuesday).getByLabelText('Начало')).toHaveProperty(
      'value',
      '09:00',
    )
    expect(within(tuesday).getByLabelText('Окончание')).toHaveProperty(
      'value',
      '17:00',
    )
    expect(
      screen.getByRole('button', { name: 'Сохранить изменения' }),
    ).toHaveProperty('disabled', false)
    expect(screen.getByText('Есть несохранённые изменения')).toBeTruthy()
  })

  it('подтверждает предупреждение и отправляет один полный PUT без клиентских ID', async () => {
    const saved: Availability = {
      timeZone: 'Europe/Moscow',
      weeklyWorkingHours: [
        {
          id: '00000000-0000-4000-8000-000000000010',
          weekday: 1,
          startMinute: 0,
          endMinute: 1440,
        },
      ],
      unavailabilityPeriods: [],
    }
    replaceOwnerAvailabilityMock.mockResolvedValue(saved)
    render(<AvailabilityPage csrfToken={csrfToken} />)

    fireEvent.click(
      await screen.findByRole('button', { name: 'Добавить первый интервал' }),
    )
    fireEvent.change(screen.getByLabelText('Начало'), {
      target: { value: '00:00' },
    })
    fireEvent.click(screen.getByLabelText('До конца суток (24:00)'))
    const timeZone = screen.getByRole('combobox', {
      name: 'Часовой пояс IANA',
    })
    fireEvent.mouseDown(timeZone)
    fireEvent.click(
      await screen.findByRole('option', { name: 'Europe/Moscow' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))

    expect(
      await screen.findByRole('dialog', {
        name: 'Сохранить настройки доступности?',
      }),
    ).toBeTruthy()
    expect(
      within(screen.getByRole('dialog')).getByText(
        /Существующие встречи не будут отменены или перенесены/,
      ),
    ).toBeTruthy()
    expect(replaceOwnerAvailabilityMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))

    await waitFor(() => {
      expect(replaceOwnerAvailabilityMock).toHaveBeenCalledWith(csrfToken, {
        timeZone: 'Europe/Moscow',
        weeklyWorkingHours: [{ weekday: 1, startMinute: 0, endMinute: 1440 }],
        unavailabilityPeriods: [],
      })
    })
    expect(
      await screen.findByText('Настройки доступности сохранены'),
    ).toBeTruthy()
    expect(
      await screen.findByRole('button', { name: 'Сохранить изменения' }),
    ).toHaveProperty('disabled', true)
    expect(screen.getByText('Все изменения сохранены')).toBeTruthy()
    expect(
      screen.getByRole('button', { name: 'Проверить предстоящие встречи' }),
    ).toBeTruthy()
    fireEvent.click(
      screen.getByRole('button', { name: 'Проверить предстоящие встречи' }),
    )
    expect(window.location.pathname).toBe('/owner')
    expect(window.location.search).toBe('?view=upcoming')
  })

  it('показывает пересечения у строк и разрешает соседние интервалы', async () => {
    getOwnerAvailabilityMock.mockResolvedValue({
      timeZone: 'UTC',
      weeklyWorkingHours: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          weekday: 1,
          startMinute: 540,
          endMinute: 720,
        },
        {
          id: '00000000-0000-4000-8000-000000000002',
          weekday: 1,
          startMinute: 660,
          endMinute: 900,
        },
      ],
      unavailabilityPeriods: [],
    })
    render(<AvailabilityPage csrfToken={csrfToken} />)

    const save = await screen.findByRole('button', {
      name: 'Сохранить изменения',
    })
    fireEvent.change(screen.getAllByLabelText('Начало')[1], {
      target: { value: '10:30' },
    })
    fireEvent.click(save)

    expect(
      screen.getAllByText(
        'Рабочие интервалы одного дня не должны пересекаться',
      ),
    ).toHaveLength(2)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(replaceOwnerAvailabilityMock).not.toHaveBeenCalled()

    const secondRow = screen.getByRole('group', {
      name: 'Понедельник, интервал 2',
    })
    fireEvent.change(within(secondRow).getByLabelText('Начало'), {
      target: { value: '12:00' },
    })
    fireEvent.click(save)

    expect(
      await screen.findByRole('dialog', {
        name: 'Сохранить настройки доступности?',
      }),
    ).toBeTruthy()
    expect(replaceOwnerAvailabilityMock).not.toHaveBeenCalled()
  })

  it('защищает закрытие и внутренний уход при несохранённом черновике', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<AvailabilityPage csrfToken={csrfToken} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Добавить первый интервал' }),
    )

    const beforeUnload = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(beforeUnload)
    expect(beforeUnload.defaultPrevented).toBe(true)

    navigate('/owner')
    expect(confirm).toHaveBeenCalledWith(
      'Есть несохранённые изменения. Покинуть страницу?',
    )
    expect(window.location.pathname).toBe('/')

    confirm.mockReturnValue(true)
    navigate('/owner')
    expect(window.location.pathname).toBe('/owner')
  })

  it('повторяет ошибочную загрузку, не подменяя её пустым расписанием', async () => {
    getOwnerAvailabilityMock
      .mockRejectedValueOnce(new Error('network failure'))
      .mockResolvedValueOnce(emptyAvailability)
    render(<AvailabilityPage csrfToken={csrfToken} />)

    expect(
      await screen.findByText('Не удалось загрузить настройки доступности'),
    ).toBeTruthy()
    expect(screen.queryByText(/Рабочее расписание не настроено/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Повторить' }))

    expect(
      await screen.findByRole('heading', { name: 'Настройки доступности' }),
    ).toBeTruthy()
    expect(getOwnerAvailabilityMock).toHaveBeenCalledTimes(2)
  })

  it('сопоставляет серверные ошибки строкам и сохраняет черновик', async () => {
    getOwnerAvailabilityMock.mockResolvedValue({
      timeZone: 'UTC',
      weeklyWorkingHours: [
        {
          id: '00000000-0000-4000-8000-000000000001',
          weekday: 1,
          startMinute: 540,
          endMinute: 1020,
        },
      ],
      unavailabilityPeriods: [],
    })
    replaceOwnerAvailabilityMock.mockRejectedValue(
      new OwnerApiError(422, 'Проверьте настройки доступности', [
        {
          field: 'weeklyWorkingHours.0',
          message: 'Сервер обнаружил пересечение',
        },
      ]),
    )
    render(<AvailabilityPage csrfToken={csrfToken} />)

    const start = await screen.findByLabelText('Начало')
    fireEvent.change(start, { target: { value: '10:00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить' }))

    expect(await screen.findByText('Сервер обнаружил пересечение')).toBeTruthy()
    expect(start).toHaveProperty('value', '10:00')
    expect(screen.getByText('Есть несохранённые изменения')).toBeTruthy()
    expect(screen.getByText('Проверьте настройки доступности')).toBeTruthy()
  })

  it('блокирует весь редактор до завершения сохранения', async () => {
    let resolveSave!: (value: Availability) => void
    replaceOwnerAvailabilityMock.mockImplementation(
      () =>
        new Promise<Availability>((resolve) => {
          resolveSave = resolve
        }),
    )
    render(<AvailabilityPage csrfToken={csrfToken} />)

    fireEvent.click(
      await screen.findByRole('button', { name: 'Добавить первый интервал' }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    expect(
      await screen.findByRole('button', { name: 'Сохраняем…' }),
    ).toHaveProperty('disabled', true)
    expect(screen.getByLabelText('Начало')).toHaveProperty('disabled', true)
    expect(
      screen.getByRole('combobox', { name: 'Часовой пояс IANA' }),
    ).toHaveProperty('disabled', true)
    expect(
      screen.getByRole('button', { name: 'Добавить интервал: Понедельник' }),
    ).toHaveProperty('disabled', true)

    await act(async () => {
      resolveSave({
        timeZone: 'UTC',
        weeklyWorkingHours: [
          {
            id: '00000000-0000-4000-8000-000000000010',
            weekday: 1,
            startMinute: 540,
            endMinute: 1020,
          },
        ],
        unavailabilityPeriods: [],
      })
    })
    expect(
      await screen.findByText('Настройки доступности сохранены'),
    ).toBeTruthy()
  })

  it('сохраняет введённые значения при сетевом сбое сохранения', async () => {
    replaceOwnerAvailabilityMock.mockRejectedValue(new Error('offline'))
    render(<AvailabilityPage csrfToken={csrfToken} />)
    fireEvent.click(
      await screen.findByRole('button', { name: 'Добавить первый интервал' }),
    )
    const start = screen.getByLabelText('Начало')
    fireEvent.change(start, { target: { value: '08:30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить' }))

    expect(
      await screen.findByText(
        'Не удалось сохранить настройки. Повторите попытку',
      ),
    ).toBeTruthy()
    expect(start).toHaveProperty('value', '08:30')
    expect(screen.getByText('Есть несохранённые изменения')).toBeTruthy()
    expect(
      await screen.findByRole('button', { name: 'Сохранить изменения' }),
    ).toHaveProperty('disabled', false)
  })

  it('добавляет локальный период и отправляет его UTC-границы без клиентского ключа', async () => {
    getOwnerAvailabilityMock.mockResolvedValue({
      ...emptyAvailability,
      timeZone: 'Europe/Moscow',
    })
    replaceOwnerAvailabilityMock.mockResolvedValue({
      timeZone: 'Europe/Moscow',
      weeklyWorkingHours: [],
      unavailabilityPeriods: [
        {
          id: '00000000-0000-4000-8000-000000000020',
          startAt: '2027-01-15T06:30:00.000Z',
          endAt: '2027-01-15T08:00:00.000Z',
        },
      ],
    })
    render(<AvailabilityPage csrfToken={csrfToken} />)

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Добавить период недоступности',
      }),
    )
    const period = screen.getByRole('group', {
      name: 'Период недоступности 1',
    })
    fireEvent.change(within(period).getByLabelText('Дата начала'), {
      target: { value: '2027-01-15' },
    })
    fireEvent.change(within(period).getByLabelText('Время начала'), {
      target: { value: '09:30' },
    })
    fireEvent.change(within(period).getByLabelText('Дата окончания'), {
      target: { value: '2027-01-15' },
    })
    fireEvent.change(within(period).getByLabelText('Время окончания'), {
      target: { value: '11:00' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить' }))

    await waitFor(() => {
      expect(replaceOwnerAvailabilityMock).toHaveBeenCalledWith(csrfToken, {
        timeZone: 'Europe/Moscow',
        weeklyWorkingHours: [],
        unavailabilityPeriods: [
          {
            startAt: '2027-01-15T06:30:00.000Z',
            endAt: '2027-01-15T08:00:00.000Z',
          },
        ],
      })
    })
    expect(
      await screen.findByText('Настройки доступности сохранены'),
    ).toBeTruthy()
  })

  it.each([
    {
      name: 'часовой DST-переход вперёд',
      timeZone: 'America/New_York',
      values: {
        startDate: '2027-03-14',
        startTime: '02:30',
        endDate: '2027-03-14',
        endTime: '03:30',
      },
    },
    {
      name: '30-минутный переход Lord Howe',
      timeZone: 'Australia/Lord_Howe',
      values: {
        startDate: '2027-10-03',
        startTime: '02:15',
        endDate: '2027-10-03',
        endTime: '03:00',
      },
    },
  ])(
    'показывает ошибку несуществующей границы: $name',
    async ({ timeZone, values }) => {
      getOwnerAvailabilityMock.mockResolvedValue({
        ...emptyAvailability,
        timeZone,
      })
      render(<AvailabilityPage csrfToken={csrfToken} />)
      const period = await addPeriod(values)

      fireEvent.click(
        screen.getByRole('button', { name: 'Сохранить изменения' }),
      )

      expect(
        await within(period).findByText(
          'Это локальное время не существует в выбранной зоне',
        ),
      ).toBeTruthy()
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(replaceOwnerAvailabilityMock).not.toHaveBeenCalled()
      expect(within(period).getByLabelText('Время начала')).toHaveProperty(
        'value',
        values.startTime,
      )
    },
  )

  it('требует явные смещения обеих повторённых границ и отправляет выбранные UTC', async () => {
    getOwnerAvailabilityMock.mockResolvedValue({
      ...emptyAvailability,
      timeZone: 'America/New_York',
    })
    replaceOwnerAvailabilityMock.mockResolvedValue({
      timeZone: 'America/New_York',
      weeklyWorkingHours: [],
      unavailabilityPeriods: [
        {
          id: '00000000-0000-4000-8000-000000000021',
          startAt: '2027-11-07T05:15:00.000Z',
          endAt: '2027-11-07T06:45:00.000Z',
        },
      ],
    })
    render(<AvailabilityPage csrfToken={csrfToken} />)
    const period = await addPeriod({
      startDate: '2027-11-07',
      startTime: '01:15',
      endDate: '2027-11-07',
      endTime: '01:45',
    })

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    expect(
      await within(period).findAllByText(
        'Выберите явное смещение повторённого локального времени',
      ),
    ).toHaveLength(2)
    expect(replaceOwnerAvailabilityMock).not.toHaveBeenCalled()

    selectOffset(period, 'Смещение начала', 'UTC-04:00')
    selectOffset(period, 'Смещение окончания', 'UTC-05:00')
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить' }))

    await waitFor(() => {
      expect(replaceOwnerAvailabilityMock).toHaveBeenCalledWith(csrfToken, {
        timeZone: 'America/New_York',
        weeklyWorkingHours: [],
        unavailabilityPeriods: [
          {
            startAt: '2027-11-07T05:15:00.000Z',
            endAt: '2027-11-07T06:45:00.000Z',
          },
        ],
      })
    })
  })

  it('разрешает повторённые границы Lord Howe с получасовыми смещениями', async () => {
    getOwnerAvailabilityMock.mockResolvedValue({
      ...emptyAvailability,
      timeZone: 'Australia/Lord_Howe',
    })
    replaceOwnerAvailabilityMock.mockResolvedValue({
      timeZone: 'Australia/Lord_Howe',
      weeklyWorkingHours: [],
      unavailabilityPeriods: [
        {
          id: '00000000-0000-4000-8000-000000000022',
          startAt: '2027-04-03T14:30:00.000Z',
          endAt: '2027-04-03T15:15:00.000Z',
        },
      ],
    })
    render(<AvailabilityPage csrfToken={csrfToken} />)
    const period = await addPeriod({
      startDate: '2027-04-04',
      startTime: '01:30',
      endDate: '2027-04-04',
      endTime: '01:45',
    })
    selectOffset(period, 'Смещение начала', 'UTC+11:00')
    selectOffset(period, 'Смещение окончания', 'UTC+10:30')

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить' }))

    await waitFor(() => {
      expect(replaceOwnerAvailabilityMock).toHaveBeenCalledWith(csrfToken, {
        timeZone: 'Australia/Lord_Howe',
        weeklyWorkingHours: [],
        unavailabilityPeriods: [
          {
            startAt: '2027-04-03T14:30:00.000Z',
            endAt: '2027-04-03T15:15:00.000Z',
          },
        ],
      })
    })
  })

  it('проверяет порядок после выбора смещений, а не по локальным строкам', async () => {
    getOwnerAvailabilityMock.mockResolvedValue({
      ...emptyAvailability,
      timeZone: 'America/New_York',
    })
    render(<AvailabilityPage csrfToken={csrfToken} />)
    const period = await addPeriod({
      startDate: '2027-11-07',
      startTime: '01:15',
      endDate: '2027-11-07',
      endTime: '01:45',
    })
    selectOffset(period, 'Смещение начала', 'UTC-05:00')
    selectOffset(period, 'Смещение окончания', 'UTC-04:00')

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))

    expect(
      await within(period).findByText(
        'Начало должно быть раньше окончания в UTC',
      ),
    ).toBeTruthy()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(replaceOwnerAvailabilityMock).not.toHaveBeenCalled()
  })

  it('сопоставляет серверную ошибку границы периода и сохраняет его значения', async () => {
    replaceOwnerAvailabilityMock.mockRejectedValue(
      new OwnerApiError(422, 'Проверьте настройки доступности', [
        { field: 'unavailabilityPeriods.0.endAt', message: 'Ошибка окончания' },
      ]),
    )
    render(<AvailabilityPage csrfToken={csrfToken} />)
    const period = await addPeriod({
      startDate: '2027-01-15',
      startTime: '09:00',
      endDate: '2027-01-15',
      endTime: '10:00',
    })

    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить' }))

    expect(await within(period).findByText('Ошибка окончания')).toBeTruthy()
    expect(within(period).getByLabelText('Дата начала')).toHaveProperty(
      'value',
      '2027-01-15',
    )
    expect(within(period).getByLabelText('Время окончания')).toHaveProperty(
      'value',
      '10:00',
    )
    expect(screen.getByText('Есть несохранённые изменения')).toBeTruthy()
  })

  it('сохраняет локальные значения при смене зоны, разрешает пересечения и удаляет строку', async () => {
    getOwnerAvailabilityMock.mockResolvedValue({
      timeZone: 'America/New_York',
      weeklyWorkingHours: [],
      unavailabilityPeriods: [
        {
          id: '00000000-0000-4000-8000-000000000023',
          startAt: '2027-01-10T14:00:00.000Z',
          endAt: '2027-01-10T15:00:00.000Z',
        },
        {
          id: '00000000-0000-4000-8000-000000000024',
          startAt: '2027-01-10T14:30:00.000Z',
          endAt: '2027-01-10T15:30:00.000Z',
        },
      ],
    })
    replaceOwnerAvailabilityMock.mockResolvedValue({
      timeZone: 'Europe/Moscow',
      weeklyWorkingHours: [],
      unavailabilityPeriods: [
        {
          id: '00000000-0000-4000-8000-000000000025',
          startAt: '2027-01-10T06:00:00.000Z',
          endAt: '2027-01-10T07:00:00.000Z',
        },
        {
          id: '00000000-0000-4000-8000-000000000026',
          startAt: '2027-01-10T06:30:00.000Z',
          endAt: '2027-01-10T07:30:00.000Z',
        },
      ],
    })
    render(<AvailabilityPage csrfToken={csrfToken} />)
    const firstPeriod = await screen.findByRole('group', {
      name: 'Период недоступности 1',
    })
    expect(within(firstPeriod).getByLabelText('Время начала')).toHaveProperty(
      'value',
      '09:00',
    )

    await selectTimeZone('Europe/Moscow')
    expect(within(firstPeriod).getByLabelText('Дата начала')).toHaveProperty(
      'value',
      '2027-01-10',
    )
    expect(within(firstPeriod).getByLabelText('Время начала')).toHaveProperty(
      'value',
      '09:00',
    )
    expect(
      within(firstPeriod).getByLabelText('Время окончания'),
    ).toHaveProperty('value', '10:00')
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить изменения' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Сохранить' }))

    await waitFor(() => {
      expect(replaceOwnerAvailabilityMock).toHaveBeenCalledWith(csrfToken, {
        timeZone: 'Europe/Moscow',
        weeklyWorkingHours: [],
        unavailabilityPeriods: [
          {
            startAt: '2027-01-10T06:00:00.000Z',
            endAt: '2027-01-10T07:00:00.000Z',
          },
          {
            startAt: '2027-01-10T06:30:00.000Z',
            endAt: '2027-01-10T07:30:00.000Z',
          },
        ],
      })
    })
    await screen.findByText('Настройки доступности сохранены')
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    const secondPeriod = screen.getByRole('group', {
      name: 'Период недоступности 2',
    })
    fireEvent.click(
      within(secondPeriod).getByRole('button', {
        name: 'Удалить период недоступности',
      }),
    )
    expect(
      screen.queryByRole('group', { name: 'Период недоступности 2' }),
    ).toBeNull()
    expect(screen.getByText('Есть несохранённые изменения')).toBeTruthy()
  })
})
