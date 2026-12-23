import { useEffect, useState } from 'react'
import { Button, Container, Stack, Typography } from '@mui/material'
import { getConfirmation, OwnerApiError, type PublicBooking } from './client'

interface ConfirmationPageProps {
  token: string
  initialBooking?: PublicBooking
  onBackToCatalog?: () => void
}

function formatDate(startAt: string, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(new Date(startAt))
}

function formatTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  }).format(new Date(value))
}

export default function ConfirmationPage({
  token,
  initialBooking,
  onBackToCatalog,
}: ConfirmationPageProps) {
  const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [booking, setBooking] = useState<PublicBooking | undefined>(
    initialBooking,
  )
  const [loadError, setLoadError] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const [copied, setCopied] = useState(false)

  const copyLink = async () => {
    const url = new URL(
      `/confirmation/${encodeURIComponent(token)}`,
      window.location.origin,
    ).href
    await navigator.clipboard.writeText(url)
    setCopied(true)
  }

  useEffect(() => {
    if (initialBooking) return
    let active = true
    getConfirmation(token)
      .then((result) => {
        if (active) setBooking(result)
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof OwnerApiError && error.status === 404) {
          setNotFound(true)
        } else {
          setLoadError(true)
        }
      })
    return () => {
      active = false
    }
  }, [initialBooking, token])

  if (notFound) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 6 }}>
        <Stack spacing={3}>
          <Typography component="h1" variant="h3">
            Подтверждение не найдено
          </Typography>
          <Typography>
            Ссылка недействительна или запись не существует
          </Typography>
          <Button
            component="a"
            href="/"
            onClick={(event) => {
              if (!onBackToCatalog) return
              event.preventDefault()
              onBackToCatalog()
            }}
            sx={{ alignSelf: 'flex-start' }}
          >
            В каталог
          </Button>
        </Stack>
      </Container>
    )
  }

  if (loadError) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 6 }}>
        <Typography role="alert">Не удалось загрузить подтверждение</Typography>
      </Container>
    )
  }

  if (!booking) {
    return (
      <Container component="main" maxWidth="md" sx={{ py: 6 }}>
        <Typography>Загрузка подтверждения…</Typography>
      </Container>
    )
  }

  return (
    <Container component="main" maxWidth="md" sx={{ py: 6 }}>
      <Stack spacing={3}>
        <Typography component="h1" variant="h3">
          Запись подтверждена
        </Typography>
        <Typography component="h2" variant="h5">
          {booking.meetingType.name}
        </Typography>
        <Typography>{booking.meetingType.description}</Typography>
        <Typography>
          Дата: {formatDate(booking.startAt, deviceTimeZone)}
        </Typography>
        <Typography>
          Начало: {formatTime(booking.startAt, deviceTimeZone)}
        </Typography>
        <Typography>
          Окончание: {formatTime(booking.endAt, deviceTimeZone)}
        </Typography>
        <Typography>
          Длительность: {booking.meetingType.durationMinutes} минут
        </Typography>
        <Typography>Статус: подтверждена</Typography>
        <Typography color="text.secondary">
          Часовой пояс устройства: {deviceTimeZone}
        </Typography>
        <Button
          variant="outlined"
          onClick={copyLink}
          sx={{ alignSelf: 'flex-start' }}
        >
          Скопировать ссылку
        </Button>
        {copied && <Typography role="status">Ссылка скопирована</Typography>}
        <Button
          component="a"
          href="/"
          onClick={(event) => {
            if (!onBackToCatalog) return
            event.preventDefault()
            onBackToCatalog()
          }}
          sx={{ alignSelf: 'flex-start' }}
        >
          В каталог
        </Button>
      </Stack>
    </Container>
  )
}
