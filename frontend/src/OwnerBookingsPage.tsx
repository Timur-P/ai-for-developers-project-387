import { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  CardContent,
  CircularProgress,
  Link,
  Stack,
  Tab,
  Tabs,
  Typography,
} from '@mui/material'
import {
  getOwnerAvailability,
  getOwnerBookings,
  OwnerApiError,
  type OwnerBooking,
  type OwnerBookingCollection,
  type OwnerBookingView,
} from './client'
import { navigate } from './navigation'

interface LoadedBookings {
  collection: OwnerBookingCollection
  timeZone: string
}

function formatDate(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(value))
}

function formatTime(value: string, timeZone: string) {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(value))
}

function formatDuration(minutes: number) {
  const lastTwo = minutes % 100
  const last = minutes % 10
  const suffix =
    lastTwo >= 11 && lastTwo <= 14
      ? 'минут'
      : last === 1
        ? 'минута'
        : last >= 2 && last <= 4
          ? 'минуты'
          : 'минут'
  return `${minutes} ${suffix}`
}

function BookingCard({
  booking,
  timeZone,
}: {
  booking: OwnerBooking
  timeZone: string
}) {
  return (
    <Card component="article" variant="outlined">
      <CardContent>
        <Stack spacing={1}>
          <Typography component="h3" variant="h6">
            {booking.meetingTypeSnapshot.name}
          </Typography>
          <Typography>{formatDate(booking.startAt, timeZone)}</Typography>
          <Typography>
            {formatTime(booking.startAt, timeZone)}–
            {formatTime(booking.endAt, timeZone)}
          </Typography>
          <Typography>
            {formatDuration(booking.meetingTypeSnapshot.durationMinutes)}
          </Typography>
          {booking.guest.topic && (
            <Typography>{booking.guest.topic}</Typography>
          )}
          <Typography>{booking.guest.name}</Typography>
          <Link href={`tel:${booking.guest.phone}`}>{booking.guest.phone}</Link>
          <details>
            <summary>Детали встречи</summary>
            <Stack spacing={1} sx={{ mt: 2 }}>
              <Typography>{booking.meetingTypeSnapshot.description}</Typography>
              {booking.guest.email && (
                <Link href={`mailto:${booking.guest.email}`}>
                  {booking.guest.email}
                </Link>
              )}
              {booking.guest.comment && (
                <Typography>{booking.guest.comment}</Typography>
              )}
              {booking.meetingType.status === 'archived' && (
                <Typography>Тип встречи архивирован</Typography>
              )}
            </Stack>
          </details>
        </Stack>
      </CardContent>
    </Card>
  )
}

interface BookingsViewState {
  loaded?: LoadedBookings
  loadError: boolean
  loadingMore: boolean
  loadMoreError: boolean
  loadAttempt: number
}

function emptyViewState(): BookingsViewState {
  return {
    loadError: false,
    loadingMore: false,
    loadMoreError: false,
    loadAttempt: 0,
  }
}

export default function OwnerBookingsPage({
  onSessionExpired,
}: {
  onSessionExpired?: () => void
}) {
  const [view, setView] = useState<OwnerBookingView>(() =>
    new URLSearchParams(window.location.search).get('view') === 'past'
      ? 'past'
      : 'upcoming',
  )
  const [states, setStates] = useState<
    Record<OwnerBookingView, BookingsViewState>
  >(() => ({ upcoming: emptyViewState(), past: emptyViewState() }))
  const { loaded, loadError, loadingMore, loadMoreError, loadAttempt } =
    states[view]

  useEffect(() => {
    let active = true
    Promise.all([getOwnerBookings(view), getOwnerAvailability()])
      .then(([collection, availability]) => {
        if (active) {
          setStates((current) => ({
            ...current,
            [view]: {
              ...current[view],
              loaded: { collection, timeZone: availability.timeZone },
              loadError: false,
              loadMoreError: false,
            },
          }))
        }
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof OwnerApiError && error.status === 401) {
          onSessionExpired?.()
          return
        }
        setStates((current) => ({
          ...current,
          [view]: { ...current[view], loadError: true },
        }))
      })
    return () => {
      active = false
    }
  }, [loadAttempt, onSessionExpired, view])

  useEffect(() => {
    const reload = () => {
      if (document.visibilityState !== 'visible') return
      setStates((current) => ({
        ...current,
        [view]: {
          ...current[view],
          loadError: false,
          loadMoreError: false,
          loadingMore: false,
          loadAttempt: current[view].loadAttempt + 1,
        },
      }))
    }
    document.addEventListener('visibilitychange', reload)
    return () => document.removeEventListener('visibilitychange', reload)
  }, [view])

  const changeView = (nextView: OwnerBookingView) => {
    setStates((current) => ({
      ...current,
      [nextView]: {
        ...current[nextView],
        loadError: false,
        loadMoreError: false,
        loadingMore: false,
        loadAttempt: current[nextView].loadAttempt + 1,
      },
    }))
    setView(nextView)
    navigate(`/owner?view=${nextView}`)
  }

  const refresh = () => {
    setStates((current) => ({
      ...current,
      [view]: {
        ...current[view],
        loadError: false,
        loadMoreError: false,
        loadingMore: false,
        loadAttempt: current[view].loadAttempt + 1,
      },
    }))
  }

  const loadMore = async () => {
    const cursor = loaded?.collection.nextCursor
    if (!cursor) return
    const requestView = view
    const requestAttempt = loadAttempt
    setStates((current) => ({
      ...current,
      [requestView]: {
        ...current[requestView],
        loadingMore: true,
        loadMoreError: false,
      },
    }))
    try {
      const collection = await getOwnerBookings(requestView, cursor)
      setStates((current) => {
        const currentLoaded = current[requestView].loaded
        if (
          current[requestView].loadAttempt !== requestAttempt ||
          currentLoaded?.collection.nextCursor !== cursor
        ) {
          return current
        }
        return {
          ...current,
          [requestView]: {
            ...current[requestView],
            loaded: currentLoaded
              ? {
                  ...currentLoaded,
                  collection: {
                    items: [
                      ...currentLoaded.collection.items,
                      ...collection.items,
                    ],
                    nextCursor: collection.nextCursor,
                  },
                }
              : currentLoaded,
          },
        }
      })
    } catch (error: unknown) {
      if (error instanceof OwnerApiError && error.status === 401) {
        onSessionExpired?.()
      } else {
        setStates((current) =>
          current[requestView].loadAttempt !== requestAttempt
            ? current
            : {
                ...current,
                [requestView]: {
                  ...current[requestView],
                  loadMoreError: true,
                },
              },
        )
      }
    } finally {
      setStates((current) =>
        current[requestView].loadAttempt !== requestAttempt
          ? current
          : {
              ...current,
              [requestView]: { ...current[requestView], loadingMore: false },
            },
      )
    }
  }

  return (
    <Stack spacing={2}>
      <Typography component="h2" variant="h4">
        Встречи
      </Typography>
      <Tabs
        value={view}
        onChange={(_event, nextView: OwnerBookingView) => changeView(nextView)}
        aria-label="Встречи владельца"
      >
        <Tab value="upcoming" label="Предстоящие" />
        <Tab value="past" label="Прошедшие" />
      </Tabs>
      <Button variant="outlined" onClick={refresh}>
        Обновить
      </Button>
      {loadError && !loaded ? (
        <Alert
          severity="error"
          action={
            <Button color="inherit" onClick={refresh}>
              Повторить
            </Button>
          }
        >
          Не удалось загрузить встречи
        </Alert>
      ) : !loaded ? (
        <Typography>Загрузка встреч…</Typography>
      ) : (
        <>
          {loadError && (
            <Alert
              severity="error"
              action={
                <Button color="inherit" onClick={refresh}>
                  Повторить
                </Button>
              }
            >
              Не удалось загрузить встречи
            </Alert>
          )}
          <Typography>Часовой пояс: {loaded.timeZone}</Typography>
          {loaded.collection.items.length === 0 ? (
            <Typography>
              {view === 'upcoming'
                ? 'Нет предстоящих встреч'
                : 'Нет прошедших встреч'}
            </Typography>
          ) : (
            loaded.collection.items.map((booking) => (
              <BookingCard
                key={booking.id}
                booking={booking}
                timeZone={loaded.timeZone}
              />
            ))
          )}
          {loadMoreError && (
            <Alert
              severity="error"
              action={
                <Button color="inherit" onClick={loadMore}>
                  Повторить
                </Button>
              }
            >
              Не удалось загрузить встречи
            </Alert>
          )}
          {loaded.collection.nextCursor && (
            <Button
              variant="outlined"
              disabled={loadingMore}
              aria-busy={loadingMore}
              aria-label="Показать ещё"
              onClick={loadMore}
            >
              {loadingMore ? (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <CircularProgress
                    size={18}
                    aria-label="Загрузка следующей страницы"
                  />
                  <span>Загрузка…</span>
                </span>
              ) : (
                'Показать ещё'
              )}
            </Button>
          )}
        </>
      )}
    </Stack>
  )
}
