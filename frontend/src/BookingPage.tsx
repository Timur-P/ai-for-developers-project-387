import { useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Container,
  Stack,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
} from '@mui/material'
import {
  createBooking,
  getMeetingType,
  getMeetingTypeSlots,
  OwnerApiError,
  type AvailableSlots,
  type BookingConfirmation,
  type CreateBookingInput,
} from './client'
import type { MeetingType } from './meetingTypes'
import ConfirmationPage from './ConfirmationPage'

interface BookingPageProps {
  meetingType: MeetingType
  onBackToCatalog?: (message?: string) => void
  onCatalogRefresh?: () => void
}

interface GuestValues {
  name: string
  phone: string
  email: string
  comment: string
  topic: string
}

interface PendingBooking {
  idempotencyKey: string
  input: CreateBookingInput
}

function recoveryStorageKey(meetingTypeId: string) {
  return `booking:create:${meetingTypeId}`
}

function readPendingBooking(meetingTypeId: string): PendingBooking | undefined {
  const storageKey = recoveryStorageKey(meetingTypeId)
  try {
    const stored = sessionStorage.getItem(storageKey)
    if (!stored) return undefined
    const pending = JSON.parse(stored) as PendingBooking
    if (
      typeof pending.idempotencyKey !== 'string' ||
      !/^[\x21-\x7E]{1,255}$/.test(pending.idempotencyKey) ||
      pending.input?.meetingTypeId !== meetingTypeId ||
      typeof pending.input.startAt !== 'string' ||
      !Number.isFinite(Date.parse(pending.input.startAt)) ||
      typeof pending.input.expectedDurationMinutes !== 'number' ||
      !Number.isInteger(pending.input.expectedDurationMinutes) ||
      typeof pending.input.guest?.name !== 'string' ||
      typeof pending.input.guest.phone !== 'string'
    ) {
      sessionStorage.removeItem(storageKey)
      return undefined
    }
    return pending
  } catch {
    sessionStorage.removeItem(storageKey)
    return undefined
  }
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${date}T00:00:00.000Z`))
}

function formatTime(startAt: string, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(new Date(startAt))
}

function formatFullDate(startAt: string, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(new Date(startAt))
}

function formatTimeRange(startAt: string, endAt: string, timeZone: string) {
  return `${formatTime(startAt, timeZone)}–${formatTime(endAt, timeZone)}`
}

export default function BookingPage({
  meetingType,
  onBackToCatalog,
  onCatalogRefresh,
}: BookingPageProps) {
  const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [currentMeetingType, setCurrentMeetingType] = useState(meetingType)
  const [pendingBooking, setPendingBooking] = useState(() =>
    readPendingBooking(meetingType.id),
  )
  const [step, setStep] = useState(pendingBooking ? 2 : 0)
  const [availability, setAvailability] = useState<AvailableSlots>()
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [selectedDate, setSelectedDate] = useState<string>()
  const [selectedSlot, setSelectedSlot] = useState<string | undefined>(
    pendingBooking?.input.startAt,
  )
  const [guest, setGuest] = useState<GuestValues>({
    name: pendingBooking?.input.guest.name ?? '',
    phone: pendingBooking?.input.guest.phone ?? '',
    email: pendingBooking?.input.guest.email ?? '',
    comment: pendingBooking?.input.guest.comment ?? '',
    topic: pendingBooking?.input.guest.topic ?? '',
  })
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [submitting, setSubmitting] = useState(false)
  const [requiresReview, setRequiresReview] = useState(false)
  const [submitError, setSubmitError] = useState<string | undefined>(
    pendingBooking
      ? 'Предыдущий запрос мог быть принят. Повторите его с тем же ключом'
      : undefined,
  )
  const [slotError, setSlotError] = useState<string>()
  const [confirmation, setConfirmation] = useState<BookingConfirmation>()

  useEffect(() => {
    const syncStep = (event: PopStateEvent) => {
      const historyStep = event.state?.bookingStep
      if (historyStep === 0 || historyStep === 1 || historyStep === 2) {
        setStep(historyStep)
      }
    }
    window.addEventListener('popstate', syncStep)
    return () => window.removeEventListener('popstate', syncStep)
  }, [])

  const changeStep = (nextStep: number) => {
    window.history.replaceState(
      { ...window.history.state, bookingStep: step },
      '',
    )
    window.history.pushState(
      { ...window.history.state, bookingStep: nextStep },
      '',
    )
    setStep(nextStep)
  }

  useEffect(() => {
    setCurrentMeetingType(meetingType)
  }, [meetingType])

  useEffect(() => {
    let active = true
    getMeetingTypeSlots(meetingType.id, deviceTimeZone)
      .then((result) => {
        if (!active) return
        setAvailability(result)
        setLoadError(false)
        setSelectedDate((current) => current ?? result.days[0]?.date)
      })
      .catch(() => {
        if (active) setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [deviceTimeZone, loadAttempt, meetingType.id])

  useEffect(() => {
    const reload = () => {
      if (document.visibilityState !== 'visible') return
      setAvailability(undefined)
      setLoadError(false)
      if (!pendingBooking) setSelectedSlot(undefined)
      setLoadAttempt((attempt) => attempt + 1)
    }
    document.addEventListener('visibilitychange', reload)
    return () => document.removeEventListener('visibilitychange', reload)
  }, [pendingBooking])

  const selectedDay = availability?.days.find(
    (day) => day.date === selectedDate,
  )
  const clearPendingBooking = () => {
    sessionStorage.removeItem(recoveryStorageKey(meetingType.id))
    setPendingBooking(undefined)
  }
  const updateGuest = (field: keyof GuestValues, value: string) => {
    clearPendingBooking()
    setRequiresReview(false)
    setGuest((current) => ({ ...current, [field]: value }))
  }
  const selectedSlotDetails = availability?.days
    .flatMap((day) => day.slots)
    .find((slot) => slot.startAt === selectedSlot)
  const reviewDuration =
    pendingBooking?.input.expectedDurationMinutes ??
    currentMeetingType.durationMinutes
  const selectedEndAt = selectedSlot
    ? (selectedSlotDetails?.endAt ??
      new Date(
        Date.parse(selectedSlot) + reviewDuration * 60_000,
      ).toISOString())
    : undefined

  const reloadAfterConflict = (message: string) => {
    clearPendingBooking()
    onCatalogRefresh?.()
    setSelectedSlot(undefined)
    setSlotError(message)
    setAvailability(undefined)
    setStep(0)
    setLoadAttempt((attempt) => attempt + 1)
  }

  const submitBooking = async () => {
    if (!selectedSlot || submitting) return
    setSubmitting(true)
    setSubmitError(undefined)
    setFieldErrors({})
    const nextPending = pendingBooking ?? {
      idempotencyKey: crypto.randomUUID(),
      input: {
        meetingTypeId: meetingType.id,
        startAt: selectedSlot,
        expectedDurationMinutes: currentMeetingType.durationMinutes,
        guest: {
          name: guest.name,
          phone: guest.phone,
          email: guest.email || null,
          comment: guest.comment || null,
          topic: guest.topic || null,
        },
      },
    }
    sessionStorage.setItem(
      recoveryStorageKey(meetingType.id),
      JSON.stringify(nextPending),
    )
    setPendingBooking(nextPending)
    try {
      let result: BookingConfirmation | undefined
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          result = await createBooking(
            nextPending.idempotencyKey,
            nextPending.input,
          )
          break
        } catch (error) {
          if (
            attempt === 0 &&
            error instanceof OwnerApiError &&
            error.code === 'TEMPORARY_UNAVAILABLE'
          ) {
            setSubmitError(
              `Хранилище временно недоступно. Повторяем через ${error.retryAfter ?? 1} сек.`,
            )
            await new Promise((resolve) =>
              setTimeout(resolve, (error.retryAfter ?? 1) * 1000),
            )
            continue
          }
          throw error
        }
      }
      if (!result) throw new Error('Booking retry ended without a response')
      sessionStorage.removeItem(recoveryStorageKey(meetingType.id))
      setPendingBooking(undefined)
      setConfirmation(result)
      window.history.replaceState(
        {},
        '',
        `/confirmation/${result.confirmationToken}`,
      )
    } catch (error) {
      if (error instanceof OwnerApiError && error.code === 'VALIDATION_ERROR') {
        clearPendingBooking()
        setFieldErrors(
          Object.fromEntries(
            error.fieldErrors.map((fieldError) => [
              fieldError.field,
              fieldError.message,
            ]),
          ),
        )
        setStep(1)
      } else if (
        error instanceof OwnerApiError &&
        error.code === 'TEMPORARY_UNAVAILABLE'
      ) {
        setSubmitError(
          `Хранилище временно недоступно. Повторите через ${error.retryAfter ?? 1} сек.`,
        )
      } else if (
        error instanceof OwnerApiError &&
        error.code === 'RATE_LIMITED'
      ) {
        setSubmitError(
          `Слишком много попыток записи. Повторите через ${error.retryAfter ?? 1} сек.`,
        )
      } else if (
        error instanceof OwnerApiError &&
        error.code === 'IDEMPOTENCY_KEY_CONFLICT'
      ) {
        clearPendingBooking()
        setRequiresReview(true)
        setSubmitError(
          'Не удалось безопасно повторить запрос. Обновите страницу или измените данные перед новой попыткой',
        )
      } else if (
        error instanceof OwnerApiError &&
        (error.code === 'MEETING_TYPE_UNAVAILABLE' ||
          error.code === 'MEETING_TYPE_NOT_FOUND')
      ) {
        clearPendingBooking()
        const message =
          error.code === 'MEETING_TYPE_UNAVAILABLE'
            ? 'Этот тип встречи больше недоступен для записи. Выберите другой тип'
            : 'Тип встречи не найден. Выберите другой тип'
        if (onBackToCatalog) onBackToCatalog(message)
        else setSubmitError(message)
      } else if (
        error instanceof OwnerApiError &&
        error.code === 'MEETING_TYPE_CHANGED'
      ) {
        clearPendingBooking()
        try {
          const refreshed = await getMeetingType(meetingType.id)
          setCurrentMeetingType(refreshed)
          reloadAfterConflict(
            'Условия выбранного типа встречи изменились. Выберите время снова',
          )
        } catch {
          setSubmitError('Не удалось обновить тип встречи. Повторите попытку')
        }
      } else if (
        error instanceof OwnerApiError &&
        (error.code === 'SLOT_CONFLICT' ||
          error.code === 'SLOT_UNAVAILABLE' ||
          error.code === 'SLOT_INVALID')
      ) {
        reloadAfterConflict(
          'Выбранное время больше недоступно. Выберите другое',
        )
      } else if (error instanceof OwnerApiError) {
        if (error.status >= 400 && error.status < 500) clearPendingBooking()
        setSubmitError(error.message)
      } else {
        setSubmitError('Не удалось создать запись. Повторите попытку')
      }
    } finally {
      setSubmitting(false)
    }
  }

  if (confirmation) {
    return (
      <ConfirmationPage
        token={confirmation.confirmationToken}
        initialBooking={confirmation.booking}
        onBackToCatalog={onBackToCatalog}
      />
    )
  }

  return (
    <Container component="main" maxWidth="md" sx={{ py: 6 }}>
      <Stack spacing={4}>
        <Typography component="h1" variant="h3">
          Запись: {currentMeetingType.name}
        </Typography>
        <Stepper activeStep={step} alternativeLabel>
          <Step>
            <StepLabel>Время</StepLabel>
          </Step>
          <Step>
            <StepLabel>Данные</StepLabel>
          </Step>
          <Step>
            <StepLabel>Проверка</StepLabel>
          </Step>
        </Stepper>

        {step === 0 && (
          <Box component="section">
            <Typography component="h2" variant="h5" gutterBottom>
              Выберите дату и время
            </Typography>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              Часовой пояс устройства: {deviceTimeZone}
            </Typography>
            {slotError && <Alert severity="warning">{slotError}</Alert>}
            {loadError ? (
              <Alert
                severity="error"
                action={
                  <Button
                    color="inherit"
                    onClick={() => {
                      setAvailability(undefined)
                      setLoadError(false)
                      setLoadAttempt((attempt) => attempt + 1)
                    }}
                  >
                    Повторить
                  </Button>
                }
              >
                Не удалось загрузить свободное время
              </Alert>
            ) : !availability ? (
              <Stack spacing={2} sx={{ alignItems: 'center', py: 4 }}>
                <CircularProgress aria-label="Загрузка свободного времени" />
                <Typography>Загружаем свободное время…</Typography>
              </Stack>
            ) : availability.days.length === 0 ? (
              <Stack spacing={2}>
                <Alert severity="info">
                  На ближайшие 14 дней свободного времени нет
                </Alert>
                <Button
                  variant="outlined"
                  onClick={() => {
                    if (onBackToCatalog) onBackToCatalog()
                    else window.history.back()
                  }}
                  sx={{ alignSelf: 'flex-start' }}
                >
                  В каталог
                </Button>
              </Stack>
            ) : (
              <Stack spacing={3}>
                <Stack direction="row" spacing={1} sx={{ overflowX: 'auto' }}>
                  {availability.days.map((day) => (
                    <Button
                      key={day.date}
                      aria-pressed={day.date === selectedDate}
                      variant={
                        day.date === selectedDate ? 'contained' : 'outlined'
                      }
                      onClick={() => {
                        setSelectedDate(day.date)
                        setSelectedSlot(undefined)
                        setSlotError(undefined)
                        setAvailability(undefined)
                        setLoadError(false)
                        setLoadAttempt((attempt) => attempt + 1)
                      }}
                      sx={{ minWidth: 110 }}
                    >
                      {formatDate(day.date)}
                    </Button>
                  ))}
                </Stack>
                <Stack
                  direction="row"
                  spacing={1}
                  useFlexGap
                  sx={{ flexWrap: 'wrap' }}
                >
                  {selectedDay ? (
                    selectedDay.slots.map((slot) => (
                      <Button
                        key={slot.startAt}
                        aria-pressed={slot.startAt === selectedSlot}
                        variant={
                          slot.startAt === selectedSlot
                            ? 'contained'
                            : 'outlined'
                        }
                        onClick={() => {
                          clearPendingBooking()
                          setRequiresReview(false)
                          setSelectedSlot(slot.startAt)
                          setSlotError(undefined)
                        }}
                      >
                        {formatTime(slot.startAt, availability.timeZone)}
                      </Button>
                    ))
                  ) : (
                    <Alert severity="info">
                      В этот день нет свободного времени
                    </Alert>
                  )}
                </Stack>
                <Box>
                  <Button
                    variant="contained"
                    disabled={!selectedSlot}
                    onClick={() => changeStep(1)}
                  >
                    Далее
                  </Button>
                </Box>
              </Stack>
            )}
          </Box>
        )}

        {step === 1 && (
          <Box component="section">
            <Typography component="h2" variant="h5" gutterBottom>
              Данные гостя
            </Typography>
            <Stack spacing={3}>
              <TextField
                label="Имя"
                required
                value={guest.name}
                error={Boolean(fieldErrors['guest.name'])}
                helperText={fieldErrors['guest.name']}
                onChange={(event) => updateGuest('name', event.target.value)}
              />
              <TextField
                label="Телефон"
                required
                value={guest.phone}
                error={Boolean(fieldErrors['guest.phone'])}
                helperText={fieldErrors['guest.phone']}
                onChange={(event) => updateGuest('phone', event.target.value)}
              />
              <TextField
                label="Email"
                value={guest.email}
                error={Boolean(fieldErrors['guest.email'])}
                helperText={fieldErrors['guest.email']}
                onChange={(event) => updateGuest('email', event.target.value)}
              />
              <TextField
                label="Комментарий"
                multiline
                minRows={3}
                value={guest.comment}
                error={Boolean(fieldErrors['guest.comment'])}
                helperText={fieldErrors['guest.comment']}
                onChange={(event) => updateGuest('comment', event.target.value)}
              />
              <TextField
                label="Тема звонка"
                placeholder="О чём хотите поговорить?"
                value={guest.topic}
                error={Boolean(fieldErrors['guest.topic'])}
                helperText={fieldErrors['guest.topic']}
                onChange={(event) => updateGuest('topic', event.target.value)}
              />
              <Stack direction="row" spacing={2}>
                <Button onClick={() => changeStep(0)}>Назад</Button>
                <Button variant="contained" onClick={() => changeStep(2)}>
                  Далее
                </Button>
              </Stack>
            </Stack>
          </Box>
        )}

        {step === 2 && selectedSlot && selectedEndAt && availability && (
          <Box component="section">
            <Typography component="h2" variant="h5" gutterBottom>
              Проверьте запись
            </Typography>
            <Stack spacing={2}>
              <Typography>Тип: {currentMeetingType.name}</Typography>
              <Typography>
                Дата: {formatFullDate(selectedSlot, availability.timeZone)}
              </Typography>
              <Typography>
                {formatTimeRange(
                  selectedSlot,
                  selectedEndAt,
                  availability.timeZone,
                )}
              </Typography>
              <Typography>{reviewDuration} минут</Typography>
              <Typography>{guest.name}</Typography>
              <Typography>{guest.phone}</Typography>
              {guest.email && <Typography>{guest.email}</Typography>}
              {guest.topic && <Typography>{guest.topic}</Typography>}
              {guest.comment && <Typography>{guest.comment}</Typography>}
              <Typography color="text.secondary">
                Часовой пояс устройства: {availability.timeZone}
              </Typography>
              {submitError && <Alert severity="error">{submitError}</Alert>}
              <Stack direction="row" spacing={2}>
                {requiresReview && (
                  <Button onClick={() => window.location.reload()}>
                    Обновить страницу
                  </Button>
                )}
                <Button disabled={submitting} onClick={() => changeStep(1)}>
                  Назад
                </Button>
                <Button
                  variant="contained"
                  disabled={submitting || requiresReview}
                  onClick={submitBooking}
                >
                  {submitting ? 'Подтверждаем…' : 'Подтвердить запись'}
                </Button>
              </Stack>
            </Stack>
          </Box>
        )}
      </Stack>
    </Container>
  )
}
