import { useEffect, useState } from 'react'
import {
  Box,
  Button,
  Card,
  CardContent,
  Container,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Tab,
  Tabs,
  Typography,
} from '@mui/material'
import {
  archiveOwnerMeetingType,
  deleteOwnerMeetingType,
  getOwnerMeetingTypes,
  OwnerApiError,
  restoreOwnerMeetingType,
} from './client'
import type { OwnerMeetingType } from './meetingTypes'
import { navigate } from './navigation'

type MeetingTypeStatus = 'active' | 'archived'

interface OwnerMeetingTypesPageProps {
  csrfToken: string
  initialNotice?: string
  onSessionExpired: () => void
}

export default function OwnerMeetingTypesPage({
  csrfToken,
  initialNotice,
  onSessionExpired,
}: OwnerMeetingTypesPageProps) {
  const [status, setStatus] = useState<MeetingTypeStatus>(() =>
    new URLSearchParams(window.location.search).get('status') === 'archived'
      ? 'archived'
      : 'active',
  )
  const [items, setItems] = useState<OwnerMeetingType[]>()
  const [loadError, setLoadError] = useState(false)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [archiveCandidate, setArchiveCandidate] = useState<OwnerMeetingType>()
  const [deleteCandidate, setDeleteCandidate] = useState<OwnerMeetingType>()
  const [deleteHasBookings, setDeleteHasBookings] = useState(false)
  const [pendingId, setPendingId] = useState<string>()
  const [actionError, setActionError] = useState<string>()
  const [successMessage, setSuccessMessage] = useState(initialNotice)

  useEffect(() => {
    let active = true
    getOwnerMeetingTypes(status)
      .then((types) => {
        if (active) setItems(types)
      })
      .catch((error: unknown) => {
        if (!active) return
        if (error instanceof OwnerApiError && error.status === 401) {
          onSessionExpired()
          return
        }
        setLoadError(true)
      })
    return () => {
      active = false
    }
  }, [status, loadAttempt, onSessionExpired])

  const changeStatus = (nextStatus: MeetingTypeStatus) => {
    if (nextStatus !== status) {
      setItems(undefined)
      setLoadError(false)
      setStatus(nextStatus)
    }
  }

  const retryLoad = () => {
    setItems(undefined)
    setLoadError(false)
    setLoadAttempt((attempt) => attempt + 1)
  }

  const archiveMeetingType = async () => {
    if (!archiveCandidate) return
    const id = archiveCandidate.id
    setPendingId(id)
    setActionError(undefined)
    setSuccessMessage(undefined)
    try {
      const archived = await archiveOwnerMeetingType(id, csrfToken)
      setItems((current) => current?.filter((item) => item.id !== archived.id))
      setArchiveCandidate(undefined)
      setSuccessMessage('Тип встречи архивирован')
    } catch (error) {
      if (error instanceof OwnerApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      setActionError('Не удалось архивировать тип встречи. Повторите попытку')
    } finally {
      setPendingId(undefined)
    }
  }

  const restoreMeetingType = async (meetingType: OwnerMeetingType) => {
    setPendingId(meetingType.id)
    setActionError(undefined)
    setSuccessMessage(undefined)
    try {
      const restored = await restoreOwnerMeetingType(meetingType.id, csrfToken)
      setItems((current) => current?.filter((item) => item.id !== restored.id))
      setSuccessMessage(
        'Тип встречи восстановлен и возвращён в гостевой каталог на прежнюю позицию.',
      )
    } catch (error) {
      if (error instanceof OwnerApiError && error.status === 401) {
        onSessionExpired()
        return
      }
      setActionError('Не удалось восстановить тип встречи. Повторите попытку')
    } finally {
      setPendingId(undefined)
    }
  }

  const deleteMeetingType = async () => {
    if (!deleteCandidate) return
    const id = deleteCandidate.id
    setPendingId(id)
    setActionError(undefined)
    setSuccessMessage(undefined)
    try {
      await deleteOwnerMeetingType(id, csrfToken)
      setItems((current) => current?.filter((item) => item.id !== id))
      setDeleteCandidate(undefined)
      setDeleteHasBookings(false)
      setSuccessMessage('Тип встречи удалён')
    } catch (error) {
      if (error instanceof OwnerApiError && error.status === 401) {
        onSessionExpired()
      } else if (
        error instanceof OwnerApiError &&
        error.code === 'MEETING_TYPE_HAS_BOOKINGS'
      ) {
        setDeleteHasBookings(true)
      } else if (
        error instanceof OwnerApiError &&
        error.code === 'MEETING_TYPE_NOT_FOUND'
      ) {
        setDeleteCandidate(undefined)
        setDeleteHasBookings(false)
        setItems(undefined)
        setLoadError(false)
        setLoadAttempt((attempt) => attempt + 1)
        setSuccessMessage('Тип встречи уже удалён')
      } else {
        setActionError('Не удалось удалить тип встречи. Повторите попытку')
      }
    } finally {
      setPendingId(undefined)
    }
  }

  return (
    <Container component="main" maxWidth="md" sx={{ py: 6 }}>
      <Typography component="h1" variant="h3" gutterBottom>
        Типы встреч
      </Typography>
      <Button
        variant="outlined"
        onClick={() => navigate('/owner')}
        sx={{ mb: 3 }}
      >
        Назад
      </Button>
      <Box sx={{ borderBottom: 1, borderColor: 'divider', mb: 3 }}>
        <Tabs value={status} aria-label="Статусы типов встреч">
          <Tab
            value="active"
            label="Активные"
            onClick={() => changeStatus('active')}
          />
          <Tab
            value="archived"
            label="Архив"
            onClick={() => changeStatus('archived')}
          />
        </Tabs>
      </Box>
      {status === 'active' && (
        <Button
          variant="contained"
          onClick={() => navigate('/owner/meeting-types/new')}
          sx={{ mb: 3 }}
        >
          Создать тип встречи
        </Button>
      )}
      {successMessage && (
        <Typography role="status">{successMessage}</Typography>
      )}
      {actionError && !archiveCandidate && !deleteCandidate && (
        <Typography role="alert">{actionError}</Typography>
      )}
      {loadError ? (
        <>
          <Typography role="alert">Не удалось загрузить типы встреч</Typography>
          <Button variant="outlined" onClick={retryLoad} sx={{ mt: 2 }}>
            Повторить
          </Button>
        </>
      ) : !items ? (
        <Typography>Загрузка типов встреч…</Typography>
      ) : items.length === 0 ? (
        <Typography>
          {status === 'active' ? 'Нет активных типов встреч' : 'Архив пуст'}
        </Typography>
      ) : (
        <Stack component="section" spacing={2}>
          {items.map((meetingType) => (
            <Card component="article" key={meetingType.id} variant="outlined">
              <CardContent>
                <Typography component="h2" variant="h5" gutterBottom>
                  {meetingType.name}
                </Typography>
                <Typography color="text.secondary" sx={{ mb: 2 }}>
                  {meetingType.description}
                </Typography>
                <Typography variant="body2">
                  {meetingType.durationMinutes} минут
                </Typography>
                {meetingType.status === 'active' && (
                  <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                    <Button
                      variant="outlined"
                      disabled={pendingId === meetingType.id}
                      onClick={() =>
                        navigate(`/owner/meeting-types/${meetingType.id}/edit`)
                      }
                    >
                      Редактировать
                    </Button>
                    <Button
                      variant="outlined"
                      disabled={pendingId === meetingType.id}
                      onClick={() => {
                        setArchiveCandidate(meetingType)
                        setActionError(undefined)
                        setSuccessMessage(undefined)
                      }}
                    >
                      Архивировать
                    </Button>
                    <Button
                      variant="outlined"
                      color="error"
                      disabled={pendingId === meetingType.id}
                      onClick={() => {
                        setDeleteCandidate(meetingType)
                        setDeleteHasBookings(false)
                        setActionError(undefined)
                        setSuccessMessage(undefined)
                      }}
                    >
                      Удалить
                    </Button>
                  </Stack>
                )}
                {meetingType.status === 'archived' && (
                  <Stack direction="row" spacing={1} sx={{ mt: 2 }}>
                    <Button
                      variant="outlined"
                      disabled={pendingId === meetingType.id}
                      onClick={() => restoreMeetingType(meetingType)}
                    >
                      {pendingId === meetingType.id
                        ? 'Восстановление…'
                        : 'Восстановить'}
                    </Button>
                    <Button
                      variant="outlined"
                      color="error"
                      disabled={pendingId === meetingType.id}
                      onClick={() => {
                        setDeleteCandidate(meetingType)
                        setDeleteHasBookings(false)
                        setActionError(undefined)
                        setSuccessMessage(undefined)
                      }}
                    >
                      Удалить
                    </Button>
                  </Stack>
                )}
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}
      <Dialog
        open={archiveCandidate !== undefined}
        onClose={() => {
          if (!pendingId) setArchiveCandidate(undefined)
        }}
        aria-labelledby="archive-dialog-title"
      >
        <DialogTitle id="archive-dialog-title">
          Архивирование типа встречи
        </DialogTitle>
        <DialogContent>
          <Typography gutterBottom>
            Тип исчезнет из гостевого каталога и станет недоступен для новых
            записей.
          </Typography>
          <Typography>
            Существующие встречи и их условия не изменятся. Тип можно будет
            восстановить.
          </Typography>
          {actionError && (
            <Typography role="alert" sx={{ mt: 2 }}>
              {actionError}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button
            disabled={pendingId !== undefined}
            onClick={() => setArchiveCandidate(undefined)}
          >
            Отмена
          </Button>
          <Button
            variant="contained"
            disabled={pendingId !== undefined}
            onClick={archiveMeetingType}
          >
            {pendingId ? 'Архивирование…' : 'Архивировать'}
          </Button>
        </DialogActions>
      </Dialog>
      <Dialog
        open={deleteCandidate !== undefined}
        onClose={() => {
          if (!pendingId) {
            setDeleteCandidate(undefined)
            setDeleteHasBookings(false)
          }
        }}
        aria-labelledby="delete-dialog-title"
      >
        <DialogTitle id="delete-dialog-title">
          Удаление типа встречи
        </DialogTitle>
        <DialogContent>
          <Typography gutterBottom>
            Удаление «{deleteCandidate?.name}» необратимо.
          </Typography>
          <Typography gutterBottom>
            Старые ссылки на этот тип встречи перестанут работать.
          </Typography>
          <Typography>
            Удалить можно только тип без бронирований. Использованный тип можно
            архивировать, сохранив историю встреч.
          </Typography>
          {deleteHasBookings && (
            <>
              <Typography role="alert" gutterBottom>
                Нельзя удалить тип встречи: у него есть бронирования.
              </Typography>
              <Typography>
                {deleteCandidate?.status === 'active'
                  ? 'Чтобы скрыть тип от новых записей, архивируйте его отдельно. История встреч сохранится.'
                  : 'Тип останется в архиве вместе с историей встреч.'}
              </Typography>
            </>
          )}
          {actionError && (
            <Typography role="alert" sx={{ mt: 2 }}>
              {actionError}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          {deleteHasBookings ? (
            <>
              <Button
                onClick={() => {
                  setDeleteCandidate(undefined)
                  setDeleteHasBookings(false)
                }}
              >
                {deleteCandidate?.status === 'archived' ? 'Закрыть' : 'Отмена'}
              </Button>
              {deleteCandidate?.status === 'active' && (
                <Button
                  variant="contained"
                  onClick={() => {
                    setArchiveCandidate(deleteCandidate)
                    setDeleteCandidate(undefined)
                    setDeleteHasBookings(false)
                    setActionError(undefined)
                  }}
                >
                  Архивировать
                </Button>
              )}
            </>
          ) : (
            <>
              <Button
                disabled={pendingId !== undefined}
                onClick={() => setDeleteCandidate(undefined)}
              >
                Отмена
              </Button>
              <Button
                variant="contained"
                color="error"
                disabled={pendingId !== undefined}
                onClick={deleteMeetingType}
              >
                {pendingId ? 'Удаление…' : 'Удалить'}
              </Button>
            </>
          )}
        </DialogActions>
      </Dialog>
    </Container>
  )
}
