import { useEffect, useState } from 'react'
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import {
  getOwnerAvailability,
  replaceOwnerAvailability,
  OwnerApiError,
  type Availability,
  type AvailabilityInput,
} from './client'
import { navigate, setNavigationGuard } from './navigation'
import {
  formatUtcOffset,
  utcToZonedDateTime,
  zonedDateTimeCandidates,
} from './availabilityTime'

const weekdays = [
  { code: 1, label: 'Понедельник' },
  { code: 2, label: 'Вторник' },
  { code: 3, label: 'Среда' },
  { code: 4, label: 'Четверг' },
  { code: 5, label: 'Пятница' },
  { code: 6, label: 'Суббота' },
  { code: 0, label: 'Воскресенье' },
]

const intlWithTimeZones = Intl as typeof Intl & {
  supportedValuesOf?: (key: 'timeZone') => string[]
}
const timeZones = Array.from(
  new Set([
    'UTC',
    ...(intlWithTimeZones.supportedValuesOf?.('timeZone') ?? [
      'Europe/Moscow',
      'Europe/Berlin',
      'America/New_York',
      'Australia/Lord_Howe',
      'Asia/Kathmandu',
    ]),
  ]),
).sort()

interface DraftInterval {
  key: string
  weekday: number
  start: string
  end: string
}

interface DraftPeriod {
  key: string
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  startOffset?: number
  endOffset?: number
}

interface AvailabilityDraft {
  timeZone: string
  weeklyWorkingHours: DraftInterval[]
  unavailabilityPeriods: DraftPeriod[]
}

interface AvailabilityPageProps {
  csrfToken: string
  onSessionExpired?: () => void
}

let nextClientKey = 0

function formatMinute(minute: number) {
  if (minute === 1440) return '24:00'
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(
    minute % 60,
  ).padStart(2, '0')}`
}

function createDraft(availability: Availability): AvailabilityDraft {
  return {
    timeZone: availability.timeZone,
    weeklyWorkingHours: availability.weeklyWorkingHours.map((interval) => ({
      key: interval.id,
      weekday: interval.weekday,
      start: formatMinute(interval.startMinute),
      end: formatMinute(interval.endMinute),
    })),
    unavailabilityPeriods: availability.unavailabilityPeriods.map((period) => {
      const start = utcToZonedDateTime(period.startAt, availability.timeZone)
      const end = utcToZonedDateTime(period.endAt, availability.timeZone)
      return {
        key: period.id,
        startDate: start.date,
        startTime: start.time,
        endDate: end.date,
        endTime: end.time,
        startOffset: start.offsetMinutes,
        endOffset: end.offsetMinutes,
      }
    }),
  }
}

function parseMinute(value: string, end = false) {
  if (end && value === '24:00') return 1440
  const match = /^(\d{2}):(\d{2})$/.exec(value)
  if (!match) return Number.NaN
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours > 23 || minutes > 59) return Number.NaN
  return hours * 60 + minutes
}

function resolveBoundary(
  date: string,
  time: string,
  timeZone: string,
  offsetMinutes?: number,
) {
  const candidates = zonedDateTimeCandidates(date, time, timeZone)
  if (candidates.length === 0) {
    return {
      error:
        date && time
          ? 'Это локальное время не существует в выбранной зоне'
          : 'Укажите локальные дату и время',
    }
  }
  if (offsetMinutes === undefined && candidates.length > 1) {
    return { error: 'Выберите явное смещение повторённого локального времени' }
  }
  const candidate =
    offsetMinutes === undefined
      ? candidates[0]
      : candidates.find((item) => item.offsetMinutes === offsetMinutes)
  if (!candidate) return { error: 'Выберите смещение из доступных вариантов' }
  return { candidate }
}

function validateDraft(draft: AvailabilityDraft) {
  const errors: Record<string, string> = {}
  for (const interval of draft.weeklyWorkingHours) {
    const start = parseMinute(interval.start)
    const end = parseMinute(interval.end, true)
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      errors[interval.key] =
        'Начало должно быть раньше окончания; 24:00 доступно только в конце'
    }
  }
  for (let index = 0; index < draft.weeklyWorkingHours.length; index += 1) {
    const interval = draft.weeklyWorkingHours[index]
    for (
      let otherIndex = index + 1;
      otherIndex < draft.weeklyWorkingHours.length;
      otherIndex += 1
    ) {
      const other = draft.weeklyWorkingHours[otherIndex]
      if (
        interval.weekday === other.weekday &&
        parseMinute(interval.start) < parseMinute(other.end, true) &&
        parseMinute(other.start) < parseMinute(interval.end, true)
      ) {
        const message = 'Рабочие интервалы одного дня не должны пересекаться'
        errors[interval.key] = message
        errors[other.key] = message
      }
    }
  }
  for (const period of draft.unavailabilityPeriods) {
    const start = resolveBoundary(
      period.startDate,
      period.startTime,
      draft.timeZone,
      period.startOffset,
    )
    const end = resolveBoundary(
      period.endDate,
      period.endTime,
      draft.timeZone,
      period.endOffset,
    )
    if (start.error) errors[`${period.key}.startAt`] = start.error
    if (end.error) errors[`${period.key}.endAt`] = end.error
    if (
      start.candidate &&
      end.candidate &&
      start.candidate.utc >= end.candidate.utc
    ) {
      errors[`${period.key}.endAt`] =
        'Начало должно быть раньше окончания в UTC'
    }
  }
  return errors
}

function toAvailabilityInput(draft: AvailabilityDraft): AvailabilityInput {
  return {
    timeZone: draft.timeZone,
    weeklyWorkingHours: draft.weeklyWorkingHours.map((interval) => ({
      weekday: interval.weekday,
      startMinute: parseMinute(interval.start),
      endMinute: parseMinute(interval.end, true),
    })),
    unavailabilityPeriods: draft.unavailabilityPeriods.map((period) => {
      const start = resolveBoundary(
        period.startDate,
        period.startTime,
        draft.timeZone,
        period.startOffset,
      ).candidate
      const end = resolveBoundary(
        period.endDate,
        period.endTime,
        draft.timeZone,
        period.endOffset,
      ).candidate
      if (!start || !end) throw new Error('Unresolved unavailability period')
      return { startAt: start.utc, endAt: end.utc }
    }),
  }
}

export default function AvailabilityPage({
  csrfToken,
  onSessionExpired,
}: AvailabilityPageProps) {
  const [draft, setDraft] = useState<AvailabilityDraft>()
  const [baseline, setBaseline] = useState('')
  const [baselineTimeZone, setBaselineTimeZone] = useState('')
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [confirming, setConfirming] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [saveError, setSaveError] = useState<string>()
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({})

  useEffect(() => {
    let active = true
    getOwnerAvailability()
      .then((value) => {
        if (!active) return
        const initialDraft = createDraft(value)
        setDraft(initialDraft)
        setBaseline(JSON.stringify(initialDraft))
        setBaselineTimeZone(initialDraft.timeZone)
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof OwnerApiError && error.status === 401) {
          onSessionExpired?.()
        } else {
          setLoadError(true)
        }
      })
    return () => {
      active = false
    }
  }, [loadAttempt, onSessionExpired])

  const dirty = draft ? JSON.stringify(draft) !== baseline : false

  useEffect(() => {
    const confirmLeave = () =>
      window.confirm('Есть несохранённые изменения. Покинуть страницу?')
    setNavigationGuard(dirty ? confirmLeave : undefined)
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('beforeunload', beforeUnload)
      setNavigationGuard(undefined)
    }
  }, [dirty])

  if (loadError) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 4 }}>
        <Alert
          severity="error"
          action={
            <Button
              color="inherit"
              onClick={() => {
                setLoadError(false)
                setLoadAttempt((attempt) => attempt + 1)
              }}
            >
              Повторить
            </Button>
          }
        >
          Не удалось загрузить настройки доступности
        </Alert>
      </Container>
    )
  }

  if (!draft) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 4 }}>
        <Typography>Загружаем настройки доступности…</Typography>
      </Container>
    )
  }

  const options = timeZones.includes(draft.timeZone)
    ? timeZones
    : [...timeZones, draft.timeZone].sort()

  const addInterval = (weekday: number) => {
    setSaved(false)
    setSaveError(undefined)
    setRowErrors({})
    nextClientKey += 1
    setDraft((current) =>
      current
        ? {
            ...current,
            weeklyWorkingHours: [
              ...current.weeklyWorkingHours,
              {
                key: `draft-${nextClientKey}`,
                weekday,
                start: '09:00',
                end: '17:00',
              },
            ],
          }
        : current,
    )
  }

  const updateInterval = (key: string, patch: Partial<DraftInterval>) => {
    setSaved(false)
    setSaveError(undefined)
    setRowErrors({})
    setDraft((current) =>
      current
        ? {
            ...current,
            weeklyWorkingHours: current.weeklyWorkingHours.map((interval) =>
              interval.key === key ? { ...interval, ...patch } : interval,
            ),
          }
        : current,
    )
  }

  const removeInterval = (key: string) => {
    setSaved(false)
    setSaveError(undefined)
    setRowErrors({})
    setDraft((current) =>
      current
        ? {
            ...current,
            weeklyWorkingHours: current.weeklyWorkingHours.filter(
              (interval) => interval.key !== key,
            ),
          }
        : current,
    )
  }

  const addPeriod = () => {
    setSaved(false)
    setSaveError(undefined)
    setRowErrors({})
    nextClientKey += 1
    setDraft((current) =>
      current
        ? {
            ...current,
            unavailabilityPeriods: [
              ...current.unavailabilityPeriods,
              {
                key: `draft-${nextClientKey}`,
                startDate: '',
                startTime: '',
                endDate: '',
                endTime: '',
              },
            ],
          }
        : current,
    )
  }

  const updatePeriod = (key: string, patch: Partial<DraftPeriod>) => {
    setSaved(false)
    setSaveError(undefined)
    setRowErrors({})
    setDraft((current) =>
      current
        ? {
            ...current,
            unavailabilityPeriods: current.unavailabilityPeriods.map(
              (period) =>
                period.key === key ? { ...period, ...patch } : period,
            ),
          }
        : current,
    )
  }

  const removePeriod = (key: string) => {
    setSaved(false)
    setSaveError(undefined)
    setRowErrors({})
    setDraft((current) =>
      current
        ? {
            ...current,
            unavailabilityPeriods: current.unavailabilityPeriods.filter(
              (period) => period.key !== key,
            ),
          }
        : current,
    )
  }

  const requestSave = () => {
    setSaveError(undefined)
    const errors = validateDraft(draft)
    setRowErrors(errors)
    if (Object.keys(errors).length === 0) setConfirming(true)
  }

  const confirmSave = async () => {
    setConfirming(false)
    setSaving(true)
    setSaved(false)
    try {
      const savedAvailability = await replaceOwnerAvailability(
        csrfToken,
        toAvailabilityInput(draft),
      )
      const savedDraft = createDraft(savedAvailability)
      setDraft(savedDraft)
      setBaseline(JSON.stringify(savedDraft))
      setBaselineTimeZone(savedDraft.timeZone)
      setSaved(true)
    } catch (error: unknown) {
      if (error instanceof OwnerApiError && error.status === 401) {
        onSessionExpired?.()
      } else if (error instanceof OwnerApiError) {
        setSaveError(error.message)
        const serverRowErrors: Record<string, string> = {}
        for (const fieldError of error.fieldErrors) {
          const match = /^weeklyWorkingHours\.(\d+)(?:\.|$)/.exec(
            fieldError.field,
          )
          const interval = match
            ? draft.weeklyWorkingHours[Number(match[1])]
            : undefined
          if (interval) serverRowErrors[interval.key] = fieldError.message
          const periodMatch =
            /^unavailabilityPeriods\.(\d+)\.(startAt|endAt)$/.exec(
              fieldError.field,
            )
          const period = periodMatch
            ? draft.unavailabilityPeriods[Number(periodMatch[1])]
            : undefined
          if (period && periodMatch) {
            serverRowErrors[`${period.key}.${periodMatch[2]}`] =
              fieldError.message
          }
        }
        setRowErrors(serverRowErrors)
      } else {
        setSaveError('Не удалось сохранить настройки. Повторите попытку')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Container component="main" maxWidth="md" sx={{ py: 4 }}>
      <Stack spacing={3}>
        <Typography component="h1" variant="h4">
          Настройки доступности
        </Typography>
        <Alert severity="info">
          Существующие встречи не отменяются и не переносятся. Они продолжают
          занимать своё время вне нового расписания или внутри недоступности.
        </Alert>
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography component="h2" variant="h6" gutterBottom>
            Часовой пояс
          </Typography>
          <Autocomplete
            options={options}
            value={draft.timeZone}
            disabled={saving}
            onChange={(_event, value) => {
              if (value) {
                setSaved(false)
                setSaveError(undefined)
                setDraft((current) =>
                  current
                    ? {
                        ...current,
                        timeZone: value,
                        unavailabilityPeriods:
                          current.unavailabilityPeriods.map((period) => ({
                            ...period,
                            startOffset: undefined,
                            endOffset: undefined,
                          })),
                      }
                    : current,
                )
              }
            }}
            disableClearable
            renderInput={(params) => (
              <TextField
                {...params}
                label="Часовой пояс IANA"
                helperText="Начните вводить название зоны"
              />
            )}
          />
          {dirty && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              Локальные значения расписания сохраняются при смене зоны.
            </Typography>
          )}
        </Paper>
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography component="h2" variant="h6" gutterBottom>
            Недельное рабочее расписание
          </Typography>
          <Typography color="text.secondary">
            Перерывы образуются промежутками. Например, 09:00–13:00 и
            14:00–18:00 создают перерыв с 13:00 до 14:00.
          </Typography>
          {draft.weeklyWorkingHours.length === 0 && (
            <Alert
              severity="info"
              action={
                <Button
                  color="inherit"
                  onClick={() => addInterval(1)}
                  disabled={saving}
                >
                  Добавить первый интервал
                </Button>
              }
              sx={{ mt: 2 }}
            >
              Рабочее расписание не настроено. Гостям пока недоступно время для
              записи
            </Alert>
          )}
          <Stack spacing={2} sx={{ mt: 2 }}>
            {weekdays.map((weekday) => {
              const intervals = draft.weeklyWorkingHours.filter(
                (interval) => interval.weekday === weekday.code,
              )
              return (
                <Paper key={weekday.code} variant="outlined" sx={{ p: 2 }}>
                  <Stack spacing={2}>
                    <Stack
                      direction="row"
                      sx={{
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <Typography component="h3" variant="subtitle1">
                        {weekday.label}
                      </Typography>
                      <Button
                        size="small"
                        onClick={() => addInterval(weekday.code)}
                        disabled={saving}
                      >
                        {`Добавить интервал: ${weekday.label}`}
                      </Button>
                    </Stack>
                    {intervals.length === 0 ? (
                      <Typography color="text.secondary">Выходной</Typography>
                    ) : (
                      intervals.map((interval, index) => (
                        <Box
                          key={interval.key}
                          role="group"
                          aria-label={`${weekday.label}, интервал ${index + 1}`}
                        >
                          <Stack spacing={1}>
                            <Stack
                              direction={{ xs: 'column', sm: 'row' }}
                              spacing={2}
                            >
                              <TextField
                                label="Начало"
                                type="time"
                                value={interval.start}
                                disabled={saving}
                                onChange={(event) =>
                                  updateInterval(interval.key, {
                                    start: event.target.value,
                                  })
                                }
                                slotProps={{ htmlInput: { step: 60 } }}
                                fullWidth
                              />
                              <TextField
                                label="Окончание"
                                type="time"
                                value={
                                  interval.end === '24:00' ? '' : interval.end
                                }
                                disabled={saving || interval.end === '24:00'}
                                onChange={(event) =>
                                  updateInterval(interval.key, {
                                    end: event.target.value,
                                  })
                                }
                                slotProps={{ htmlInput: { step: 60 } }}
                                fullWidth
                              />
                            </Stack>
                            {rowErrors[interval.key] && (
                              <Alert severity="error">
                                {rowErrors[interval.key]}
                              </Alert>
                            )}
                            <Stack
                              direction="row"
                              sx={{ justifyContent: 'space-between' }}
                            >
                              <FormControlLabel
                                control={
                                  <Checkbox
                                    checked={interval.end === '24:00'}
                                    disabled={saving}
                                    onChange={(event) =>
                                      updateInterval(interval.key, {
                                        end: event.target.checked
                                          ? '24:00'
                                          : '23:59',
                                      })
                                    }
                                  />
                                }
                                label="До конца суток (24:00)"
                              />
                              <Button
                                color="error"
                                onClick={() => removeInterval(interval.key)}
                                disabled={saving}
                              >
                                Удалить интервал
                              </Button>
                            </Stack>
                          </Stack>
                        </Box>
                      ))
                    )}
                  </Stack>
                </Paper>
              )
            })}
          </Stack>
        </Paper>
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography component="h2" variant="h6" gutterBottom>
            Разовые периоды недоступности
          </Typography>
          <Typography color="text.secondary">
            Периоды могут пересекаться друг с другом и рабочим расписанием.
          </Typography>
          <Stack spacing={2} sx={{ mt: 2 }}>
            {draft.unavailabilityPeriods.map((period, index) => {
              const startCandidates = zonedDateTimeCandidates(
                period.startDate,
                period.startTime,
                draft.timeZone,
              )
              const endCandidates = zonedDateTimeCandidates(
                period.endDate,
                period.endTime,
                draft.timeZone,
              )
              return (
                <Box
                  key={period.key}
                  role="group"
                  aria-label={`Период недоступности ${index + 1}`}
                >
                  <Stack spacing={2}>
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                      <TextField
                        label="Дата начала"
                        type="date"
                        value={period.startDate}
                        disabled={saving}
                        onChange={(event) =>
                          updatePeriod(period.key, {
                            startDate: event.target.value,
                            startOffset: undefined,
                          })
                        }
                        slotProps={{ inputLabel: { shrink: true } }}
                        fullWidth
                      />
                      <TextField
                        label="Время начала"
                        type="time"
                        value={period.startTime}
                        disabled={saving}
                        error={Boolean(rowErrors[`${period.key}.startAt`])}
                        helperText={rowErrors[`${period.key}.startAt`]}
                        onChange={(event) =>
                          updatePeriod(period.key, {
                            startTime: event.target.value,
                            startOffset: undefined,
                          })
                        }
                        slotProps={{
                          htmlInput: { step: 60 },
                          inputLabel: { shrink: true },
                        }}
                        fullWidth
                      />
                    </Stack>
                    {startCandidates.length > 1 && (
                      <TextField
                        select
                        label="Смещение начала"
                        value={period.startOffset?.toString() ?? ''}
                        disabled={saving}
                        error={Boolean(rowErrors[`${period.key}.startAt`])}
                        helperText="Повторённое локальное время: выберите смещение"
                        onChange={(event) =>
                          updatePeriod(period.key, {
                            startOffset: Number(event.target.value),
                          })
                        }
                      >
                        <MenuItem value="" disabled>
                          Выберите смещение
                        </MenuItem>
                        {startCandidates.map((candidate) => (
                          <MenuItem
                            key={candidate.offsetMinutes}
                            value={candidate.offsetMinutes.toString()}
                          >
                            {formatUtcOffset(candidate.offsetMinutes)}
                          </MenuItem>
                        ))}
                      </TextField>
                    )}
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                      <TextField
                        label="Дата окончания"
                        type="date"
                        value={period.endDate}
                        disabled={saving}
                        onChange={(event) =>
                          updatePeriod(period.key, {
                            endDate: event.target.value,
                            endOffset: undefined,
                          })
                        }
                        slotProps={{ inputLabel: { shrink: true } }}
                        fullWidth
                      />
                      <TextField
                        label="Время окончания"
                        type="time"
                        value={period.endTime}
                        disabled={saving}
                        error={Boolean(rowErrors[`${period.key}.endAt`])}
                        helperText={rowErrors[`${period.key}.endAt`]}
                        onChange={(event) =>
                          updatePeriod(period.key, {
                            endTime: event.target.value,
                            endOffset: undefined,
                          })
                        }
                        slotProps={{
                          htmlInput: { step: 60 },
                          inputLabel: { shrink: true },
                        }}
                        fullWidth
                      />
                    </Stack>
                    {endCandidates.length > 1 && (
                      <TextField
                        select
                        label="Смещение окончания"
                        value={period.endOffset?.toString() ?? ''}
                        disabled={saving}
                        error={Boolean(rowErrors[`${period.key}.endAt`])}
                        helperText="Повторённое локальное время: выберите смещение"
                        onChange={(event) =>
                          updatePeriod(period.key, {
                            endOffset: Number(event.target.value),
                          })
                        }
                      >
                        <MenuItem value="" disabled>
                          Выберите смещение
                        </MenuItem>
                        {endCandidates.map((candidate) => (
                          <MenuItem
                            key={candidate.offsetMinutes}
                            value={candidate.offsetMinutes.toString()}
                          >
                            {formatUtcOffset(candidate.offsetMinutes)}
                          </MenuItem>
                        ))}
                      </TextField>
                    )}
                    <Button
                      color="error"
                      onClick={() => removePeriod(period.key)}
                      disabled={saving}
                      sx={{ alignSelf: 'flex-start' }}
                    >
                      Удалить период недоступности
                    </Button>
                  </Stack>
                </Box>
              )
            })}
            <Button onClick={addPeriod} disabled={saving}>
              Добавить период недоступности
            </Button>
          </Stack>
        </Paper>
        {saveError && <Alert severity="error">{saveError}</Alert>}
        {saved && (
          <Alert
            severity="success"
            action={
              <Button
                color="inherit"
                onClick={() => navigate('/owner?view=upcoming')}
              >
                Проверить предстоящие встречи
              </Button>
            }
          >
            Настройки доступности сохранены
          </Alert>
        )}
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
          <Button
            variant="contained"
            disabled={!dirty || saving}
            onClick={requestSave}
          >
            {saving ? 'Сохраняем…' : 'Сохранить изменения'}
          </Button>
          <Typography variant="body2" color="text.secondary">
            {dirty ? 'Есть несохранённые изменения' : 'Все изменения сохранены'}
          </Typography>
        </Stack>
      </Stack>
      <Dialog
        open={confirming}
        onClose={() => setConfirming(false)}
        aria-labelledby="availability-save-title"
      >
        <DialogTitle id="availability-save-title">
          Сохранить настройки доступности?
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            Существующие встречи не будут отменены или перенесены. Они могут
            оказаться вне нового расписания или внутри недоступности и продолжат
            занимать своё время.
          </DialogContentText>
          {draft.timeZone !== baselineTimeZone && (
            <Alert severity="warning" sx={{ mt: 2 }}>
              Моменты существующих встреч в UTC сохранятся, но их локальное
              отображение изменится.
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirming(false)} disabled={saving}>
            Вернуться к редактированию
          </Button>
          <Button variant="contained" onClick={confirmSave} disabled={saving}>
            {saving ? 'Сохраняем…' : 'Сохранить'}
          </Button>
        </DialogActions>
      </Dialog>
    </Container>
  )
}
